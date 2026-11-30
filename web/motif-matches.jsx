import React from "react";
import { tileUrl } from "./fabrics";

export function BoltPattern({ id, motif, cloth }) {
  const tile = tileUrl(cloth);
  return (
    <defs>
      <pattern
        id={id}
        patternUnits="userSpaceOnUse"
        width={motif.repeatX}
        height={motif.repeatY}
        patternTransform={`rotate(${motif.angle})`}
      >
        <rect width={motif.repeatX} height={motif.repeatY} fill="#fcf7ed" />
        {tile && (
          <image
            href={tile}
            width={motif.repeatX}
            height={motif.repeatY}
            preserveAspectRatio="none"
          />
        )}
      </pattern>
    </defs>
  );
}

export function MotifPin({ point, label }) {
  const [x, y] = point;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <circle r=".95" stroke="#542f25" strokeWidth=".24" fill="#fffdf5" />
      <path d="M-1.6 0h3.2M0-1.6v3.2" stroke="#793b2d" strokeWidth=".24" />
      <text
        x="1.45"
        y="-1.05"
        fontSize="2.3"
        fontWeight="bold"
        stroke="#fffaf1"
        strokeWidth=".5"
        paintOrder="stroke"
        fill="#562b1f"
      >
        {label}
      </text>
    </g>
  );
}

export function MatchControls({
  motif,
  editing,
  toggle,
  settings,
  change,
  capture,
  begin,
  cancel,
  busy,
  save,
  addPocket,
  remove,
  choices,
  folded,
  zoomed,
  toggleZoom,
}) {
  const name = (id) => choices.find((p) => p.id === id)?.label || id;
  return (
    <div className="match-controls">
      <button
        className="match-toggle"
        type="button"
        aria-expanded={editing}
        onClick={toggle}
      >
        Raccords du motif{" "}
        {motif.pairs.length > 0 && (
          <span>
            ({motif.guides.length}/{motif.pairs.length})
          </span>
        )}
        <span aria-hidden="true">{editing ? "−" : "+"}</span>
      </button>
      {editing && (
        <div className="match-options">
          <div className="match-measures">
            {[
              ["repeatX", "Largeur du motif"],
              ["repeatY", "Hauteur du motif"],
            ].map(([key, label]) => (
              <label key={key}>
                {label} (cm)
                <input
                  type="number"
                  step=".1"
                  min=".5"
                  max="80"
                  inputMode="decimal"
                  value={settings[key]}
                  disabled={busy}
                  onChange={(e) => change(key, e.target.value)}
                />
              </label>
            ))}
            <label>
              Répétition à raccorder
              <select
                value={settings.axes}
                disabled={busy}
                onChange={(e) => change("axes", e.target.value)}
              >
                <option value="both">Dans les deux sens</option>
                <option value="x">En largeur du motif</option>
                <option value="y">En hauteur du motif</option>
              </select>
            </label>
            <button
              type="button"
              className="outline small"
              onClick={save}
              disabled={busy}
            >
              Appliquer le rapport
            </button>
          </div>
          {motif.kind === "photo" && (
            <p>
              Photographiez une répétition complète et indiquez ses dimensions
              sur le tissu.
            </p>
          )}
          {motif.angle !== 0 && (
            <p>
              Les axes du motif sont inclinés de {motif.angle}° sur le rouleau.
            </p>
          )}
          {folded && (
            <p>
              Au pli, vérifiez que les deux épaisseurs coïncident. Coupez à plat
              pour raccorder chaque exemplaire séparément.
            </p>
          )}
          {motif.pairs.map((pair, i) => (
            <div className="match-row" key={pair.target.id}>
              <span>
                <b>R{i + 1}</b> {name(pair.reference.id)} →{" "}
                {name(pair.target.id)}
              </span>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => remove(i)}
              >
                Retirer
              </button>
            </div>
          ))}
          <div className="match-actions">
            <button
              type="button"
              className="outline small"
              aria-pressed={zoomed}
              onClick={toggleZoom}
            >
              {zoomed ? "Vue d’ensemble" : "Agrandir le plan"}
            </button>
            {capture ? (
              <>
                <span role="status">
                  {capture.reference
                    ? "Touchez le point correspondant sur une autre pièce."
                    : "Touchez le point de référence sur la première pièce."}
                </span>
                <button
                  type="button"
                  className="outline small"
                  onClick={cancel}
                >
                  Annuler
                </button>
              </>
            ) : (
              <>
                {motif.pocketPairs.some(
                  (pair) =>
                    !motif.pairs.some((p) => p.target.id === pair.target.id),
                ) && (
                  <button
                    type="button"
                    className="outline small"
                    disabled={busy}
                    onClick={addPocket}
                  >
                    Raccorder la poche au devant
                  </button>
                )}
                <button
                  type="button"
                  className="outline small"
                  disabled={busy || choices.length < 2}
                  onClick={begin}
                >
                  Choisir deux points sur le plan
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {motif.warnings.map((w) => (
        <p role="status" key={w}>
          {w}
        </p>
      ))}
    </div>
  );
}
