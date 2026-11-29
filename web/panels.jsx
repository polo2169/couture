import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Layers,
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
} from "./catalog";
import { fasteningSummary } from "./fastening-summary";
import { modelById, styledTrouser } from "./models";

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
          onChange={(e) => setText(e.target.value)}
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
export function MannequinPanel({ p, edit, guide, profiles }) {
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
        settings: switchFit(old, k, length),
      };
    });
  }
  const set = (k, v) =>
    edit((o) => {
      const measures = { ...o.measures, [k]: v };
      const followsInseam =
        garmentOf(o) === "trousers" &&
        ["rise", "inseam"].includes(k) &&
        o.settings.length === defaultLength("trousers", o.profile, o.measures);
      return {
        ...o,
        measures,
        settings: followsInseam
          ? {
              ...o.settings,
              length: defaultLength("trousers", o.profile, measures),
            }
          : o.settings,
      };
    }, "mesure-" + k);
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
        <button className="guide-link" onClick={guide}>
          <BookOpen size={15} /> Guide de mesure <ChevronRight size={14} />
        </button>
      </div>
      <div className="panel-divider" />
      <div className="panel-body material">
        <div className="section-heading no-top">
          <h3>Tissu</h3>
          <Layers size={15} />
        </div>
        <div className="material-info">
          <div
            className="cloth-sample"
            style={{ "--cloth": p.settings.color }}
          />
          <div>
            <strong>{({
              "five-pocket-jeans": "Denim", chinos: "Sergé de coton", "dress-trousers": "Drap de laine",
              "suit-jacket": "Drap de laine", "tailored-waistcoat": "Tissu de costume",
            })[p.patternId] || "Toile de coton"}</strong>
            <small>Peu extensible</small>
          </div>
        </div>
        <div className="swatches" aria-label="Couleur du tissu">
          {[
            ...(modelById(p.patternId)?.reference?.free ? [[modelById(p.patternId).color, "Teinte du modèle"]] : []),
            ["#A65F48", "Terracotta"],
            ["#84856A", "Sauge"],
            ["#BFAE8C", "Lin naturel"],
            ["#536676", "Bleu ardoise"],
            ["#3B3837", "Charbon"],
          ].map(([c, l]) => (
            <button
              key={c}
              aria-label={l}
              title={l}
              aria-pressed={p.settings.color?.toLowerCase() === c.toLowerCase()}
              style={{ "--swatch": c }}
              onClick={() =>
                edit((o) => ({ ...o, settings: { ...o.settings, color: c } }))
              }
            >
              {p.settings.color?.toLowerCase() === c.toLowerCase() && (
                <Check size={12} strokeWidth={3} />
              )}
            </button>
          ))}
        </div>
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
          {fmt(value)} <small>{unit}</small>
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
export function GarmentPanel({ p, edit, tab, setTab, onCut, onFastening }) {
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
              label="Longueur"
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
                  : "Évasement du bas"
              }
              value={p.settings.flare}
              min={limits.flare[0]}
              max={limits.flare[1]}
              onChange={(v) => set("flare", v)}
            />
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
              min={0.5}
              max={3}
            />
            <NumberField
              label="Ourlet"
              value={p.settings.hem}
              onChange={(v) => set("hem", v)}
              min={1}
              max={10}
            />
          </>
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
              label={k === "pocket" && styledTrouser(p.patternId) ? "Poches du modèle" : l}
              value={p.settings[k]}
              onChange={(v) => set(k, v)}
            />
          ))}
        </div>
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
