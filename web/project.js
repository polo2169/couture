import { resolveDimensionLinks } from "./studio-dimension-links.js";
import { stepHistory } from "./project-history.js";
import { modelById, modelFit, modelOf, styledTrouser } from "./models";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  defaultButtons,
  defaultZip,
  defaultLength,
  fillMeasures,
  GARMENTS,
} from "./catalog";

export function makeProject(
  name = "Jupe droite",
  garment = "skirt",
  source,
  patternId,
) {
  const model = modelById(patternId) || modelOf({ garment });
  patternId = model?.patternId;
  const tailoredPants = styledTrouser(patternId);
  const profile = source?.profile || "femme";
  const measures = fillMeasures(garment, profile, source?.measures, patternId);
  return {
    name: name || model?.name || GARMENTS[garment].title,
    ...(patternId && { patternId }),
    garment,
    profile,
    measures,
    ...(source?.measurementReference && {
      measurementReference: source.measurementReference,
    }),
    ...(source?.profileMeasures && {
      profileMeasures: { ...source.profileMeasures },
    }),
    settings: garment === "custom" ? {
      customPieces: [], allowance: 1, fabricWidth: 140, fabricFold: false, color: model.color,
    } : {
      length: defaultLength(garment, profile, measures, patternId),
      flare: garment === "skirt" ? 4 : 0,
      ...modelFit(patternId, garment, profile),
      allowance: 1,
      fabricWidth: 140,
      fabricFold: true,
      waistband: garment === "trousers" || garment === "skirt",
      color:
        model?.color ||
        { skirt: "#A65F48", shirt: "#84856A", trousers: "#536676" }[garment],
      ...(patternId === "gathered-dress" && {
        fabric: { kind: "canvas" },
        fabricZones: { skirt: { kind: "gingham", widthCm: 4, angle: 0, color: "#98606A" } },
      }),
      pocket: tailoredPants || garment === "waistcoat" || garment === "jacket",
      pleats: false,
      loops: tailoredPants && patternId !== "dress-trousers",
      slit: false,
      buttons: garment === "shirt",
      fly: garment === "trousers",
      buttonConfig: defaultButtons(garment, profile),
      zipConfig: { ...defaultZip(profile), ...(tailoredPants && { visible: false }) },
    },
  };
}
export const fmt = (n) =>
  Number.isFinite(Number(n))
    ? Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 1 })
    : "—";

