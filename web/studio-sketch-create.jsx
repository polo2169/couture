import React, { useEffect, useRef, useState } from "react";
import { piecePath } from "./custom-drawing-geometry.js";
import { buildSketchShape, numericFields, pointFromSketchValues, sketchCreateTools } from "./studio-sketch-create-geometry.js";

const fresh = tool => ({tool, points:[], cursor:null, error:"", saving:false});
const numberText = new Intl.NumberFormat("fr-FR", {maximumFractionDigits:2});

export function useSketchCreate(tool, onCreate) {
  const definition = sketchCreateTools[tool];
  const [draft, setDraft] = useState(() => fresh(tool));
  const live = useRef(draft);
  const [sides, setSides] = useState("6");
  const [clockwise, setClockwise] = useState(true);
  const [text, setText] = useState("Repère");
  const options = {sides:Number(sides), clockwise, text};
  const state = draft.tool === tool ? draft : fresh(tool);

  function write(next) {
    live.current = next;
    setDraft(next);
  }
  useEffect(() => {
    if (live.current.tool !== tool) write(fresh(tool));
  }, [tool]);

  function update(patch) {
    const current = live.current.tool === tool ? live.current : fresh(tool);
    write({...current, ...patch});
  }
  function move(point) {
    if (definition && !live.current.saving) update({cursor:point});
  }
  function cancel() {
    if (!live.current.saving) write(fresh(tool));
  }
  function undoPoint() {
    if (!live.current.saving) update({points:live.current.points.slice(0, -1), cursor:null, error:""});
  }
  function addPoint(point) {
    const current = live.current.tool === tool ? live.current : fresh(tool);
    if (!definition || current.saving) return;
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) {
      update({error:"Le point doit avoir deux coordonnées en centimètres."});
      return;
    }
    const points = [...current.points, point];
    const previous = current.points.at(-1);
    if (previous && (definition.continuous || points.length === 2) && Math.hypot(point[0]-previous[0], point[1]-previous[1]) < .05) {
      update({error:"Écarte les deux points d’au moins 0,05 cm."});
      return;
    }
    if (definition.continuous && points.length > 128) {
      update({error:"La spline contient déjà 128 points. Termine le tracé."});
      return;
    }
    if (definition.continuous || points.length < definition.steps.length) {
      update({points, cursor:null, error:""});
      return;
    }
    return commit(current, points, point);
  }
  function finish() {
    const current = live.current;
    if (definition?.continuous && current.tool === tool && !current.saving && current.points.length >= 2)
      return commit(current, current.points, null);
  }
  async function commit(current, points, cursor) {
    let shape;
    try {
      shape = buildSketchShape(tool, points, options);
    } catch (reason) {
      update({cursor, error:reason.message});
      return;
    }
    const saving = {...current, saving:true, cursor, error:""};
    write(saving);
    try {
      const result = await onCreate(shape);
      if (live.current === saving)
        write(result ? fresh(tool) : {...saving, saving:false});
      return Boolean(result);
    } catch (reason) {
      if (live.current === saving) write({...saving, saving:false, error:reason.message});
    }
  }

  return {...state, active:Boolean(definition), started:state.points.length > 0, definition, sides, setSides, clockwise, setClockwise, text, setText,
    canFinish:Boolean(definition?.continuous && state.points.length >= 2 && !state.saving), finish,
    hint:definition?.steps[Math.min(state.points.length,definition.steps.length-1)] ?? "", addPoint, move, cancel, undoPoint,
    submitValues(values) {
      try {addPoint(pointFromSketchValues(tool, state.points, values, options));}
      catch (reason) {update({error:reason.message});}
    }};
}

function ExactPoint({creation, fields}) {
  const [values,setValues] = useState(() => fields.map(f => String(f.initial ?? "")));
  const last = !creation.definition.continuous && creation.points.length + 1 === creation.definition.steps.length;
  return <form onSubmit={event => {
    event.preventDefault();
    creation.submitValues(values.map(v => v.trim() === "" ? NaN : Number(v.replace(",", "."))));
  }}>
    {fields.map(({label, unit, min, max}, i) => <label key={label}>{label}
      <input type="number" step="any" min={min} max={max} required aria-label={label+" ("+unit+")"}
        value={values[i]} onChange={event => setValues(values.map((v,k) => k===i ? event.target.value : v))}/>
      {unit}</label>)}
    <button type="submit" disabled={creation.saving}>{last ? "Créer" : "Placer le point"}</button>
  </form>;
}

