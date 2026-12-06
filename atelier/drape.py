"""Local, bounded Blender cloth jobs. Temporary geometry stays on the application server."""
from __future__ import annotations

import hashlib
import json
import logging
import math
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

from .cloth_physics import cloth_physics
from .pattern import PROFILE_MEASURES, pattern


_log = logging.getLogger(__name__)
_worker = Path(__file__).with_name("blender_worker.py")
_jobs = {}
_futures = {}
_owners = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="blender-cloth")
_cache_size = 5


def _executable():
    configured = os.environ.get("ATELIER_BLENDER")
    candidates = ([configured] if configured else []) + [
        shutil.which("blender"), "/Applications/Blender.app/Contents/MacOS/Blender"
    ]
    return next((str(p) for p in candidates if p and os.path.isfile(p) and os.access(p, os.X_OK)), None)


def _payload(project):
    if project.get("garment", "skirt") != "skirt":
        raise ValueError("Le calcul de drapé Blender est disponible pour la jupe.")
    # Only immutable inputs to the simulation enter a job or its cache key.
    settings = project.get("settings", {})
    visual = {"color", "colour", "fabricColor", "fabric", "fabricZones", "pieceFabrics", "materialFabrics",
              "printFabric", "printFormat", "printLayers", "placement", "materialPlacements", "shapeEdits", "motifMatches", "clothPhysics"}
    return {"physics": cloth_physics(settings), "profile": project.get("profile", "femme"), "measures": project.get("measures", {}),
            "settings": {k: v for k, v in settings.items() if k not in visual}}


def _key(payload):
    data = json.dumps(payload, allow_nan=False, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(("woven-v2:" + data).encode()).hexdigest()[:24]


def _response(key, state, **details):
    return dict(key=key, state=state, **details)


def drape_status(project):
    key = _key(_payload(project))
    with _lock:
        job = _jobs.get(key)
        if job:
            return job.copy()
    return (_response(key, "idle") if _executable() else
            _response(key, "unavailable", message="Installez Blender sur le serveur de l’atelier pour calculer le drapé."))


def request_drape(project):
    payload = _payload(project)
    key = _key(payload)
    executable = _executable()
    if not executable:
        return _response(key, "unavailable", message="Installez Blender sur le serveur de l’atelier pour calculer le drapé.")
    with _lock:
        previous = _jobs.get(key)
        if previous and previous["state"] in ("ready", "pending"):
            return previous.copy()
        # A pending project revision supersedes only revisions from the same
        # saved project. Separate family members can queue their own fitting.
        owner = project.get("id")
        for old_key, future in tuple(_futures.items()):
            if owner and _owners.get(old_key) == owner and future.cancel():
                del _futures[old_key]
                _owners.pop(old_key, None)
                _jobs[old_key] = _response(old_key, "error", message="Une révision plus récente est en attente.")
        if len(_futures) >= 4:
            return _response(key, "error", message="Le serveur de l’atelier calcule déjà plusieurs essayages. Réessayez dans un instant.")
        _jobs[key] = _response(key, "pending")
        _owners[key] = owner
        _futures[key] = _pool.submit(_run, key, payload, executable)
        return _jobs[key].copy()


def _run(key, project, executable):
    try:
        draft = pattern(project)
        data = {
            "physics": project["physics"],
            "panels": draft.get("panels") or draft["pieces"],
            "bodyLength": draft["bodyLength"],
            "slitHeight": draft.get("slitHeight", 0),
            "measures": {**PROFILE_MEASURES[project["profile"]], **project["measures"]},
        }
        mesh = _simulate(executable, data)
        result = _response(key, "ready", mesh=mesh)
    except ValueError as exc:
        result = _response(key, "error", message=str(exc))
    except subprocess.TimeoutExpired:
        result = _response(key, "error", message="Le calcul du tissu a dépassé deux minutes. L’aperçu reste disponible.")
    except (OSError, KeyError, IndexError, TypeError, RuntimeError, subprocess.SubprocessError) as exc:
        _log.warning("Échec du drapé %s : %s", key, exc)
        result = _response(key, "error", message="Blender n’a pas terminé le calcul. L’aperçu reste disponible.")
    finally:
        with _lock:
            _futures.pop(key, None)
            _owners.pop(key, None)
            _jobs[key] = locals().get("result", _response(key, "error", message="Calcul du drapé interrompu."))
            for old_key in tuple(_jobs):
                if len(_jobs) <= _cache_size:
                    break
                if old_key != key and old_key not in _futures:
                    del _jobs[old_key]


def _simulate(executable, data):
    with tempfile.TemporaryDirectory(prefix="atelier-drape-") as directory:
        root = Path(directory)
        source, output = root / "panels.json", root / "draped.json"
        source.write_text(json.dumps(data, allow_nan=False), encoding="utf-8")
        proc = subprocess.run(
            [executable, "--background", "--factory-startup", "--threads", "3",
             "--python-exit-code", "5", "--python", str(_worker.resolve()), "--", str(source), str(output)],
            cwd=root, capture_output=True, text=True, timeout=120,
        )
        if proc.returncode or not output.is_file():
            raise RuntimeError(f"Blender ({proc.returncode}): {(proc.stdout + proc.stderr)[-1400:]}")
        mesh = json.loads(output.read_text(encoding="utf-8"))
        if not mesh["positions"] or not all(math.isfinite(v) for v in mesh["positions"]):
            raise RuntimeError("Simulation instable")
        return mesh
