import React, { useRef, useState } from "react";
import {
  Download,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { Dialog } from "./dialogs";
import { api } from "./project";
import { GARMENTS, garmentOf } from "./catalog";
import { GarmentArt } from "./garment-art";
import { modelOf, modelPreviewUrl } from "./models";
import { packSamples, unpackSamples } from "./fabrics";
import { piecePath } from "./custom-drawing-geometry.js";
import { arrange } from "./studio-sheet-layout.js";
import { pieceStrokes } from "./studio-sketch-strokes.js";
import "./library.css";

const BACKUP_TYPE = "lisiere.projet";
const PROFILES = ["femme", "homme", "enfant"];
const MEASURE_RANGES = {
  height: [60, 230],
  waist: [34, 200],
  hip: [36, 220],
  hipDepth: [7, 45],
};

function record(value) {
  return value !== null && !Array.isArray(value) && typeof value === "object";
}

function readProject(data) {
  if (!record(data))
    throw new Error("Le fichier ne contient pas de projet Lisière.");
  let project = data;
  if ("format" in data || "version" in data) {
    if (data.format !== BACKUP_TYPE || data.version !== 1) {
      throw new Error("Ce format de sauvegarde n’est pas pris en charge.");
    }
    project = data.project;
  }
  if (
    !record(project) ||
    typeof project.name !== "string" ||
    !project.name.trim() ||
    project.name.length > 100 ||
    !Object.hasOwn(GARMENTS, garmentOf(project)) ||
    !PROFILES.includes(project.profile) ||
    !record(project.settings) ||
    !record(project.measures)
  ) {
    throw new Error(
      "Le nom, le mannequin, les mensurations ou les réglages du projet sont invalides.",
    );
  }
  const validMeasures = (measures) =>
    record(measures) &&
    Object.entries(MEASURE_RANGES).every(
      ([key, [min, max]]) =>
        !Object.hasOwn(measures, key) ||
        (Number.isFinite(measures[key]) &&
          measures[key] >= min &&
          measures[key] <= max),
    );
  if (!validMeasures(project.measures))
    throw new Error(
      "Une mensuration du mannequin est hors limites.",
    );
  if (
    project.profileMeasures !== undefined &&
    (!record(project.profileMeasures) ||
      Object.entries(project.profileMeasures).some(
        ([key, value]) => !PROFILES.includes(key) || !validMeasures(value),
      ))
  ) {
    throw new Error(
      "Les mensurations gardées pour les autres profils sont invalides.",
    );
  }
  if (
    project.profileLengths !== undefined &&
    (!record(project.profileLengths) ||
      Object.entries(project.profileLengths).some(
        ([key, value]) =>
          !PROFILES.includes(key) ||
          !Number.isFinite(value) ||
          value < 15 ||
          value > (["dress", "custom"].includes(garmentOf(project)) ? 170 : 155),
      ))
  ) {
    throw new Error(
      "Les longueurs gardées pour les autres profils sont invalides.",
    );
  }
  if (
    project.settings.color !== undefined &&
    (typeof project.settings.color !== "string" ||
      !/^#[\da-f]{6}$/i.test(project.settings.color))
  ) {
    throw new Error("La couleur du tissu dans la sauvegarde est invalide.");
  }
  return project;
}

export async function readStudioProjectFile(file) {
  if (file.size > 2 * 1024 * 1024) throw new Error("Ce fichier dépasse 2 Mo.");
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error(
      "Le fichier sélectionné ne contient pas un document JSON lisible.",
    );
  }
  const project = await unpackSamples(readProject(data), data);
  const drawing = project.garment === "custom"
    ? project
    : await api("drawing/from-pattern", "POST", project);
  return {
    ...drawing,
    name: project.name,
    settings: { ...drawing.settings, studio: true },
  };
}

export async function saveProjectFile(project) {
  const payload = {
    format: BACKUP_TYPE,
    version: 1,
    exportedAt: new Date().toISOString(),
    ...(await packSamples(project)),
    project,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const link = document.createElement("a");
  const fileName =
    project.name.replace(/[^\p{L}\p{N} _.-]/gu, "-").trim() || "Projet";
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = fileName + " – Lisière.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function PatternThumbnail({ pieces }) {
  const { layouts, box } = arrange(pieces);
  const margin = Math.max(2, box.w * 0.06, box.h * 0.06);
  const viewBox = [box.x - margin, box.y - margin, box.w + 2 * margin, box.h + 2 * margin].join(" ");
  return (
    <svg viewBox={viewBox} className="studio-project-preview" aria-hidden="true">
      {pieces.map(piece => (
        <g key={piece.id} transform={`translate(${layouts.get(piece.id).join(" ")})`}>
          {pieceStrokes(piece).map((stroke, index) => (
            <path key={index} d={piecePath(stroke)} fill={stroke.closed ? "var(--paper)" : "none"} />
          ))}
          {piece.sketchGuides?.map((guide, index) => (
            <path key={index} d={piecePath(guide)} fill="none" strokeDasharray="3 2" />
          ))}
        </g>
      ))}
    </svg>
  );
}

function ProjectArt({ project }) {
  const pieces = project.garment === "custom" && project.settings.customPieces;
  return (
    <div
      className="project-illustration graph"
      style={{ "--swatch": project.settings.color }}
    >
      {pieces?.length ? (
        <PatternThumbnail pieces={pieces} />
      ) : project.garment !== "custom" && project.patternId && modelOf(project) ? (
        <img
          src={modelPreviewUrl(project.patternId)}
          alt=""
          className="saved-model-thumb"
        />
      ) : (
        <GarmentArt garment={garmentOf(project)} />
      )}
    </div>
  );
}

export function Library({ ws, onOpen, onNew, onEmpty }) {
  const picker = useRef(null),
    locked = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null),
    [removed, setRemoved] = useState([]);
  const [notice, setNotice] = useState("");
  const [archive, setArchive] = useState(null);

  async function action(callback) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await callback();
    } catch (e) {
      setError(e.message || "L’opération a échoué.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function importFile(file) {
    if (!file) return;
    await action(async () => {
      const project = await readStudioProjectFile(file);
      const row = await ws.importProject(project);
      setNotice("Projet importé sous le nom « " + project.name + " ».");
      if (row && onOpen) await onOpen(row);
    });
  }
  async function download(row) {
    await action(async () => {
      const project =
        row.id === ws.activeId && ws.project ? ws.project : row.project;
      readProject(project);
      await api("pattern", "POST", project);
      await saveProjectFile(project);
      setNotice(
        "La sauvegarde de « " + project.name + " » est prête à télécharger.",
      );
    });
  }
  async function showEditions(row) {
    await action(async () => {
      const rows = await api("projects/" + row.id + "/exports");
      setArchive({ name: row.project.name, rows });
    });
  }
  async function remove() {
    const row = pendingDelete;
    if (!row) return;
    await action(async () => {
      const project =
        row.id === ws.activeId && ws.project ? ws.project : row.project;
      const last = ws.records.length === 1;
      await ws.remove(row);
      setRemoved((old) => [...old, { id: row.id, project }]);
      setPendingDelete(null);
      if (last) onEmpty?.();
    });
  }
  async function restore(entry) {
    await action(async () => {
      await ws.importProject(entry.project, { restoreDeleted: true });
      setRemoved((old) => old.filter((item) => item.id !== entry.id));
      setNotice("Projet « " + entry.project.name + " » restauré.");
    });
  }
  return (
    <div className="library">
      <div className="project-bar">
        <div>
          <div className="eyebrow">
            <Folder size={14} /> Bibliothèque locale
          </div>
          <h1>Mes projets</h1>
        </div>
        <div className="project-actions library-project-actions">
          <button
            type="button"
            className="outline"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            <Upload size={16} />
            Importer une sauvegarde
          </button>
          <input
            className="library-file"
            aria-label="Choisir une sauvegarde JSON"
            ref={picker}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              importFile(file);
            }}
          />
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={onNew}
          >
            <Plus size={16} />
            Nouveau projet
          </button>
        </div>
      </div>
      {error && !pendingDelete && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="library-notice" role="status">
          {notice}
        </p>
      )}
      {removed.map((entry) => (
        <div key={entry.id} className="library-undo" role="status">
          <span>« {entry.project.name} » a été supprimé.</span>
          <button
            className="text-btn"
            type="button"
            disabled={busy}
            onClick={() => restore(entry)}
          >
            <RotateCcw size={14} />
            Recréer le projet avec ses réglages
          </button>
        </div>
      ))}
      {!ws.records.length && (
        <div className="library-empty">
          <FolderOpen size={30} />
          <h2>Aucun projet enregistré</h2>
          <p>
            Choisis un vêtement ou importe une sauvegarde depuis ton appareil.
          </p>
        </div>
      )}
      <div className="project-list">
        {ws.records.map((row) => (
          <article key={row.id} className="project-card">
            <ProjectArt project={row.project} />
            <div className="card-meta">
              <h2>{row.project.name}</h2>
              <span>
                {modelOf(row.project)?.name ||
                  GARMENTS[garmentOf(row.project)].label}{" "}
                · Profil {row.project.profile}
              </span>
              <small>
                Modifié le{" "}
                {new Date(row.updated).toLocaleDateString("fr-FR", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </small>
            </div>
            <div className="card-actions library-card-actions">
              <button
                type="button"
                className="outline"
                disabled={busy}
                onClick={() => action(() => onOpen(row))}
              >
                Ouvrir le projet
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Télécharger la sauvegarde JSON"
                aria-label={"Sauvegarder " + row.project.name}
                disabled={busy}
                onClick={() => download(row)}
              >
                <Download size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={busy}
                title="PDF validés"
                aria-label={"PDF validés de " + row.project.name}
                onClick={() => showEditions(row)}
              >
                <FileText size={16} />
              </button>
              <button
                type="button"
                className="icon-btn remove-project"
                title="Supprimer le projet"
                aria-label={"Supprimer " + row.project.name}
                disabled={busy}
                onClick={() => {
                  setError("");
                  setPendingDelete(row);
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>
        ))}
      </div>
      {archive && (
        <Dialog title="PDF validés" close={() => setArchive(null)}>
          <p>{archive.name}</p>
          {archive.rows.length ? (
            <div className="editions">
              {archive.rows.map(edition => (
                <a key={edition.id} href={edition.url} download>
                  Révision {edition.revision} · {new Date(edition.created).toLocaleString("fr-FR")}
                  <Download size={14} />
                </a>
              ))}
            </div>
          ) : <p>Aucun PDF validé pour ce projet.</p>}
        </Dialog>
      )}
      {pendingDelete && (
        <Dialog
          title="Supprimer le projet"
          close={() => {
            if (!locked.current) setPendingDelete(null);
          }}
        >
          <p>
            Supprimer « {pendingDelete.project.name} » et ses PDF validés de la
            bibliothèque de l’atelier&nbsp;?
          </p>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="outline"
              autoFocus
              disabled={busy}
              onClick={() => setPendingDelete(null)}
            >
              Conserver
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 size={15} />
              Supprimer
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
