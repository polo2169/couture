import React, { useEffect, useId, useRef, useState } from "react";
import {
  Box,
  ChevronDown,
  Eye,
  EyeOff,
  Focus,
  Layers,
  LoaderCircle,
  Maximize,
  Minimize,
  Minus,
  MousePointer2,
  Orbit,
  Plus,
  SquareDashed,
  WandSparkles,
} from "lucide-react";
import { controlLimits, garmentOf, tailoredTop, upperBody } from "./catalog";
import { api, fmt } from "./project";
import { IconButton, NumberField, Toggle } from "./panels";
import { createScene } from "./scene";
import { PleatGuides, pleatCm } from "./pleat-guides";
import { PlacementEditor } from "./placement";
import { selectedFabric, tileUrl } from "./fabrics";
import { drapeGeometryKey, fabricProject, zoneForPiece } from "./fabric-zones";

const coords = (points) => points.map(([x, y]) => x + "," + y).join(" ");
function bounds(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}
export function PatternBoard({ draft, project }) {
  const [selected, setSelected] = useState(null);
  const [showFabric, setShowFabric] = useState(true);
  const swatchId = "fabric-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const overrides = project?.settings?.fabricZones || {};
  const withFabric = !!project?.settings?.fabric || Object.keys(overrides).length > 0;
  const [compare, setCompare] = useState(false);
  const [reference, setReference] = useState(null);
  const hasPleats = !!draft?.pleats;
  useEffect(() => {
    if (!compare || !hasPleats) return;
    const controller = new AbortController();
    const plain = {
      ...project,
      settings: { ...project.settings, pleats: false },
    };
    api("pattern", "POST", plain, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted)
          setReference({ project, pieces: result.pieces });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setReference({ project, error: e.message });
      });
    return () => controller.abort();
  }, [compare, hasPleats, project]);
  if (!draft) return null;
  const assignedZone = (id) => {
    const zone = zoneForPiece(project, id);
    return overrides[zone] ? zone : "main";
  };
  const boxes = draft.pieces.map((piece) => ({
    piece,
    box: bounds(piece.points),
  }));
  const area = boxes.reduce(
    (sum, { box }) => sum + (box.w + 5) * (box.h + 5),
    0,
  );
  const targetWidth = Math.max(
    ...boxes.map(({ box }) => box.w),
    Math.sqrt(area * 1.65),
  );
  let nextX = 0,
    nextY = 0,
    shelfHeight = 0,
    width = 0;
  const parts = boxes.map(({ piece, box }) => {
    if (nextX && nextX + box.w > targetWidth) {
      nextX = 0;
      nextY += shelfHeight + 6;
      shelfHeight = 0;
    }
    const origin = [nextX - box.x, nextY - box.y];
    nextX += box.w + 5;
    shelfHeight = Math.max(shelfHeight, box.h);
    width = Math.max(width, nextX);
    return { piece, origin, box };
  });
  const chosen = parts.find(({ piece }) => piece.id === selected);
  const selectedPiece = chosen?.piece;
  const front = parts.find(({ piece }) =>
    piece.marks.some((m) => m.type === "pleat"),
  );
  const frontVisible =
    front &&
    (!selectedPiece || selectedPiece.marks.some((m) => m.type === "pleat"));
  const plain =
    compare && hasPleats && reference?.project === project ? reference : null;
  const viewport = chosen
    ? [
        chosen.origin[0] + chosen.box.x - 4,
        chosen.origin[1] + chosen.box.y - 4,
        chosen.box.w + 8,
        chosen.box.h + 8,
      ]
    : [-5, -5, width + 5, nextY + shelfHeight + 10];
  return (
    <div className="drawing-view">
      <svg
        className="plan-svg"
        viewBox={viewport.join(" ")}
        aria-label="Pièces du patron à plat"
      >
        {withFabric && showFabric && <defs>
          {["main", ...Object.keys(overrides)].map((zone) => {
            const source = fabricProject(project, zone);
            const f = selectedFabric(source), url = tileUrl(source);
            return (
              <pattern key={zone} id={swatchId + "-" + zone} patternUnits="userSpaceOnUse"
                width={f.widthCm} height={f.widthCm} patternTransform={"rotate(" + f.angle + ")"}>
                <rect width={f.widthCm} height={f.widthCm} fill="#fff" />
                {url ? <image href={url} width={f.widthCm} height={f.widthCm} opacity=".47" />
                     : <rect width={f.widthCm} height={f.widthCm} fill={source.settings.color} opacity=".4" />}
              </pattern>
            );
          })}
        </defs>}
        {(chosen ? [chosen] : parts).map(({ piece, origin, box }) => {
          const mainCloth = (!piece.material || piece.material === "fabric") &&
            (!piece.materialCuts || piece.materialCuts.some(cut => cut.material === "fabric"));
          function select() {
            setSelected((value) => (value === piece.id ? null : piece.id));
          }
          return (
            <g
              key={piece.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected === piece.id}
              aria-label={piece.name}
              transform={"translate(" + origin.join(" ") + ")"}
              opacity={selectedPiece && selected !== piece.id ? 0.45 : 1}
              onClick={select}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  select();
                }
              }}
              style={{ cursor: "pointer" }}
            >
              <polygon
                points={coords(piece.points)}
                fill={withFabric && showFabric && mainCloth ? "url(#" + swatchId + "-" + assignedZone(piece.id) + ")" : "#ead9c3"}
                stroke="#7d5c50"
                strokeWidth=".30"
              />
              <polygon
                points={coords(piece.seam)}
                fill="none"
                stroke="#976a54"
                strokeWidth=".21"
                strokeDasharray="1 .55"
              />
              {piece.marks.some((m) => m.type === "pleat") && plain?.pieces && (
                <polygon
                  className="unpleated-outline"
                  points={coords(
                    plain.pieces.find((q) => q.id === piece.id)?.points ?? [],
                  )}
                  fill="none"
                >
                  <title>
                    Contour de coupe sans plis, aligné au milieu devant
                  </title>
                </polygon>
              )}
              {piece.marks.map((m, i) => {
                if (m.type === "pleat" && m.guides)
                  return (
                    <PleatGuides key={i} mark={m} detailed={!!selectedPiece} />
                  );
                const fastening = [
                  "zip",
                  "button",
                  "placket",
                  "buttonhole",
                ].includes(m.type);
                return (
                  <g key={i}>
                    <title>{m.label}</title>
                    {m.points.length === 1 ? (
                      <circle
                        cx={m.points[0][0]}
                        cy={m.points[0][1]}
                        r={fastening ? ".45" : ".38"}
                        fill={fastening ? "#34695f" : "#885a4b"}
                      />
                    ) : (
                      <polyline
                        points={coords(m.points)}
                        fill="none"
                        stroke={fastening ? "#34695f" : m.type === "gather" ? "#68527d" : "#976a54"}
                        strokeWidth={fastening || m.type === "gather" ? ".35" : ".22"}
                      />
                    )}
                  </g>
                );
              })}
              {!selectedPiece && (
                <text
                  x={box.x + box.w / 2}
                  y={box.y + box.h / 2}
                  fontSize={Math.max(1.15, Math.min(2.5, box.w / 6.5))}
                  fill="#58473d"
                  textAnchor="middle"
                >
                  {piece.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {withFabric && <label className="fabric-plan-toggle">
        <input type="checkbox" checked={showFabric} onChange={e => setShowFabric(e.target.checked)} />
        Voir le tissu sur les pièces
      </label>}
      {selectedPiece && (
        <div className="piece-instruction">
          {selectedPiece.name} · {selectedPiece.cutInstruction}{" "}
          <button className="text-btn" onClick={() => setSelected(null)}>
            Toutes les pièces
          </button>
        </div>
      )}
      {hasPleats && front && (
        <div className="pleat-reading">
          <div className="pleat-caption">
            <strong>Deux plis couchés devant</strong>
            <span>
              +{pleatCm(draft.pleats.intakePerPleatCm)} cm par demi-devant
            </span>
          </div>
          {frontVisible && (
            <div className="pleat-direction">
              <i aria-hidden="true" />
              Amener A sur C en formant le creux en B.
            </div>
          )}
          <div className="pleat-actions">
            {!chosen?.piece.marks.some((m) => m.type === "pleat") && (
              <button type="button" onClick={() => setSelected(front.piece.id)}>
                Agrandir le devant
              </button>
            )}
            {frontVisible && (
              <button
                type="button"
                aria-pressed={compare}
                onClick={() => setCompare((v) => !v)}
              >
                {compare
                  ? "Masquer le contour sans plis"
                  : "Superposer le contour sans plis"}
              </button>
            )}
          </div>
          {frontVisible && compare && (
            <small role="status">
              {plain?.error
                ? "Comparaison indisponible. " + plain.error
                : plain
                  ? "Le pointillé bleu indique la coupe sans plis, à la même échelle."
                  : "Calcul du contour sans plis…"}
            </small>
          )}
        </div>
      )}
      <div className="drawing-key">
        <span>
          <i /> Ligne de coupe
        </span>
        <span>
          <i className="dashed" /> Ligne de couture
        </span>
        {draft.patternId === "gathered-dress" && (
          <span title="Longueurs mesurées sur la ligne de couture, sur tout le tour de taille">
            <i style={{ borderColor: "#68527d", borderWidth: 2 }} />
            Froncer {fmt(draft.style.skirtTopCircumference)} cm de jupe sur {fmt(draft.finishedWaist)} cm de corsage
          </span>
        )}
        {draft.fasteners &&
          (draft.fasteners.buttons || draft.fasteners.zip) && (
            <span>
              <i style={{ borderColor: "#34695f", borderWidth: 2 }} />
              Repères de fermeture
            </span>
          )}
      </div>
    </div>
  );
}
export function Workbench({
  p,
  edit,
  draft,
  view,
  setView,
  calcError,
  onSelect,
  trace,
  onTracePoint,
  cancelTrace,
  picking,
  onButtonPoint,
  cancelPick,
}) {
  const host = useRef(null),
    scene = useRef(null),
    cb = useRef({}),
    live = useRef(p),
    currentSim = useRef(0),
    tagWaist = useRef(null),
    tagHem = useRef(null);
  const [mode, setMode] = useState("orbit"),
    [pose, setPose] = useState("iso"),
    [expanded, setExpanded] = useState(false),
    [annot, setAnnot] = useState(true),
    [sceneError, setSceneError] = useState(""),
    [sim, setSim] = useState({ state: "idle" }),
    [simMessage, setSimMessage] = useState("");
  const model = view === "3d";
  const geometry = drapeGeometryKey(p);
  live.current = p;
  cb.current = {
    onSelect,
    onTracePoint,
    onButtonPoint,
    onEdit: (key, delta) => {
      const k = {
        waist: "ease",
        hip: "hipEase",
        length: "length",
        hem: "length",
        flare: "flare",
        ease: "ease",
        hipEase: "hipEase",
      }[key];
      if (!k) return;
      const [lo, hi] = controlLimits(p)[k];
      edit(
        (o) => ({
          ...o,
          settings: {
            ...o.settings,
            [k]:
              Math.round(
                Math.max(lo, Math.min(hi, o.settings[k] + delta)) * 2,
              ) / 2,
          },
        }),
        "3d-" + k,
      );
    },
  };
  useEffect(() => {
    let s;
    try {
      s = createScene(host.current, {
        onSelect: (k) => cb.current.onSelect(k),
        onButtonPoint: (point) => cb.current.onButtonPoint?.(point),
        onCutPoint: (cm) => cb.current.onTracePoint?.(cm),
        onEdit: (k, v) => cb.current.onEdit(k, v),
      });
      scene.current = s;
      s.update(live.current);
    } catch (e) {
      console.error(e);
      setSceneError(
        "La 3D nécessite WebGL. Le patron à plat reste accessible.",
      );
    }
    return () => {
      s?.dispose();
      scene.current = null;
      currentSim.current++;
    };
  }, []);
  useEffect(() => {
    scene.current?.update(p);
  }, [p]);
  useEffect(() => {
    scene.current?.setDrape?.(null);
    currentSim.current++;
    setSim({ state: "idle" });
    setSimMessage("");
  }, [geometry]);
  useEffect(() => {
    if (picking) {
      const pose = picking.position;
      setPose(pose);
      scene.current?.setView(pose);
      scene.current?.setMode("place-button", picking.position);
    } else if (trace?.panel) {
      const v = trace.panel === "back" ? "back" : "front";
      setPose(v);
      scene.current?.setView(v);
      scene.current?.setMode("cut", trace.panel);
    } else scene.current?.setMode(tailoredTop(garmentOf(p)) ? "orbit" : mode);
  }, [mode, trace?.panel, picking, p.garment]);
  useEffect(() => {
    if (draft) scene.current?.setPattern?.(draft);
  }, [draft]);
  useEffect(() => {
    const leave = (e) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, []);
  useEffect(() => {
    if (!model || !annot) return;
    const position = () => {
      const a = scene.current?.getAnchors?.();
      if (!a) return;
      for (const [ref, k] of [
        [tagWaist, "waist"],
        [tagHem, "hem"],
      ])
        if (ref.current && a[k]) {
          ref.current.style.left = a[k].x + "px";
          ref.current.style.top = a[k].y + "px";
        }
    };
    position();
    const el = host.current;
    el.addEventListener("atelier:viewchange", position);
    return () => el.removeEventListener("atelier:viewchange", position);
  }, [model, annot]);
  function aim(key) {
    setPose(key);
    scene.current?.setView(key);
  }
  async function drape() {
    if (sim.state === "ready") {
      scene.current?.setDrape(null);
      setSim({ state: "idle" });
      return;
    }
    const sequence = ++currentSim.current;
    const data = live.current;
    setSim({ state: "pending" });
    setSimMessage("");
    try {
      let result = await api("drape", "POST", data);
      while (sequence === currentSim.current && result.state === "pending") {
        await new Promise((r) => setTimeout(r, 1000));
        if (sequence !== currentSim.current) return;
        result = await api("drape/status", "POST", data);
      }
      if (sequence !== currentSim.current) return;
      setSim(result);
      if (result.state === "ready") {
        scene.current?.setDrape(result.mesh);
      } else
        setSimMessage(result.message || "Le calcul du tissu est indisponible.");
    } catch (e) {
      if (sequence === currentSim.current) {
        setSim({ state: "error" });
        setSimMessage(e.message);
      }
    }
  }
  return (
    <section className={"workbench " + (expanded ? "expanded" : "")}>
      <div className="view-tabs" aria-label="Vues du projet">
        {[
          ["3d", Box, "Mannequin 3D"],
          ["patron", SquareDashed, "Patron à plat"],
          ["plan", Layers, "Plan de coupe"],
        ].map(([key, Icon, label]) => (
          <button
            key={key}
            aria-pressed={view === key}
            onClick={() => {
              if (trace) cancelTrace();
              if (picking) cancelPick();
              setView(key);
            }}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>
      <div
        className={"viewport graph " + (model ? "model-view" : "pattern-view")}
      >
        <div className="ruler-x" />
        <div className="ruler-y" />
        <div
          className="scene-host"
          ref={host}
          style={{ visibility: model ? "visible" : "hidden" }}
        />
        {model && (
          <>
            <div className="perspective">
              <Box size={13} />
              <select
                aria-label="Orientation du mannequin"
                value={pose}
                onChange={(e) => aim(e.target.value)}
              >
                {[
                  ["iso", "Perspective"],
                  ["front", "Vue de face"],
                  ["back", "Vue de dos"],
                  ["left", "Profil gauche"],
                  ["right", "Profil droit"],
                ].map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </div>
            {annot && !sceneError && !trace && !picking && (
              <div className="annotations">
                <span ref={tagWaist} className="anno waist">
                  <i />
                  <span>
                    {upperBody(garmentOf(p)) ? "Poitrine" : "Taille"}{" "}
                    <b>
                      {fmt(
                        upperBody(garmentOf(p))
                          ? draft?.finishedChest
                          : draft?.finishedWaist,
                      )}{" "}
                      cm
                    </b>
                  </span>
                </span>
                <span ref={tagHem} className="anno hem">
                  <i />
                  <span>
                    Longueur <b>{fmt(draft?.length ?? p.settings.length)} cm</b>
                  </span>
                </span>
              </div>
            )}
            <div className="stage-tools">
              <IconButton
                icon={Plus}
                label="Zoomer"
                onClick={() => scene.current?.zoom(1.15)}
              />
              <IconButton
                icon={Minus}
                label="Dézoomer"
                onClick={() => scene.current?.zoom(1 / 1.15)}
              />
              <span />
              <IconButton
                icon={Focus}
                label="Recadrer le mannequin"
                onClick={() => {
                  scene.current?.reset();
                  setPose("iso");
                }}
              />
              <IconButton
                icon={annot ? Eye : EyeOff}
                label="Afficher ou masquer les cotes"
                aria-pressed={annot}
                onClick={() => setAnnot((v) => !v)}
              />
            </div>
            <div className="stage-bottom">
              {picking ? (
                <div className="trace-guide">
                  Touche le vêtement à l’emplacement du premier bouton.{" "}
                  <button onClick={cancelPick}>Revenir aux réglages</button>
                </div>
              ) : trace ? (
                <div className="trace-guide">
                  {trace.centerY === undefined
                    ? "1. Touche la hauteur au milieu."
                    : "2. Touche la hauteur au côté."}{" "}
                  <button onClick={cancelTrace}>Annuler</button>
                </div>
              ) : (
                <div className="mode-switch">
                  <button
                    aria-pressed={mode === "orbit" || tailoredTop(garmentOf(p))}
                    onClick={() => setMode("orbit")}
                  >
                    <Orbit size={16} />
                    Tourner
                  </button>
                  {!tailoredTop(garmentOf(p)) && <button
                    aria-pressed={mode === "edit"}
                    onClick={() => setMode("edit")}
                  >
                    <MousePointer2 size={15} />
                    Retoucher
                  </button>}
                </div>
              )}
            </div>
            {sceneError && <div className="stage-error">{sceneError}</div>}
          </>
        )}
        {view === "patron" && <PatternBoard draft={draft} project={p} />}
        {view === "plan" &&
          (draft ? (
            <PlacementEditor p={p} draft={draft} edit={edit} />
          ) : (
            <div className="layout-recovery">
              <NumberField
                label="Laize utile"
                value={p.settings.fabricWidth}
                min={50}
                max={300}
                onChange={(v) =>
                  edit((o) => ({
                    ...o,
                    settings: { ...o.settings, fabricWidth: v },
                  }))
                }
              />
              <Toggle
                label="Tissu au pli"
                value={p.settings.fabricFold}
                onChange={(v) =>
                  edit((o) => ({
                    ...o,
                    settings: { ...o.settings, fabricFold: v },
                  }))
                }
              />
            </div>
          ))}
        <button
          className="expand-btn"
          title={expanded ? "Réduire la vue" : "Agrandir la vue"}
          aria-label={expanded ? "Réduire la vue" : "Agrandir la vue"}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize size={15} /> : <Maximize size={15} />}
        </button>
        {calcError && (
          <div className="stage-alert" role="alert">
            {calcError}
          </div>
        )}
      </div>
      <div className="stage-footer">
        <span className="stage-status">
          <i />
          {model
            ? sim.state === "ready"
              ? "Drapé simulé"
              : "Aperçu paramétrique"
            : view === "patron"
              ? "Tracé à plat"
              : "Placement sur la laize"}
        </span>
        {model && garmentOf(p) === "skirt" && (
          <button
            disabled={sim.state === "pending" || !!calcError || !!sceneError}
            onClick={drape}
          >
            {sim.state === "pending" ? (
              <LoaderCircle className="spinning" size={14} />
            ) : (
              <WandSparkles size={14} />
            )}{" "}
            {sim.state === "pending"
              ? "Calcul en cours…"
              : sim.state === "ready"
                ? "Revoir l’aperçu"
                : "Simuler le tissu"}
          </button>
        )}
      </div>
      {simMessage && (
        <div className="inline-error" role="alert">
          {simMessage}
        </div>
      )}
    </section>
  );
}
