import { PlacedPleats } from "./pleat-guides";
import React, { useEffect, useRef, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { api, fmt } from "./project";
import { NumberField, Toggle } from "./panels";
import { materialNames } from "./fabric-zones";
import { useCutSwatches } from "./pattern-cloth";
import "./placement.css";

const rounded = (value) => Math.round(value * 100) / 100;
const number = (value) =>
  String(value).trim() ? Number(String(value).replace(",", ".")) : NaN;
const points = (coordinates) =>
  coordinates.map((pair) => pair.join(",")).join(" ");

function WorkingPlan({ p, draft, layout, edit, material, chooseMaterial }) {
  const [selected, select] = useState(layout.placements[0].id);
  const item =
    layout.placements.find((piece) => piece.id === selected) ||
    layout.placements[0];
  const [entry, setEntry] = useState({ x: item.x, y: item.y });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const drawing = useRef(null),
    drag = useRef(null),
    live = useRef(p);
  live.current = p;
  useEffect(() => {
    setEntry({ x: item.x, y: item.y });
    setMessage("");
  }, [item.id, item.x, item.y]);
  const latest = material === "fabric" ? p.settings.placement : p.settings.materialPlacements?.[material];
  const moves = latest?.base === layout.signature ? latest.moves : {};
  function reset() {
    setMessage("");
    setEntry({ x: item.x, y: item.y });
    edit((old) => {
      const settings = { ...old.settings };
      if (material === "fabric") delete settings.placement;
      else {
        settings.materialPlacements = { ...settings.materialPlacements };
        delete settings.materialPlacements[material];
      }
      return { ...old, settings };
    });
  }
  function set(field, value) {
    setMessage("");
    edit((old) => ({ ...old, settings: { ...old.settings, [field]: value } }));
  }
  async function move(piece, xText, yText) {
    const x = number(xText),
      y = number(yText);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      setMessage("Saisissez deux positions en centimètres.");
      return;
    }
    if (Math.abs(x - piece.x) < 0.00001 && Math.abs(y - piece.y) < 0.00001)
      return;
    const placement = {
      base: layout.signature,
      moves: { ...moves, [piece.id]: { x, y } },
    };
    const source = p;
    const settings = material === "fabric" ? { ...p.settings, placement }
      : { ...p.settings, materialPlacements: { ...p.settings.materialPlacements, [material]: placement } };
    const candidate = { ...p, settings };
    setBusy(true);
    try {
      const checked = await api("pattern", "POST", candidate);
      const updated = material === "fabric" ? checked.layout : checked.materialLayouts?.find((m) => m.material === material)?.layout;
      if (
        live.current !== source ||
        !updated?.manual ||
        updated.signature !== layout.signature
      ) {
        setMessage("Le patron a changé. Sélectionnez à nouveau la pièce.");
        return;
      }
      edit((old) => (old === source ? candidate : old));
      setMessage("");
    } catch (e) {
      setMessage(e.message);
      setEntry({ x: piece.x, y: piece.y });
    } finally {
      setBusy(false);
    }
  }
  function local(event) {
    const svg = drawing.current;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(svg.getScreenCTM().inverse());
  }
  function start(event, piece) {
    if (busy || event.button !== 0 || drag.current) return;
    select(piece.id);
    setMessage("");
    const pos = local(event);
    drag.current = { id: event.pointerId, piece, pos, x: piece.x, y: piece.y };
    drawing.current.setPointerCapture(event.pointerId);
  }
  function during(event) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    const pt = local(event);
    state.x = state.piece.onFold
      ? 0
      : rounded(
          Math.max(
            0,
            Math.min(
              layout.workingWidthCm - state.piece.width,
              state.piece.x + pt.x - state.pos.x,
            ),
          ),
        );
    state.y = rounded(Math.max(0, state.piece.y + pt.y - state.pos.y));
    setEntry({ x: state.x, y: state.y });
  }
  function end(event, cancelled) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    if (drawing.current.hasPointerCapture(event.pointerId))
      drawing.current.releasePointerCapture(event.pointerId);
    if (cancelled) {
      setEntry({ x: state.piece.x, y: state.piece.y });
      return;
    }
    move(state.piece, state.x, state.y);
  }
  const dx = Number.isFinite(number(entry.x)) ? number(entry.x) - item.x : 0;
  const dy = Number.isFinite(number(entry.y)) ? number(entry.y) - item.y : 0;
  const width = layout.workingWidthCm,
    length = Math.max(1, layout.lengthCm);
  const room = Math.min(25, length * 0.3);
  const roleOf = placed => placed.cutMaterial || (materialNames[material] ? material : "fabric");
  const swatches = useCutSwatches(p, layout.placements.map(placed =>
    ({ pieceId: placed.pieceId, material: roleOf(placed) })));
  const pieceNumbers = new Map(draft.pieces.map((p, index) => [p.id, index + 1]));
  const choices = layout.placements.map((piece) => {
    const siblings = layout.placements.filter(
      (other) => piece.pieceId === other.pieceId,
    );
    const suffix =
      siblings.length > 1
        ? " · " + (siblings.indexOf(piece) + 1) + "/" + siblings.length
        : "";
    return { id: piece.id, number: pieceNumbers.get(piece.pieceId), label: piece.name + (siblings.some(s => roleOf(s) !== roleOf(piece)) ? " · " + materialNames[roleOf(piece)] : "") + suffix };
  });
  return (
    <div className="drawing-view placement-editor">
      {draft.materialLayouts?.length > 0 && (
        <label className="material-choice">Matière à placer
          <select aria-label="Matière à placer" value={material} onChange={(e) => chooseMaterial(e.target.value)}>
            <option value="fabric">{draft.layout.fabricLabel || "Tissu principal"}</option>
            {draft.materialLayouts.map((m) => <option key={m.material} value={m.material}>{m.name}</option>)}
          </select>
        </label>
      )}
      {layout.placements.some(placed => roleOf(placed) === "canvas") && <p className="placement-weave">Pour les pièces en toile tailleur, placer le droit-fil à 45° de la lisière et couper sans marge.</p>}
      <div className="placement-fabric">
        <NumberField
          label={draft.materialLayouts?.length ? "Laize commune" : "Laize utile"}
          value={p.settings.fabricWidth}
          min={50}
          max={300}
          onChange={(v) => set("fabricWidth", v)}
        />
        <Toggle
          label="Tissu au pli"
          value={!!p.settings.fabricFold}
          onChange={(v) => set("fabricFold", v)}
        />
        {material === "fabric" && <NumberField
          label="Réserve d’achat"
          value={p.settings.reserve ?? 0}
          min={0}
          max={100}
          onChange={(v) => set("reserve", v)}
        />}
      </div>
      <svg
        ref={drawing}
        className="placement-plan"
        viewBox={[-3, -3, width + 6, length + room + 4].join(" ")}
        aria-label="Plan de coupe. Déplacer une pièce au doigt ou à la souris."
        onPointerMove={during}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
      >
        {swatches.definitions}
        <rect
          x={0}
          y={0}
          width={width}
          height={length}
          fill="#e9dbca"
          stroke="#8a7567"
          strokeWidth=".28"
        />
        <line
          x1={0}
          x2={width}
          y1={length + room}
          y2={length + room}
          stroke="#ad998b"
          strokeDasharray="1 1"
          strokeWidth=".27"
        />
        {layout.placements.map((piece) => {
          const active = piece.id === item.id;
          return (
            <g
              key={piece.id}
              onPointerDown={(e) => start(e, piece)}
              transform={
                active ? "translate(" + dx + " " + dy + ")" : undefined
              }
              style={{ cursor: busy ? "wait" : "grab" }}
            >
              <polygon
                points={points(piece.points)}
                fill={swatches.fill(piece.pieceId, roleOf(piece))}
                stroke={active ? "#8b4937" : "#8a6e5d"}
                strokeWidth={active ? 0.55 : 0.28}
              />
              <PlacedPleats
                template={draft.pieces.find((t) => t.id === piece.pieceId)}
                placement={piece}
                folded={layout.fabricFold}
              />
              <text
                x={piece.x + piece.width * 0.5}
                y={piece.y + piece.height * 0.51}
                fill="#58473d"
                fontSize={Math.min(3, piece.width / 3)}
                textAnchor="middle"
                style={{ pointerEvents: "none" }}
              >
                {pieceNumbers.get(piece.pieceId)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="placement-controls">
        <label className="placement-select">
          Pièce à déplacer
          <select
            value={item.id}
            disabled={busy}
            onChange={(e) => select(e.target.value)}
          >
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.number}. {choice.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Largeur (cm)
          <input
            aria-label="Position en largeur"
            inputMode="decimal"
            disabled={item.onFold || busy}
            value={entry.x}
            onChange={(e) => setEntry((v) => ({ ...v, x: e.target.value }))}
          />
        </label>
        <label>
          Longueur (cm)
          <input
            aria-label="Position en longueur"
            inputMode="decimal"
            disabled={busy}
            value={entry.y}
            onChange={(e) => setEntry((v) => ({ ...v, y: e.target.value }))}
          />
        </label>
        <button
          type="button"
          className="outline small"
          aria-label="Appliquer la position"
          title="Appliquer la position"
          disabled={busy}
          onClick={() => move(item, entry.x, entry.y)}
        >
          <Check size={15} />
        </button>
        <button
          type="button"
          className="outline small"
          aria-label="Rétablir le placement automatique"
          title="Placement automatique"
          disabled={busy || !latest}
          onClick={reset}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      {message && (
        <span className="placement-message" role="alert">
          {message}
        </span>
      )}
      {layout.placementStale && !message && (
        <span className="placement-message" role="status">
          Le patron a changé. Le placement automatique a été recalculé.
        </span>
      )}
      <div className="drawing-key placement-summary">
        <span>
          Laize de travail <b>{fmt(width)} cm</b>
        </span>
        <span>
          Métrage net <b>{fmt(length)} cm</b>
        </span>
        <span>
          À prévoir <b>{fmt(layout.purchaseCm)} cm</b>
        </span>
      </div>
    </div>
  );
}

export function PlacementEditor({ p, draft, edit }) {
  const [material, setMaterial] = useState("fabric");
  if (!draft?.layout?.placements?.length) return null;
  const other = draft.materialLayouts?.find((item) => item.material === material);
  return (
    <WorkingPlan
      key={(other?.material || "fabric") + (other?.layout ?? draft.layout).signature}
      p={p}
      draft={draft}
      layout={other?.layout ?? draft.layout}
      material={other?.material ?? "fabric"}
      chooseMaterial={setMaterial}
      edit={edit}
    />
  );
}