export async function api(path, method = "GET", body, options = {}) {
  const response = await fetch("/api/" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    ...options,
  });
  if (!response.ok) {
    let message = "Le serveur de l’atelier ne peut pas traiter cette demande.";
    try {
      const e = await response.json();
      if (typeof e.detail === "string") message = e.detail;
    } catch {}
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return;
  return response.headers.get("content-type")?.includes("application/pdf")
    ? response.blob()
    : response.json();
}
export function useWorkspace() {
  const [project, setProject] = useState(null),
    [records, setRecords] = useState([]),
    [status, setStatus] = useState("Chargement…"),
    [error, setError] = useState("");
  const active = useRef(null),
    current = useRef(null),
    saved = useRef(null),
    promise = useRef(Promise.resolve()),
    timer = useRef(0),
    history = useRef({ past: [], future: [], key: "", at: 0 });
  const [epoch, refresh] = useState(0);
  const recordList = useCallback(
    (row) => setRecords((xs) => [row, ...xs.filter((x) => x.id !== row.id)]),
    [],
  );
  function load(row) {
    clearTimeout(timer.current);
    active.current = row;
    saved.current = row.project;
    current.current = row.project;
    setProject(row.project);
    setError("");
    setStatus("Enregistré localement");
    history.current = { past: [], future: [], key: "", at: 0 };
    refresh((n) => n + 1);
    localStorage.setItem("lisiere:selected", row.id);
  }
  function restore(row) {
    load(row);
    try {
      const d = JSON.parse(localStorage.getItem("lisiere:draft:" + row.id));
      if (d && d.revision === row.revision) {
        current.current = d.project;
        setProject(d.project);
        setStatus("Brouillon retrouvé");
        timer.current = setTimeout(() => {
          flush().catch(() => {});
        }, 500);
      }
    } catch {}
  }
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const run = async () => {
      const row = active.current,
        data = current.current;
      if (!row || saved.current === data) return row;
      setStatus("Enregistrement…");
      try {
        const result = await api("projects/" + row.id, "PUT", {
          project: data,
          revision: row.revision,
        });
        recordList(result);
        if (active.current?.id === row.id) {
          active.current = result;
          saved.current = data;
          setError("");
          if (current.current === data) {
            setStatus("Enregistré localement");
            localStorage.removeItem("lisiere:draft:" + row.id);
          } else {
            setStatus("Modifications en cours");
            localStorage.setItem(
              "lisiere:draft:" + row.id,
              JSON.stringify({
                revision: result.revision,
                project: current.current,
              }),
            );
          }
        }
        return result;
      } catch (e) {
        setStatus("Sauvegarde en attente");
        setError(e.message);
        throw e;
      }
    };
    const next = promise.current.catch(() => {}).then(run);
    promise.current = next;
    return next;
  }, [recordList]);
  function apply(next) {
    current.current = next;
    setProject(next);
    setStatus("Modifications en cours");
    const row = active.current;
    if (row)
      localStorage.setItem(
        "lisiere:draft:" + row.id,
        JSON.stringify({ revision: row.revision, project: next }),
      );
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush().catch(() => {}), 450);
  }
  function edit(change, key = "") {
    const old = current.current;
    if (!old) return;
    const next = change(old);
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    const h = history.current,
      now = Date.now();
    if (!key || h.key !== key || now - h.at > 500)
      h.past = [...h.past.slice(-49), old];
    h.key = key;
    h.at = now;
    h.future = [];
    apply(next);
  }
  function goToEdit(offset) {
    const next=stepHistory(history.current,current.current,offset);
    if(next!==current.current)apply(next);
  }
  function undo() {goToEdit(-1);}
  function redo() {goToEdit(1);}
  useEffect(() => {
    let live = true;
    api("projects")
      .then(async (rows) => {
        if (!live) return;
        let row =
          rows.find((x) => x.id === localStorage.getItem("lisiere:selected")) ||
          rows[0];
        if (live) {
          setRecords(rows);
          if (row) restore(row);
          else setStatus("Bibliothèque vide");
        }
      })
      .catch((e) => {
        if (live) {
          setStatus("Connexion indisponible");
          setError(e.message);
        }
      });
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
  }, []);
  async function open(row) {
    await flush();
    const rows = await api("projects");
    setRecords(rows);
    const found = rows.find((x) => x.id === row.id);
    if (found) restore(found);
    else throw new Error("Ce projet a été supprimé.");
  }
  async function create(name, duplicate = false, garment = "skirt", patternId, mannequin) {
    if (!duplicate) await flush();
    else {
      clearTimeout(timer.current);
      await promise.current.catch(() => {});
    }
    const next = duplicate
      ? { ...current.current, name }
      : makeProject(name, garment, mannequin ?? current.current, patternId);
    const row = await api("projects", "POST", next);
    recordList(row);
    load(row);
  }
  async function remove(row) {
    if (active.current?.id === row.id) await flush();
    const target = active.current?.id === row.id ? active.current : row;
    await api("projects/" + row.id + "?revision=" + target.revision, "DELETE");
    localStorage.removeItem("lisiere:draft:" + row.id);
    const rows = await api("projects");
    setRecords(rows);
    if (active.current?.id === row.id) {
      if (rows.length) restore(rows[0]);
      else {
        active.current = null;
        current.current = null;
        saved.current = null;
        setProject(null);
        setStatus("Bibliothèque vide");
        setError("");
        localStorage.removeItem("lisiere:selected");
      }
    }
  }
  async function importProject(data, { restoreDeleted = false } = {}) {
    if (!restoreDeleted) await api("pattern", "POST", data);
    if (data.settings?.dimensionLinks) data=resolveDimensionLinks(null,data);
    await flush();
    const row = await api("projects", "POST", data);
    recordList(row);
    load(row);
    return row;
  }
  async function list() {
    await flush();
    const rows = await api("projects");
    setRecords(rows);
  }
  return {
    project,
    records,
    activeId: active.current?.id,
    status,
    error,
    edit,
    undo,
    redo,
    history: history.current,
    goToEdit,
    canUndo: !!history.current.past.length,
    canRedo: !!history.current.future.length,
    epoch,
    open,
    create,
    list,
    flush,
    remove,
    importProject,
  };
}
