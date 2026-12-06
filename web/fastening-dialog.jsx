import React, { useState } from "react";
import { Check, MousePointer2 } from "lucide-react";
import { Dialog } from "./dialogs";
import { classicZip, zipFinish } from "./fastening-summary";
import { GarmentArt } from "./garment-art";
import { api } from "./project";
import { defaultButtons, defaultZip, garmentOf, POSITIONS } from "./catalog";

function Choice({ label, value, options, change }) {
  return (
    <fieldset className="choice-set">
      <legend>{label}</legend>
      <div>
        {Object.entries(options).map(([k, text]) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === value}
            onClick={() => change(k)}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
function Measurement({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  unit = "cm",
}) {
  return (
    <label className="fast-measure">
      {label}
      <span>
        <input
          aria-label={label}
          type="number"
          required
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) =>
            onChange(e.target.value === "" ? "" : Number(e.target.value))
          }
        />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  );
}
const directions = {
  vertical: "Verticale",
  horizontal: "Horizontale",
  diagonal: "Diagonale",
};
function Sketch({ garment, length, config, button }) {
  const side = ["left", "right"].includes(config.position);
  const direction = config.orientation;
  const scale = 68 / Math.max(length, 1);
  const x0 = side ? (config.position === "left" ? 68 : 32) : 50;
  const top = garment === "shirt" ? 21 : 18;
  const sign =
    config.position === "back" || config.position === "right" ? 1 : -1;
  const markers = button
    ? Array.from(
        { length: Math.min(30, Math.max(0, Math.floor(config.count || 0))) },
        (_, i) => {
          const step =
            i * config.spacing * (direction === "diagonal" ? Math.SQRT1_2 : 1);
          return [
            x0 +
              sign *
                (Number(config.offset) +
                  (direction === "vertical"
                    ? 0
                    : step * (config.reverse ? -1 : 1))) *
                scale,
            top +
              (Number(config.start) + (direction === "horizontal" ? 0 : step)) *
                scale,
          ];
        },
      )
    : [];
  return (
    <figure className="fast-sketch graph">
      <GarmentArt garment={garment}>
        {button &&
          markers.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={Math.max(1.35, (config.diameter * scale) / 2)}
              fill="var(--accent)"
              stroke="var(--paper)"
              strokeWidth=".45"
            />
          ))}
        {!button && (
          <g stroke="var(--accent)" strokeWidth="2">
            <path
              d={`M${x0} ${top}v${config.length * scale}`}
              strokeDasharray={config.visible ? undefined : "2 1.5"}
            />
            <circle cx={x0} cy={top} r="1.6" fill="var(--paper)" />
          </g>
        )}
      </GarmentArt>
      <figcaption>{POSITIONS[config.position]} · schéma de pose</figcaption>
    </figure>
  );
}
export function FasteningDialog({ p, kind, edit, close, initial, onPick }) {
  const button = kind === "buttons",
    garment = garmentOf(p);
  const key = button ? "buttonConfig" : "zipConfig",
    flag = button ? "buttons" : "fly";
  const classic = classicZip(p);
  const [cfg, setCfg] = useState(() => ({
    ...(button ? defaultButtons(garment, p.profile) : defaultZip(p.profile)),
    ...(!button && classic),
    ...p.settings[key],
    ...initial,
  }));
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  function set(k, v) {
    setCfg((old) => ({ ...old, [k]: v }));
    setErr("");
  }
  async function apply(enabled) {
    setBusy(true);
    setErr("");
    const patch = enabled ? { [flag]: true, [key]: cfg } : { [flag]: false };
    if (classic && button && enabled)
      Object.assign(patch, { fly: true, zipConfig: classic });
    if (classic && !button && !enabled) patch.zipConfig = classic;
    try {
      await api("pattern", "POST", {
        ...p,
        settings: { ...p.settings, ...patch },
      });
      edit((old) => ({ ...old, settings: { ...old.settings, ...patch } }));
      close();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const atSide = cfg.position === "left" || cfg.position === "right";
  return (
    <Dialog
      title={button ? "Régler les boutons" : "Régler la fermeture"}
      close={close}
      wide
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) apply(true);
        }}
      >
        <div className="fast-grid">
          <div className="fast-placement">
            <Sketch
              garment={garment}
              length={p.settings.length}
              config={cfg}
              button={button}
            />
            {button && (
              <button
                type="button"
                className="outline small full pick-button"
                onClick={() => onPick(cfg)}
              >
                <MousePointer2 size={15} />
                Placer sur le mannequin
              </button>
            )}
          </div>
          <div className="fast-controls">
            <Choice
              label="Emplacement sur le vêtement"
              value={cfg.position}
              options={POSITIONS}
              change={(v) => set("position", v)}
            />
            {button ? (
              <>
                <Choice
                  label="Fonction des boutons"
                  value={cfg.mode}
                  options={{
                    decorative: "Décoratifs",
                    opening: "Avec ouverture",
                  }}
                  change={(v) => set("mode", v)}
                />
                <Choice
                  label="Direction de la rangée"
                  value={cfg.orientation}
                  options={directions}
                  change={(v) => set("orientation", v)}
                />
                {cfg.orientation !== "vertical" && (
                  <Choice
                    label="Sens de la rangée"
                    value={cfg.reverse ? "minus" : "plus"}
                    options={
                      atSide
                        ? { plus: "Vers le devant", minus: "Vers le dos" }
                        : { plus: "Vers la droite", minus: "Vers la gauche" }
                    }
                    change={(v) => set("reverse", v === "minus")}
                  />
                )}
                <div className="fast-numbers">
                  <Measurement
                    label="Nombre de boutons"
                    value={cfg.count}
                    min={1}
                    max={30}
                    step={1}
                    unit=""
                    onChange={(v) => set("count", v)}
                  />
                  <Measurement
                    label="Espacement centre à centre"
                    value={cfg.spacing}
                    min={0.5}
                    max={30}
                    onChange={(v) => set("spacing", v)}
                  />
                  <Measurement
                    label="Distance depuis le haut"
                    value={cfg.start}
                    min={0}
                    max={130}
                    onChange={(v) => set("start", v)}
                  />
                  <Measurement
                    label="Décalage latéral"
                    value={cfg.offset}
                    min={-75}
                    max={75}
                    onChange={(v) => set("offset", v)}
                  />
                  <Measurement
                    label="Diamètre du bouton"
                    value={cfg.diameter}
                    min={0.5}
                    max={4}
                    onChange={(v) => set("diameter", v)}
                  />
                </div>
                <p className="fast-hint">
                  {atSide
                    ? "Depuis la couture de côté, un décalage positif déplace la rangée vers le devant."
                    : "Depuis le milieu du vêtement, un décalage positif déplace la rangée vers la droite de la personne."}
                </p>
                {cfg.mode === "opening" && (
                  <Choice
                    label="Sens des boutonnières"
                    value={cfg.holeDirection}
                    options={{ vertical: "Vertical", horizontal: "Horizontal" }}
                    change={(v) => set("holeDirection", v)}
                  />
                )}
              </>
            ) : (
              <>
                <Choice
                  label="Pose de la fermeture"
                  value={cfg.visible ? "visible" : "invisible"}
                  options={{ visible: zipFinish(p, { ...cfg, visible: true }), invisible: zipFinish(p, { ...cfg, visible: false }) }}
                  change={(v) => set("visible", v === "visible")}
                />
                <Measurement
                  label="Longueur de la fermeture"
                  value={cfg.length}
                  min={3}
                  max={100}
                  onChange={(v) => set("length", v)}
                />
              </>
            )}
          </div>
        </div>
        {err && (
          <p className="inline-error" role="alert">
            {err}
          </p>
        )}
        <div className="fast-actions">
          {(p.settings[flag] || (!button && classic)) && (
            <button
              type="button"
              className="text-btn"
              disabled={busy}
              onClick={() => apply(false)}
            >
              {button ? "Retirer les boutons" : "Retirer la fermeture"}
            </button>
          )}
          <button className="primary" disabled={busy}>
            <Check size={15} />
            {busy ? "Vérification…" : "Appliquer au vêtement"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
