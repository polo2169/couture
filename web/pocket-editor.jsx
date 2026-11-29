import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronRight, RotateCcw } from "lucide-react";
import { Dialog } from "./dialogs";
import { NumberField } from "./panels";
import { api, fmt } from "./project";
import "./pocket-editor.css";

const forms = {
  original: "Coupe du modèle",
  welt: "Passepoil du modèle",
  square: "Coins carrés",
  round: "Fond arrondi",
  point: "Triangulaire",
};
const fields = [
  ["width", "Largeur finie"],
  ["height", "Hauteur finie"],
  ["x", "Centre depuis le milieu"],
  ["y", "Profondeur de l’entrée"],
];
const toPoints = (points) => points.map((p) => p.join(",")).join(" ");
const tenth = (n) => Math.round(n * 10) / 10;
const bounded = (n, [lo, hi]) => Math.max(lo, Math.min(hi, n));

function withPocket(project, config) {
  const settings = { ...project.settings };
  if (config) settings.patchPocket = config;
  else delete settings.patchPocket;
  return { ...project, settings };
}

function PocketBoard({ current, proposed, panel, openings, origin, move }) {
  const graph = useRef(null),
    drag = useRef(null);
  const gridId = useId();
  // Keep the coordinate system fixed while the maker drags a pocket.
  const [width] = useState(() =>
    Math.max(
      12,
      current.bounds.x[1] + current.width / 2 + 2,
      ...(current.sideOutline || []).map(([x]) => x + 1),
      proposed.x + proposed.width / 2 + 1,
    ),
  );
  const [height] = useState(() =>
    Math.max(
      14,
      current.bounds.y[1] + current.height + 2,
      proposed.y + proposed.height + 1,
    ),
  );
  const welt = proposed.shape === "welt";
  const outline =
    (welt
      ? openings || [
          [current.x - current.width / 2, current.y],
          [current.x + current.width / 2, current.y],
        ]
      : current.outline
    )?.map(([x, y]) => [
      proposed.x + ((x - current.x) * proposed.width) / current.width,
      proposed.y + ((y - current.y) * proposed.height) / current.height,
    ]) || [];
  const transformed = (e) => {
    const svg = graph.current;
    const p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  };
  function begin(e) {
    if (welt || drag.current || e.button !== 0) return;
    const pos = transformed(e);
    drag.current = {
      id: e.pointerId,
      x: proposed.x - pos.x,
      y: proposed.y - pos.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function update(e) {
    if (drag.current?.id !== e.pointerId) return;
    const pos = transformed(e);
    move({
      x: bounded(tenth(pos.x + drag.current.x), current.bounds.x),
      y: bounded(tenth(pos.y + drag.current.y), current.bounds.y),
    });
  }
  function end(e) {
    if (drag.current?.id === e.pointerId) drag.current = null;
  }
  return (
    <figure className="pocket-board">
      <svg
        viewBox={[-2, -2, width + 4, height + 4].join(" ")}
        ref={graph}
        role="img"
        aria-label={
          "Placement sur le demi-" +
          (current.target === "back" ? "dos" : "devant")
        }
        onPointerMove={update}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <defs>
          <pattern
            id={gridId}
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
          >
            <path d="M0 5V0H5" fill="none" stroke="#d1c5b3" strokeWidth=".17" />
          </pattern>
        </defs>
        {current.sideOutline && (
          <polygon
            points={toPoints(current.sideOutline)}
            fill="#e1d3bd"
            stroke="#a38768"
            strokeWidth=".25"
          >
            <title>Petit côté</title>
          </polygon>
        )}
        {panel?.seam && (
          <polygon
            points={toPoints(panel.seam)}
            fill="#eadfcd"
            stroke="#a38768"
            strokeWidth=".25"
          />
        )}
        <rect width={width} height={height} fill={`url(#${gridId})`} />
        <path
          d={`M0 ${height}V0H${width}`}
          fill="none"
          stroke="#867361"
          strokeWidth=".28"
          strokeDasharray="1.2 .6"
        />
        {!welt && outline.length > 2 && (
          <polygon
            className="movable-patch"
            points={toPoints(outline)}
            fill="#b2694f"
            fillOpacity=".72"
            stroke="#784a36"
            strokeWidth=".36"
            onPointerDown={begin}
          />
        )}
        {outline.length > 1 && (
          <polyline
            points={toPoints(welt ? outline : outline.slice(0, 2))}
            fill="none"
            stroke="#5d4033"
            strokeWidth={welt ? 1 : 0.52}
            pointerEvents="none"
          />
        )}
        {!welt && (
          <path
            d={`M0 ${proposed.y}H${proposed.x}V0`}
            fill="none"
            stroke="#5d4033"
            strokeDasharray=".6 .7"
            strokeWidth=".17"
            pointerEvents="none"
          />
        )}
      </svg>
      <figcaption>{origin} · quadrillage de 5 cm</figcaption>
    </figure>
  );
}

export function PocketDialog({ p, draft, edit, close }) {
  const base = draft.patchPocket;
  const initial = p.settings.patchPocket || null;
  const [config, setConfig] = useState(initial),
    [result, setResult] = useState(base);
  const [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const defaultWelt = ["chinos", "dress-trousers"].includes(p.patternId);
  const shape = config?.shape ?? (defaultWelt ? "welt" : "original");
  const proposed = { ...result, ...config, shape };
  const panel =
    draft.panels?.find((piece) => piece.id === result.target) ??
    draft.pieces.find((piece) => piece.id === result.target);
  const origin =
    (result.target === "back" ? "Milieu dos" : "Milieu devant") +
    " · " +
    (["shirt", "jacket"].includes(p.garment) || (p.garment === "dress" && result.target === "front")
      ? "depuis la jonction cou–épaule"
      : "depuis la couture de taille");
  function change(changeSet) {
    setConfig((old) => ({ ...old, ...changeSet }));
    setError("");
  }
  useEffect(() => {
    if (config === initial) {
      setResult(base);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api("pattern", "POST", withPocket(p, config), {
        signal: controller.signal,
      })
        .then((r) => {
          if (!controller.signal.aborted && r.patchPocket) {
            setResult(r.patchPocket);
            setError("");
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [p, config, initial, base]);
  async function apply(e) {
    e.preventDefault();
    setPending(true);
    try {
      await api("pattern", "POST", withPocket(p, config));
      if (!active.current) return;
      edit((old) => withPocket(old, config), "poche");
      close();
    } catch (e) {
      if (active.current) {
        setError(e.message);
        setPending(false);
      }
    }
  }
  return (
    <Dialog title={base.title} close={close} wide>
      <form onSubmit={apply}>
        <fieldset className="choice-set pocket-forms">
          <legend>Forme de poche</legend>
          <div>
            {[
              defaultWelt ? "welt" : "original",
              "square",
              "round",
              "point",
            ].map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={shape === k}
                onClick={() => {
                  if (k === "welt") {
                    setError("");
                    setConfig(null);
                  } else change({ shape: k });
                }}
              >
                {forms[k]}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="pocket-layout">
          <PocketBoard
            current={result}
            proposed={proposed}
            panel={panel}
            origin={origin}
            move={change}
            openings={draft.style?.rearWelt}
          />
          <div className="pocket-fields">
            <p>
              {shape === "welt"
                ? "Choisis une forme plaquée pour remplacer les deux poches passepoilées du dos."
                : "Déplace la poche sur le quadrillage ou saisis ses cotes. Le réglage s’applique aux deux poches en miroir."}
            </p>
            {shape !== "welt" &&
              fields.map(([k, label]) => (
                <NumberField
                  key={k}
                  label={label}
                  value={tenth(proposed[k])}
                  min={result.bounds[k][0]}
                  max={result.bounds[k][1]}
                  onChange={(n) => {
                    if (n !== tenth(proposed[k])) change({ [k]: n });
                  }}
                />
              ))}
            <button
              className="text-btn pocket-reset"
              type="button"
              disabled={!config}
              onClick={() => {
                setConfig(null);
                setError("");
              }}
            >
              <RotateCcw size={14} /> Rétablir le modèle
            </button>
          </div>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="fast-actions">
          <button type="button" className="outline" onClick={close}>
            Annuler
          </button>
          <button disabled={pending} className="primary">
            <Check size={16} />
            {pending ? "Vérification…" : "Appliquer les poches"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function PocketEditor({ p, draft, edit, open }) {
  const data = draft?.patchPocket;
  if (!data)
    return p.settings.patchPocket && !draft ? (
      <button
        type="button"
        className="text-btn"
        onClick={() => edit((old) => withPocket(old, null))}
      >
        Rétablir les poches du modèle
      </button>
    ) : null;
  return (
    <button className="fast-row" onClick={open} type="button">
      <span>
        <b>Forme et position des poches</b>
        <small>
          {data.title} · {forms[data.shape]}
        </small>
      </span>
      <ChevronRight size={16} />
    </button>
  );
}
