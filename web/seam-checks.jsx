import React, { useEffect, useRef, useState } from "react";
import { Check, Ruler } from "lucide-react";
import { api } from "./project";
import "./seam-checks.css";

const format = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const cm = value => format.format(value);
const difference = value => (value > 0 ? "+" : "") + cm(value);

function Comparison({ before, after }) {
  const edges = [...before.seam, ...after.seam];
  const xs = edges.map(p => p[0]), ys = edges.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const width = Math.max(...xs) - x, height = Math.max(...ys) - y;
  return <figure className="seam-comparison">
    <svg role="img" aria-label={after.name} viewBox={`${x-1.2} ${y-1.2} ${width+2.4} ${height+2.4}`}>
      <polygon className="seam-old" points={before.seam.map(p => p.join(",")).join(" ")} />
      <polygon className="seam-new" points={after.seam.map(p => p.join(",")).join(" ")} />
      {after.marks.filter(m => m.type === "notch").map((m, i) =>
        <polyline key={i} className="seam-cran" points={m.points.map(p => p.join(",")).join(" ")} />)}
    </svg>
    <figcaption>{after.name}</figcaption>
  </figure>;
}

function Distances({ row }) {
  return <div className="seam-distances">{row.sections.map(s =>
    <div key={s.label}><strong>{s.label}</strong>
      <span>{cm(s.referenceCm)} / {cm(s.mateCm)} cm · écart {difference(s.deltaCm)} cm</span>
      {s.referenceNotchCm != null && <small>Cran depuis l’épaule à {cm(s.expectedNotchCm)} cm sur la manche · mesuré {cm(s.mateNotchCm)} cm</small>}
    </div>)}</div>;
}

export function SeamChecks({ p, draft, edit }) {
  const [preview, setPreview] = useState(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  useEffect(() => {
    setPreview(null); setError(""); setBusy(false);
    return () => request.current?.abort();
  }, [p]);
  const rows = draft?.seamChecks || [];
  if (!rows.length) return p?.settings?.seamMatches?.length > 0 && !draft ?
    <div className="seam-checks"><button type="button" className="outline"
      onClick={() => edit(old => ({ ...old, settings: { ...old.settings, seamMatches: [] } }))}>
      Retirer les ajustements automatiques de couture
    </button></div> : null;
  const count = rows.filter(r => !r.ok).length;
  const isShirt = p.garment === "shirt";
  const shown = preview?.origin === p ? preview : null;

  async function check(candidate, id) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPreview(null); setError(""); setBusy(true);
    try {
      const proposed = await api("pattern", "POST", candidate, { signal: controller.signal });
      if (!controller.signal.aborted) {
        if (id) setPreview({ id, candidate, draft: proposed, origin: p });
        else edit(old => old === p ? candidate : old);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function changeMatch(row) {
    const matches = p.settings?.seamMatches || [];
    const updated = row.active ? matches.filter(id => id !== row.id) : [...new Set([...matches, row.id])];
    check({ ...p, settings: { ...p.settings, seamMatches: updated } }, row.id);
  }

  return <details className="seam-checks">
    <summary><Ruler size={16}/> Contrôle des coutures <small>{count ? `${count} à vérifier` : "Raccords vérifiés"}</small></summary>
    <p>Les longueurs suivent la ligne de piqûre, avec une tolérance de 1 mm.</p>
    {isShirt && <label className="seam-ease">Embu total de tête de manche
      <select aria-label="Embu total de tête de manche" value={p.settings?.sleeveCapEase ?? 0} disabled={busy}
        onChange={e => check({ ...p, settings: { ...p.settings, sleeveCapEase: Number(e.target.value) } })}>
        {Array.from(new Set([0, .5, 1, 1.5, 2, 2.5, 3, 3.5, 4, p.settings?.sleeveCapEase ?? 0])).sort((a,b) => a-b).map(n =>
          <option value={n} key={n}>{cm(n)} cm</option>)}
      </select>
    </label>}
    {rows.map(row => {
      const next = shown?.id === row.id ? shown.draft.seamChecks.find(r => r.id === row.id) : null;
      return <section key={row.id} className="seam-row">
        <h4>{row.label}<small className={row.ok ? "seam-ok" : "seam-warning"}>{row.ok ? <><Check size={12}/> Compatible</> : "À raccorder"}</small></h4>
        {row.id === "neck" && <small>Ligne d’encolure / base du pied de col, mesurées de part et d’autre du cran d’épaule.</small>}
        {row.id === "armhole" && <small>Emmanchure / tête de manche.</small>}
        <Distances row={row}/>
        {row.id === "armhole" && <small>Écart calculé après déduction de l’embu choisi.</small>}
        {row.targetIds.length > 0 && (!row.ok || row.active) &&
          <button type="button" className="outline" disabled={busy} onClick={() => changeMatch(row)}>
            {row.active ? "Retirer l’ajustement automatique…" : "Voir la correction proposée"}
          </button>}
        {!row.ok && !row.targetIds.length && <small>Dans « Retoucher », ajustez le côté ou l’entrejambe du devant ou du dos selon l’écart mesuré.</small>}
        {next && <div className="seam-preview" aria-live="polite">
          <h4>{row.active ? "Après retrait de l’ajustement" : "Après correction"}</h4>
          <div className="seam-images">{row.targetIds.map(id => <Comparison key={id}
            before={draft.pieces.find(piece => piece.id === id)} after={shown.draft.pieces.find(piece => piece.id === id)}/>)}</div>
          <small>Pointillés bruns · tracé actuel. Trait vert · tracé proposé.</small>
          <Distances row={next}/>
          <div className="seam-actions"><button type="button" className="primary" disabled={!row.active && !next.ok}
            onClick={() => edit(old => old === shown.origin ? shown.candidate : old)}>
            {row.active ? "Confirmer le retrait" : "Appliquer au patron"}
          </button><button type="button" className="text-btn" onClick={() => setPreview(null)}>Annuler</button></div>
        </div>}
      </section>;
    })}
    {busy && <p role="status">Mesure des raccords en cours…</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
