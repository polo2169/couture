import React, { useEffect, useRef, useState } from "react";
import { Archive, Download, MapPin } from "lucide-react";
import { Dialog } from "./dialogs";
import { api } from "./project";
import "./fitting-journal.css";

const statusNames = { same: "Identique", changed: "Modifiée", added: "Ajoutée", removed: "Retirée" };
const size = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
const noteId = () => globalThis.crypto?.randomUUID?.() || `note-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const coords = (pts) => pts.map((p) => p.join(",")).join(" ");
const round = (n) => Math.round(n * 100) / 100;

function Drawing({ shape, version, radius }) {
  if (!shape) return null;
  return <g className={"fit-layer fit-" + version} pointerEvents="none">
    <polygon points={coords(shape.points)} />
    <polygon className="fit-seam" points={coords(shape.seam)} />
    {shape.marks.map((line, i) => line.length === 1
      ? <circle key={i} cx={line[0][0]} cy={line[0][1]} r={radius * 0.24} />
      : <polyline key={i} className="fit-mark" points={coords(line)} />)}
  </g>;
}

function PieceOverlay({ piece, notes, pin, selectPin, newPin, afterLabel }) {
  const svg = useRef(null);
  const [view, setView] = useState("both");
  const baseline = piece.before;
  const points = [...(baseline?.points || []), ...(piece.after?.points || [])];
  const xs = points.map((pt) => pt[0]), ys = points.map((pt) => pt[1]);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const span = Math.max(1, width, height), pad = span * 0.085;
  const radius = span * 0.025;
  const showBefore = view !== "after" && baseline;
  const showAfter = view !== "before" && piece.after;
  function place(event) {
    const transform = svg.current?.getScreenCTM();
    if (!transform) return;
    const point = svg.current.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(transform.inverse());
    newPin(round(local.x), round(local.y));
  }
  function keyboardPin() {
    const [a, b] = baseline.points;
    newPin(round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2));
  }
  return <div className="fit-canvas">
    {baseline && piece.after && <div className="fit-switch" role="group" aria-label="Tracés affichés">
      {[["before", "Avant"], ["both", "Superposer"], ["after", "Après"]].map(([value, name]) =>
        <button type="button" key={value} aria-pressed={view === value} onClick={() => setView(value)}>{name}</button>)}
    </div>}
    <svg ref={svg} aria-label={"Comparaison de la pièce " + piece.name} viewBox={`${left - pad} ${top - pad} ${width + 2 * pad} ${height + 2 * pad}`}>
      {showBefore && <polygon className="fit-hit" points={coords(baseline.points)} onClick={place} />}
      {showBefore && <Drawing shape={baseline} version="before" radius={radius} />}
      {showAfter && <Drawing shape={piece.after} version="after" radius={radius} />}
      {showBefore && notes.map((n, i) =>
        <g key={n.id} className="fit-pin" transform={`translate(${n.x} ${n.y})`} onClick={() => selectPin(n)}>
          <title>{n.text}</title>
          <circle r={radius * 1.65} fill="transparent" />
          <circle r={radius} fill="#86472f" />
          <text y={radius * 0.36} fontSize={radius * 1.15}>{i + 1}</text>
        </g>)}
      {showBefore && pin && <circle cx={pin.x} cy={pin.y} r={radius * 1.3} fill={pin.id ? "none" : "#fffdf8"} stroke="#884c39" strokeWidth={radius / 3} pointerEvents="none" />}
    </svg>
    <div className="fit-legend">
      {showBefore && <span className="before">Toile de référence</span>}
      {showAfter && <span className="after">{afterLabel}</span>}
    </div>
    {showBefore && <button type="button" className="outline fit-keypin" onClick={keyboardPin}>
      <MapPin size={15} /> Placer une note sur le bord de la pièce
    </button>}
  </div>;
}

function Notes({ notes, pin, setPin, saveNote, eraseNote, canPin }) {
  return <section className="fit-notes">
    <h3>Notes sur cette pièce</h3>
    {notes.length > 0 && <ol>{notes.map((n, i) => <li key={n.id}>
      <button type="button" onClick={() => setPin(n)} aria-label={`Modifier la note ${i + 1} : ${n.text}`}>
        <span className="fit-note-number">{i + 1}</span><span>{n.text}</span>
        {n.cm != null && <strong>{n.cm > 0 ? "+" : ""}{n.cm.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} cm</strong>}
      </button>
    </li>)}</ol>}
    {canPin && !pin && <p>Touche l’emplacement à retoucher sur la toile de référence.</p>}
    {pin && <form className="fit-note-form" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const text = fields.get("comment").trim();
      const amount = fields.get("amount").trim().replace(",", ".");
      const cm = amount ? Number(amount) * Number(fields.get("direction")) : null;
      saveNote({ ...pin, text, cm });
    }} key={pin.id || "nouvelle-note"}>
      <label>Observation<textarea required name="comment" maxLength={1000} rows="2" defaultValue={pin.text || ""} placeholder="Ex. Reprendre le côté à la hanche" /></label>
      <div className="fit-correction">
        <label>Correction<select name="direction" aria-label="Correction" defaultValue={pin.cm < 0 ? "-1" : "1"}><option value="1">Ajouter</option><option value="-1">Retirer</option></select></label>
        <label>Valeur (cm)<input type="text" name="amount" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" placeholder="Facultatif" defaultValue={pin.cm == null ? "" : Math.abs(pin.cm)} /></label>
      </div>
      <div className="fit-actions">
        <button className="primary" type="submit">Enregistrer la note</button>
        <button className="outline" type="button" onClick={() => setPin(null)}>Annuler</button>
        {pin.id && <button className="fit-link" type="button" onClick={() => eraseNote(pin.id)}>Supprimer la note</button>}
      </div>
    </form>}
  </section>;
}

export function FittingJournal({ p, edit, close }) {
  const entries = p.fittings || [];
  const [chosen, setChosen] = useState(entries.at(-1)?.id);
  const entry = entries.find((item) => item.id === chosen) || entries.at(-1);
  const [against, setAgainst] = useState("");
  const other = entries.find((item) => item.id === against && item.id !== entry?.id);
  const [name, setName] = useState(""), [result, setResult] = useState(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const [pieceId, setPieceId] = useState(""), [pin, setPin] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const project = useRef(p);
  project.current = p;
  useEffect(() => {
    setResult(null);
    setError("");
    setPin(null);
    setConfirmDelete(false);
    if (!entry) return;
    const ctrl = new AbortController();
    api("fitting/compare", "POST", { project: project.current, fittingId: entry.id, againstId: other?.id }, { signal: ctrl.signal })
      .then((data) => {
        if (ctrl.signal.aborted) return;
        setResult(data);
        setPieceId((current) => data.pieces.some((piece) => piece.id === current) ? current :
          (data.pieces.find((piece) => piece.status === "changed") || data.pieces[0])?.id || "");
      })
      .catch((e) => { if (!ctrl.signal.aborted) setError(e.message); });
    return () => ctrl.abort();
  }, [entry?.id, entry?.snapshot, other?.id, other?.snapshot, p.settings, p.measures, p.garment, p.profile, p.patternId]);
  const piece = result?.pieces.find((item) => item.id === pieceId);
  const notes = entry?.notes.filter((n) => n.pieceId === pieceId) || [];
  const changed = result?.pieces.filter((item) => ["added", "changed"].includes(item.status)) || [];

  async function archive(event) {
    event.preventDefault();
    setBusy("capture"); setError("");
    try {
      const row = await api("fitting/capture", "POST", { project: p, name: name.trim() || `Toile ${entries.length + 1}` });
      edit((value) => ({ ...value, fittings: [...(value.fittings || []), row] }));
      setChosen(row.id); setAgainst(""); setName("");
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  }
  function updateNotes(next) {
    if (next.length > 80) { setError("Une toile peut contenir jusqu’à 80 notes."); return; }
    const fittings = entries.map((item) => item.id === entry.id ? { ...item, notes: next } : item);
    if (size(fittings) > 175000 || size({ ...p, fittings }) > 239000) {
      setError("Le carnet est plein. Sauvegarde le projet puis retire une ancienne toile."); return;
    }
    edit((value) => ({ ...value, fittings }));
    setError(""); setPin(null);
  }
  function saveNote(note) {
    if (!note.text || (note.cm != null && (!Number.isFinite(note.cm) || Math.abs(note.cm) > 100))) {
      setError("Indique une observation et une correction de 0 à 100 cm."); return;
    }
    const row = { ...note, pieceId, id: note.id || noteId() };
    updateNotes(note.id ? entry.notes.map((item) => item.id === note.id ? row : item) : [...entry.notes, row]);
  }
  function removeArchive() {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    edit((value) => ({ ...value, fittings: value.fittings.filter((item) => item.id !== entry.id) }));
    setChosen(null); setConfirmDelete(false);
  }
  async function print() {
    setBusy("print"); setError("");
    try {
      const pdf = await api("fitting/print", "POST", { project: p, fittingId: entry.id });
      const url = URL.createObjectURL(pdf), link = document.createElement("a");
      link.href = url; link.download = `${p.name} – retouches ${p.settings.printFormat ?? "A4"}.pdf`;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  }
  return <Dialog title="Carnet d’essayage" wide close={close}><div className="fit-journal">
    <p>Archive le patron utilisé pour coudre ta toile. Tu pourras y épingler tes observations et comparer les pièces après retouche.</p>
    <form className="fit-archive" onSubmit={archive}>
      <label>Nom de la toile<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder={`Toile ${entries.length + 1}`} /></label>
      <button className="primary" disabled={!!busy || entries.length >= 12}><Archive size={16} /> {busy === "capture" ? "Archivage…" : "Archiver le patron actuel"}</button>
    </form>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {entry && <>
      <div className="fit-selection">
        <label>Toile de référence<select aria-label="Toile de référence" value={entry.id} onChange={(event) => { setChosen(event.target.value); setAgainst(""); }}>
          {entries.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>
        <label>Comparer avec<select aria-label="Comparer avec" value={other?.id || ""} onChange={(event) => setAgainst(event.target.value)}>
          <option value="">Patron actuel</option>
          {entries.filter((item) => item.id !== entry.id).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      <div className="fit-meta"><span>Révision {entry.revision} · {new Date(entry.created).toLocaleDateString("fr-FR")}</span>
        <button type="button" className="fit-link" onClick={removeArchive}>{confirmDelete ? "Confirmer le retrait de cette toile et de ses notes" : "Retirer cette archive"}</button>
        {confirmDelete && <button type="button" className="fit-link" onClick={() => setConfirmDelete(false)}>Annuler</button>}
      </div>
      {!result && !error && <p role="status">Comparaison des gabarits…</p>}
      {result && <><label>Pièce à examiner<select aria-label="Pièce à examiner" value={pieceId} onChange={(event) => { setPieceId(event.target.value); setPin(null); }}>
        {result.pieces.map((item) => <option key={item.id} value={item.id}>{item.name} · {statusNames[item.status]}</option>)}
      </select></label>
      {piece && <>
        {piece.changes.length > 0 && <p>Modification détectée · {piece.changes.join(", ")}</p>}
        <PieceOverlay key={[entry.id, other?.id, piece.id].join(":")} piece={piece} notes={notes} pin={pin}
          afterLabel={other?.name || "Patron actuel"} selectPin={setPin}
          newPin={(x,y) => setPin((current) => ({ ...current, x, y }))} />
        <Notes notes={notes} pin={pin} setPin={setPin} canPin={!!piece.before} saveNote={saveNote} eraseNote={(id) => updateNotes(entry.notes.filter((n) => n.id !== id))} />
      </>}
      {!other && <div className="fit-print">
        <span>{changed.length ? changed.map((item) => item.name).join(" · ") : "Aucune pièce à réimprimer."}</span>
        {changed.length > 0 && <button type="button" className="primary" onClick={print} disabled={!!busy}><Download size={16} />
          {busy === "print" ? "Préparation du PDF…" : `Réimprimer ${changed.length} pièce${changed.length > 1 ? "s" : ""} en ${p.settings.printFormat ?? "A4"}`}</button>}
      </div>}
      </>}
    </>}
  </div></Dialog>;
}
