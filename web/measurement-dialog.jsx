import React, { useState } from "react";
import { Dialog } from "./dialogs";
import { api } from "./project";
import { GARMENTS, MEASURES, PROFILES, garmentOf, measureKeys, measurementGroups, withMeasurements } from "./catalog";
import "./measurements.css";

const tips = {
  height: "Du sol au sommet de la tête, pieds nus.",
  chest: "À l’horizontale, au plus fort de la poitrine.",
  upperBust: "Faire passer le ruban sous les aisselles et au-dessus du saillant de la poitrine, sans serrer.",
  underBust: "Mesurer à l’horizontale directement sous la poitrine, en respirant normalement.",
  neck: "À la base du cou, là où repose le pied de col.",
  shoulder: "Dans le dos, d’une pointe d’épaule à l’autre.",
  shoulderSlope: "Angle entre l’horizontale et la ligne qui relie la base du cou à la pointe de l’épaule.",
  hpsToBust: "Depuis la jonction cou-épaule jusqu’à la pointe de poitrine.",
  hpsToWaistBack: "De la jonction cou-épaule à la taille, en suivant le dos.",
  waistToArmpit: "Sur le côté, de la taille jusqu’au niveau d’une règle tenue horizontalement sous l’aisselle.",
  biceps: "Autour du bras au plus fort, bras relâché.",
  armLength: "De la pointe d’épaule au poignet en passant par le coude légèrement fléchi.",
  shoulderToElbow: "De la pointe d’épaule à la pointe du coude.",
  wrist: "Autour du poignet au niveau de l’os.",
  waist: "Autour du creux naturel de la taille.",
  highHip: "À l’horizontale, autour des petites hanches au niveau des os du bassin.",
  hip: "Autour de la partie la plus forte des hanches et des fesses.",
  waistToHighHip: "Sur le côté, de la taille au ruban des petites hanches.",
  hipDepth: "Sur le côté, de la taille au niveau du tour de bassin.",
  rise: "Assis sur une chaise ferme, à la verticale de la taille à l’assise.",
  thigh: "Autour de la cuisse à son point le plus fort.",
  inseam: "À l’intérieur de la jambe, du creux de l’entrejambe jusqu’à la cheville.",
  crotchToKnee: "À l’intérieur de la jambe, du creux de l’entrejambe au milieu du genou.",
  knee: "Autour du genou sur la rotule, jambe légèrement fléchie.",
  ankle: "Autour de la cheville au niveau des malléoles.",
};
const basic = ["height", "waist", "hip", "hipDepth"];

export function MeasurementDialog({ p, edit, close }) {
  const garment = garmentOf(p);
  const [group, setGroup] = useState(garment === "trousers" || garment === "skirt" ? 2 : 0);
  const [values, setValues] = useState(() => ({ ...p.measures }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const extra = garment === "shirt" ? ["shoulderSlope", "hpsToWaistBack", "waistToArmpit", "biceps", "wrist"]
    : garment === "trousers" ? ["crotchToKnee", "knee", "ankle"]
    : p.patternId === "strapless-dress" ? ["upperBust", "underBust", "hpsToBust"] : [];
  const active = new Set([...measureKeys(garment, p.patternId), ...extra]);
  const fields = measurementGroups[group].fields;
  function update(key, value) {
    setError("");
    setValues((old) => ({ ...old, [key]: value }));
  }
  async function save(event) {
    event.preventDefault();
    const measures = { ...p.measures };
    for (const [key, [label, min, max, unit = "cm"]] of Object.entries(MEASURES)) {
      const raw = String(values[key] ?? "").trim();
      if (!raw) {
        if (basic.includes(key)) measures[key] = PROFILES[p.profile][key];
        else delete measures[key];
        continue;
      }
      const value = Number(raw.replace(",", "."));
      if (!Number.isFinite(value) || value < min || value > max) {
        setGroup(measurementGroups.findIndex((section) => section.fields.includes(key)));
        setError("La mesure « " + label + " » doit être comprise entre " + min + " et " + max + " " + unit + ".");
        return;
      }
      measures[key] = value;
    }
    if (measures.crotchToKnee != null && measures.crotchToKnee >= (measures.inseam ?? PROFILES[p.profile].inseam)) {
      setGroup(2);
      setError("La distance jusqu’au genou doit être inférieure à l’entrejambe complète.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("pattern", "POST", withMeasurements(p, measures));
      edit((old) => withMeasurements(old, measures));
      close();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Toutes les mensurations" close={() => { if (!busy) close(); }} wide>
      <form className="measurement-form" onSubmit={save}>
        <p>Relève les mesures du corps sans ajouter d’aisance. Tu peux compléter cette fiche sur plusieurs vêtements. Un champ vide utilise le calcul du modèle.</p>
        <div className="measure-regions" aria-label="Zone du corps">
          {measurementGroups.map(({ name }, i) => (
            <button type="button" key={name} aria-pressed={group === i} onClick={() => setGroup(i)}>{name}</button>
          ))}
        </div>
        {[
          ["Mesures de coupe", fields.filter((key) => active.has(key))],
          ["Autres mesures du mannequin", fields.filter((key) => !active.has(key))],
        ].filter(([, keys]) => keys.length).map(([title, keys]) => (
        <section className="body-measure-section" key={title} aria-label={title}>
          <h3>{title}</h3>
          <div className="body-measure-fields">
          {keys.map((key) => {
            const [label, , , unit = "cm"] = MEASURES[key];
            return (
              <label key={key} className="body-measure-field">
                <span>{label}</span>
                <span className="body-measure-value">
                  <input type="text" inputMode="decimal" aria-label={label}
                    aria-describedby={"how-" + key} value={values[key] ?? ""}
                    placeholder={basic.includes(key) ? String(PROFILES[p.profile][key]) : "Auto"}
                    onChange={(e) => update(key, e.target.value)} />
                  <small>{unit}</small>
                </span>
                <small id={"how-" + key}>{tips[key]}</small>
              </label>
            );
          })}
          </div>
        </section>))}
        {error && <p role="alert" className="inline-error">{error}</p>}
        <div className="measure-actions">
          <span>{GARMENTS[garment].label} · mannequin {p.profile}</span>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Vérification…" : "Appliquer les mesures"}</button>
        </div>
      </form>
    </Dialog>
  );
}
