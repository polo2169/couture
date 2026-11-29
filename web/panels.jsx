import React, { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Ruler,
  Scissors,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { fmt } from "./project";
import {
  PROFILES,
  MEASURES,
  GARMENTS,
  controlLimits,
  defaultLength,
  fillMeasures,
  garmentOf,
  measureKeys,
  tailoredTop,
  upperBody,
  switchFit,
  withMeasurements,
} from "./catalog";
import { PocketEditor } from "./pocket-editor";
import { fasteningSummary } from "./fastening-summary";
import { styledTrouser } from "./models";

export function IconButton({ icon: Icon, label, ...props }) {
  return (
    <button
      type="button"
      className="icon-btn"
      title={label}
      aria-label={label}
      {...props}
    >
      <Icon size={17} />
    </button>
  );
}
export function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max = 300,
  id,
  unit = "cm",
  updateWhileTyping = false,
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  function commit() {
    const n = Number(text.replace(",", "."));
    if (text.trim() && Number.isFinite(n)) {
      const next = Math.min(max, Math.max(min, n));
      onChange(next);
      setText(String(next));
    } else setText(String(value));
  }
  return (
    <label className="number-field" htmlFor={id}>
      <span>{label}</span>
      <span className="number-shell">
        <input
          id={id}
          aria-label={label}
          type="text"
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            const entry = e.target.value;
            setText(entry);
            if (updateWhileTyping && entry.trim()) {
              const n = Number(entry.replace(",", "."));
              if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
            }
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <span>{unit}</span>
      </span>
    </label>
  );
}
export function DressIcon({ type }) {
  const shoulders =
    type === "homme"
      ? "M13 8 5 10 4 16l4 1 2-4 1 8h10l1-8 2 4 4-1-1-6-8-2"
      : "M13 8 8 10 7 14l4 1 1 5-3 6h14l-3-6 1-5 4-1-1-4-5-2";
  return (
    <svg
      className="dressico"
      viewBox="0 0 32 35"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {type === "enfant" ? (
        <>
          <circle cx="16" cy="6" r="3" />
          <path d="m13 11-5 3 2 4 3-2-1 7 3 1v5m3 0v-5l3-1-2-7 3 2 2-4-5-3z" />
        </>
      ) : (
        <>
          <path d="M13 8V5c0-3 6-3 6 0v3" />
          <path d={shoulders} />
          {type === "homme" ? (
            <path d="M11 21v9h4l1-6 1 6h4v-9" />
          ) : (
            <path d="M13 26v4m6-4v4" />
          )}
        </>
      )}
    </svg>
  );
}
export function MannequinPanel({ p, edit, guide, profiles, allMeasurements }) {
  function changeProfile(k) {
    edit((old) => {
      const profiles = { ...old.profileMeasures, [old.profile]: old.measures };
      const lengths = {
        ...old.profileLengths,
        [old.profile]: old.settings.length,
      };
      if (k === old.profile) return old;
      const measures = fillMeasures(
        garmentOf(old),
        k,
        profiles[k],
        old.patternId,
      );
      const length =
        lengths[k] ?? defaultLength(garmentOf(old), k, measures, old.patternId);
      return {
        ...old,
        profile: k,
        measures,
        profileMeasures: profiles,
        profileLengths: lengths,
        settings: switchFit(old, k, length, measures),
      };
    });
  }
  const set = (key, value) =>
    edit((old) => withMeasurements(old, { ...old.measures, [key]: value }), "mesure-" + key);
  return (
    <aside className="panel mannequin-panel">
      <div className="panel-heading">
        <UserRound />
        <h2>Mannequin</h2>
        <button className="profiles-link" onClick={profiles}>
          Mes profils
        </button>
      </div>
      <div className="panel-body">
        <div className="field-cap">
          Morphologie{" "}
          <button className="drawer-profiles-link" onClick={profiles}>
            Mes profils
          </button>
        </div>
        <div className="profiles">
          {Object.keys(PROFILES).map((k) => (
            <button
              type="button"
              aria-pressed={p.profile === k}
              key={k}
              onClick={() => changeProfile(k)}
            >
              <DressIcon type={k} />
              <span>{k[0].toUpperCase() + k.slice(1)}</span>
            </button>
          ))}
        </div>
        <div className="section-heading">
          <h3>Mensurations</h3>
          <span className="unit-note">cm</span>
        </div>
        <div className="measure-stack">
          {measureKeys(garmentOf(p), p.patternId).map((k) => {
            const [label, min, max, unit] = MEASURES[k];
            return (
              <NumberField
                key={k}
                id={"mes-" + k}
                unit={unit}
                label={label}
                value={p.measures[k] ?? PROFILES[p.profile][k]}
                onChange={(v) => set(k, v)}
                min={min}
                max={max}
              />
            );
          })}
        </div>
        <button type="button" className="outline anatomy-trigger" onClick={allMeasurements}>
          <Ruler size={15} /> Toutes les mensurations
        </button>
        <button className="guide-link" onClick={guide}>
          <BookOpen size={15} /> Guide de mesure <ChevronRight size={14} />
        </button>
      </div>
    </aside>
  );
}
export const DETAILS = [
  ["waistband", "Ceinture"],
  ["pocket", "Poche plaquée"],
  ["pleats", "Plis"],
  ["buttons", "Boutons"],
  ["loops", "Passants de ceinture"],
  ["slit", "Fente dos"],
  ["fly", "Braguette"],
];
export function Toggle({ value, onChange, label }) {
  return (
    <button
      className="toggle-row"
      onClick={() => onChange(!value)}
      type="button"
      role="switch"
      aria-checked={!!value}
    >
      <span>{label}</span>
      <i className={"switch " + (value ? "on" : "")}>
        <b />
      </i>
    </button>
  );
}
export function Slider({ label, value, onChange, min, max, step = 1, id, unit = "cm" }) {
  return (
    <div className="slider-field">
      <div>
        <label htmlFor={id}>{label}</label>
        <span>
          {Number.isFinite(value) ? value.toLocaleString("fr-FR") : "—"} <small>{unit}</small>
        </span>
      </div>
      <input
        aria-label={label}
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--pct": ((value - min) * 100) / (max - min) + "%" }}
      />
    </div>
  );
}
export function GarmentPanel({ p, draft, edit, tab, setTab, onCut, onFastening, onPockets }) {
  const set = (k, v) =>
    edit((o) => ({ ...o, settings: { ...o.settings, [k]: v } }), "coupe-" + k);
  const garment = garmentOf(p),
    limits = controlLimits(p);
  const allowed = GARMENTS[garment].features;
  const options = DETAILS.filter(
    ([k]) =>
      allowed.includes(k) &&
      (tab === "finitions" || !["loops", "slit"].includes(k)),
  );
  return (
    <aside className="panel garment-panel">
      <div className="panel-heading">
        <SlidersHorizontal />
        <h2>{GARMENTS[garment].panel}</h2>
      </div>
      <div className="panel-body">
        <div className="segments">
          <button
            aria-pressed={tab === "coupe"}
            onClick={() => setTab("coupe")}
          >
            Coupe
          </button>
          <button
            aria-pressed={tab === "finitions"}
            onClick={() => setTab("finitions")}
          >
            Finitions
          </button>
        </div>
        {tailoredTop(garment) ? (
          <>
            <div className="section-heading"><h3>{tab === "coupe" ? "Coupe tailleur" : "Finitions tailleur"}</h3></div>
            {tab === "coupe" ? (
              <Slider id="reg-ease-tailleur" label="Aisance à la poitrine" unit="%"
                min={garment === "jacket" ? 2 : 1} max={garment === "jacket" ? 20 : 10}
                value={p.settings.chestEasePercent ?? (garment === "jacket" ? 8 : 2)} onChange={(v) => set("chestEasePercent", v)} />
            ) : (
              <NumberField label="Marge de couture" value={p.settings.allowance} min={0.5} max={3} onChange={(v) => set("allowance", v)} />
            )}
            <Slider id="reg-tailoring-buttons" label="Boutons devant" unit="" min={garment === "jacket" ? 1 : 4} max={garment === "jacket" ? 3 : 12}
              value={p.settings.tailoringButtons ?? (garment === "jacket" ? 2 : 6)} onChange={(v) => set("tailoringButtons", v)} />
            {garment === "jacket" && (
              <label className="tailoring-vents">Fentes au dos
                <select value={p.settings.backVents ?? 1} onChange={(e) => set("backVents", Number(e.target.value))}>
                  <option value={0}>Sans fente</option><option value={1}>Une fente centrale</option><option value={2}>Deux fentes latérales</option>
                </select>
              </label>
            )}
          </>
        ) : tab === "coupe" ? (
          <>
            <div className="section-heading">
              <h3>Dimensions</h3>
              <Ruler size={15} />
            </div>
            <Slider
              id="reg-length"
              label={garment === "dress" ? "Longueur depuis l’épaule" : "Longueur"}
              value={p.settings.length}
              min={limits.length[0]}
              max={limits.length[1]}
              onChange={(v) => set("length", v)}
            />
            <Slider
              id="reg-waist"
              label={
                upperBody(garment)
                  ? "Aisance à la poitrine"
                  : "Aisance à la taille"
              }
              value={p.settings.ease}
              min={limits.ease[0]}
              max={limits.ease[1]}
              step={0.5}
              onChange={(v) => set("ease", v)}
            />
            <Slider
              id="reg-hip"
              label="Aisance au bassin"
              value={p.settings.hipEase}
              min={limits.hipEase[0]}
              max={limits.hipEase[1]}
              step={0.5}
              onChange={(v) => set("hipEase", v)}
            />
            <Slider
              id="reg-flare"
              label={
                garment === "trousers"
                  ? "Évasement par jambe"
                  : garment === "dress" ? "Évasement au tour du bas"
                  : "Évasement du bas"
              }
              value={p.settings.flare}
              min={limits.flare[0]}
              max={limits.flare[1]}
              onChange={(v) => set("flare", v)}
            />
            {p.patternId === "gathered-dress" && (
              <>
                <Slider
                  id="reg-gathers" label="Ampleur des fronces"
                  value={p.settings.gatherRatio ?? 1.65} unit="×"
                  min={1.2} max={2.5} step={0.05}
                  onChange={(v) => set("gatherRatio", v)}
                />
                <p className="cutting-note">À 1,5 ×, on fronce 15 cm de jupe sur 10 cm de corsage.</p>
              </>
            )}
            {p.patternId === "strappy-dress" && <>
              <Slider id="reg-strap-width" label="Largeur de bretelle finie"
                value={p.settings.strapWidth ?? draft?.style?.strapWidth ?? 2}
                min={0.8} max={5} step={0.1} onChange={(v) => set("strapWidth", v)} />
              <Slider id="reg-strap-length" label="Longueur entre attaches"
                value={p.settings.strapLength ?? draft?.style?.strapLength ?? Math.round((p.measures.hpsToWaistBack ?? 40) * 6.5) / 10}
                min={limits.strapLength[0]} max={limits.strapLength[1]} step={0.1} onChange={(v) => set("strapLength", v)} />
            </>}
          </>
        ) : (
          <>
            <div className="section-heading">
              <h3>Valeurs de couture</h3>
            </div>
            <NumberField
              label="Marge"
              value={p.settings.allowance}
              onChange={(v) => set("allowance", v)}
              min={garment === "dress" ? 0.3 : 0.5}
              max={garment === "dress" ? 4 : 3}
            />
            <NumberField
              label="Ourlet"
              value={p.settings.hem}
              onChange={(v) => set("hem", v)}
              min={garment === "dress" ? 0.5 : 1}
              max={10}
            />
          </>
        )}
        {garment === "dress" && tab === "finitions" && (
          <p className="cutting-note">
            {p.patternId === "strappy-dress" ? "Bretelles prises entre le dessus et la doublure du buste."
              : p.patternId === "strapless-dress" ? "Corsage doublé, baleines souples et ruban de taille."
              : "Encolure et emmanchures au biais."} Fermeture invisible au milieu du dos{draft?.style?.zipLength ? " · " + fmt(draft.style.zipLength) + " cm" : ""}.
          </p>
        )}
        {!tailoredTop(garment) && <>
        <div className="section-heading ruled">
          <h3>Détails de confection</h3>
          <Scissors size={15} />
        </div>
        <div className="toggles">
          {options.map(([k, l]) => (
            <Toggle
              key={k}
              label={k === "pocket" && styledTrouser(p.patternId) ? "Poches du modèle" : k === "pocket" && garment === "dress" ? "Poches plaquées devant" : l}
              value={p.settings[k]}
              onChange={(v) => set(k, v)}
            />
          ))}
        </div>
        </>}
        <PocketEditor p={p} draft={draft} edit={edit} open={onPockets} />
        {!tailoredTop(garment) && garment !== "dress" && <>
        <div className="section-heading ruled">
          <h3>Fermetures</h3>
        </div>
        {[
          [true, "Boutons"],
          [false, "Braguette / zip"],
        ].map(([button, label]) => (
          <button
            type="button"
            key={label}
            className="fast-row"
            onClick={() => onFastening(button ? "buttons" : "zip")}
          >
            <span>
              <b>{label}</b>
              <small>{fasteningSummary(p, button)}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        </>}
        {tab === "coupe" ? (
          <button className="text-btn more" onClick={() => setTab("finitions")}>
            Toutes les finitions <ChevronRight size={14} />
          </button>
        ) : (
          garment === "skirt" && (
            <button className="outline small full" onClick={onCut}>
              <Scissors size={14} />
              {p.settings.cut ? "Modifier la découpe" : "Tracer une découpe"}
            </button>
          )
        )}
      </div>
    </aside>
  );
}