export function SketchCreateOptions({creation}) {
  if (!creation.active) return null;
  const {tool, points} = creation;
  return <div className="studio-xy studio-trace-options">
    {tool === "sketch-text" && <label>Texte<input type="text" maxLength={120} style={{width:"16ch"}}
      aria-label="Texte du repère" value={creation.text} onChange={e => creation.setText(e.target.value)}/></label>}
    {tool.startsWith("polygon-") && <label>Côtés<input type="number" min="3" max="64" step="1"
      aria-label="Nombre de côtés du polygone" value={creation.sides}
      onChange={e => creation.setSides(e.target.value)}/></label>}
    {tool === "arc-center" && <label>Sens<select aria-label="Sens de l’arc" value={creation.clockwise ? "cw" : "ccw"}
      onChange={e => creation.setClockwise(e.target.value === "cw")}>
      <option value="cw">Horaire</option><option value="ccw">Antihoraire</option>
    </select></label>}
    <details className="studio-plan-coords"><summary>Saisie précise</summary>
      <ExactPoint key={tool+points.length} creation={creation} fields={numericFields(tool, points.length)}/>
    </details>
    {creation.definition.continuous && <button type="button" disabled={!creation.canFinish} title="Entrée"
      onClick={creation.finish}>Terminer la spline</button>}
    {creation.started && <button type="button" disabled={creation.saving} onClick={creation.undoPoint}>Retirer le dernier point</button>}
    {creation.started && <button type="button" disabled={creation.saving} onClick={creation.cancel}>Annuler ce tracé</button>}
    {creation.error && <span className="studio-tool-error" role="alert">{creation.error}</span>}
  </div>;
}

function previewLabel({tool, points, cursor, clockwise}) {
  const [a,b] = points;
  if (!a || !cursor) return "";
  const dx = cursor[0]-a[0], dy = cursor[1]-a[1];
  const formatted = (n,unit=" cm") => numberText.format(n)+unit;
  if (tool === "rect-center" || tool === "rect-corners") {
    const k = tool === "rect-center" ? 2 : 1;
    return numberText.format(Math.abs(k*dx))+" × "+formatted(Math.abs(k*dy));
  }
  if (b) {
    const ux=b[0]-a[0], uy=b[1]-a[1], h=(ux*dy-uy*dx)/Math.hypot(ux,uy);
    if (tool === "slot-centers") return "Largeur "+formatted(2*Math.abs(h));
    if (tool === "ellipse-axes") return "Demi-axe "+formatted(Math.abs(h));
    if (tool === "rect-three") return "Hauteur "+formatted(Math.abs(h));
    if (tool === "arc-center") {
      const turn=(Math.atan2(dy,dx)-Math.atan2(uy,ux))*(clockwise ? 1 : -1)*180/Math.PI;
      return formatted((turn+360)%360, "°");
    }
    return "";
  }
  const prefix = tool === "circle-diameter" ? "Ø " : ["circle-radius","arc-center","polygon-inscribed"].includes(tool) ? "R " : "";
  return prefix+formatted(Math.hypot(dx,dy));
}

export function SketchCreateOverlay({creation, unit=1}) {
  if (!creation.active) return null;
  const {points, cursor, tool, definition, clockwise, sides, text} = creation;
  const last = points.at(-1);
  const distinct = !last || !cursor || Math.hypot(last[0]-cursor[0], last[1]-cursor[1]) >= .05;
  const guides = cursor && (!definition.continuous || distinct) ? [...points, cursor] : points;
  const support = tool === "conic-three" && guides.length === 3 ? [guides[0],guides[2],guides[1]] : guides;
  let shape;
  if (definition.continuous ? guides.length >= 2 : guides.length === definition.steps.length) {
    try {shape = buildSketchShape(tool, guides, {sides:Number(sides), clockwise, text});}
    catch { /* Keep the last clicked anchors visible while the cursor is outside a valid shape. */ }
  }
  return <g className="studio-measure-overlay" aria-label="Aperçu de la forme">
    {support.slice(1).map((p,i) => <line key={i} x1={support[i][0]} y1={support[i][1]} x2={p[0]} y2={p[1]}
      strokeDasharray="4 4" opacity=".65"/>)}
    {shape && <path transform={'translate('+shape.sheetOrigin.join(" ")+')'} d={piecePath(shape)}
      style={{strokeWidth:2,strokeDasharray:shape.sketchRole === "axis" ? "8 3 2 3" : undefined,
        fill:shape.closed ? "rgba(54, 105, 80, .07)" : "none"}}/>}
    {points.map((p,i) => <circle key={i} cx={p[0]} cy={p[1]} r={3.5*unit}/>)}
    {cursor && <><circle cx={cursor[0]} cy={cursor[1]} r={2.5*unit}/>
      <text x={cursor[0]} y={cursor[1]-9*unit} fontSize={12*unit}>{tool === "sketch-text" ? text : previewLabel(creation)}</text></>}
  </g>;
}
