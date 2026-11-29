import React, { useEffect, useRef, useState } from "react";
import { Check, ScanLine, Trash2, Undo2 } from "lucide-react";
import { api } from "./project";
import { NumberField } from "./panels";
import { PleatGuides } from "./pleat-guides";
import { pieceMaterials } from "./fabric-zones";
import { useCutSwatches } from "./pattern-cloth";
import "./shape-editor.css";

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const tenth = n => Math.round(n * 10) / 10;
const seamOf = piece => piece.editSeam || piece.seam;
const coords = points => points.map(p => p.join(",")).join(" ");
const sameAnchor = (a, b) => a && b && Math.abs(a.u - b.u) < .0001 && Math.abs(a.v - b.v) < .0001;

function anchor(piece, {u, v}) {
  const [x0, y0, x1, y1] = piece.editBounds;
  return [x0 + u * (x1 - x0), y0 + v * (y1 - y0)];
}
function normalized(piece, [x, y]) {
  const [x0, y0, x1, y1] = piece.editBounds;
  return {u: clamp((x - x0) / (x1 - x0), 0, 1), v: clamp((y - y0) / (y1 - y0), 0, 1)};
}
function distanceToSeam(piece, [x, y]) {
  const seam = seamOf(piece);
  const darts = (piece.editMarks || piece.marks).filter(mark => mark.type === "dart");
  const lines = [[...seam, seam[0]], ...darts.map(mark => mark.points)];
  let distance = Infinity;
  for (const line of lines) for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    // A horizontal adjustment at centre front must reach a seam or a dart
    // that can take up width: the straight fold stays on the grain.
    if (piece.fold && Math.abs(ax) < .0001 && Math.abs(bx) < .0001) continue;
    const vx = bx - ax, vy = by - ay;
    const t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    distance = Math.min(distance, Math.hypot(x - ax - t * vx, y - ay - t * vy));
  }
  return distance;
}
function move(piece, edits, [x, y]) {
  let dx = 0, dy = 0;
  for (const point of edits) {
    const [cx, cy] = anchor(piece, point);
    const weight = Math.max(0, 1 - ((cx - x) ** 2 + (cy - y) ** 2) / point.radius ** 2) ** 2;
    const foldFactor = piece.fold ? Math.min(1, Math.abs(x) / (.2 * point.radius)) : 1;
    dx += weight * foldFactor * point.dx;
    dy += weight * point.dy;
  }
  return [x + dx, y + dy];
}
function sampledLine(piece, edits, path, closed = false) {
  if (!edits.length || !path.length) return path;
  return path.flatMap(([x, y], i) => {
    if (!closed && i === path.length - 1) return [move(piece, edits, [x, y])];
    const [bx, by] = path[(i + 1) % path.length];
    const count = Math.max(1, Math.ceil(Math.hypot(bx - x, by - y) / .6));
    return Array.from({length: count}, (_, j) =>
      move(piece, edits, [x + (bx-x)*j/count, y + (by-y)*j/count]));
  });
}

function withShapePoint(project, point, remove = false) {
  const {pieceId, index, u, v, dx, dy, radius} = point;
  const shapeEdits = {...project.settings.shapeEdits};
  const points = [...(shapeEdits[pieceId] || [])];
  if (remove) points.splice(index, 1);
  else points[index >= 0 ? index : points.length] = {u, v, dx, dy, radius};
  if (points.length) shapeEdits[pieceId] = points;
  else delete shapeEdits[pieceId];
  const settings = {...project.settings};
  if (Object.keys(shapeEdits).length) settings.shapeEdits = shapeEdits;
  else delete settings.shapeEdits;
  return {...project, settings};
}

function previewMarks(piece, edits) {
  return (piece.editMarks || piece.marks).map(mark => {
    if (mark.type === "pleat" && mark.guides) {
      const points = mark.points.map(p => move(piece, edits, p));
      return {...mark, points, intakeCm:Math.abs(points[2][0] - points[0][0]),
        guides:mark.guides.map(g => ({...g, points:sampledLine(piece, edits, g.points)}))};
    }
    return {...mark, points:sampledLine(piece, edits, mark.points)};
  });
}

function previewGrain(piece, edits) {
  const [a, b] = piece.editGrain || piece.grain;
  const mid = [(a[0]+b[0])/2,(a[1]+b[1])/2];
  const [x,y] = move(piece, edits, mid);
  return [a,b].map(([px,py]) => [px+x-mid[0],py+y-mid[1]]);
}

function Markings({marks, grain, glyph}) {
  const [a,b] = grain;
  return <g className="shape-markings" pointerEvents="none">
    <g className="shape-grain" aria-label="Droit-fil">
      <title>Droit-fil</title>
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}/>
      {[a,b].map(([x,y],i) => {
        const rotation = Math.atan2(b[1]-a[1], b[0]-a[0]) * 180/Math.PI + (i ? 0 : 180);
        return <path key={i} d={`M${-glyph*1.5},${-glyph*.7} L0,0 ${-glyph*1.5},${glyph*.7}`}
          transform={`translate(${x} ${y}) rotate(${rotation})`}/>;
      })}
    </g>
    {marks.map((m,i) => <g key={i} data-mark={m.type} aria-label={m.label}>
      <title>{m.label}</title>
      {m.type === "pleat" && m.guides ? <PleatGuides mark={m} detailed /> :
        m.points.length === 1 ? <circle className="shape-mark-dot" cx={m.points[0][0]} cy={m.points[0][1]} r={glyph*.55}/> :
        <polyline className="shape-mark-line" points={coords(m.points)}/>}
    </g>)}
  </g>;
}

export function useShapeEditor(project, draft, edit, fabricTarget, setFabricTarget) {
  const [point, setPoint] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef(null), gesture = useRef(null), live = useRef(project), request = useRef(null);
  live.current = project;
  const pieces = (draft?.pieces || []).filter(piece => piece.editBounds);
  const target = fabricTarget?.split("/") || [];
  const piece = pieces.find(p => p.id === point?.pieceId) || pieces.find(p => p.id === target[1]) || pieces[0];
  const material = piece && pieceMaterials(piece).includes(target[0]) ? target[0] : piece && pieceMaterials(piece)[0];
  const editsFor = id => project.settings.shapeEdits?.[id] || [];
  const saved = point && editsFor(point.pieceId)[point.index];
  const dirty = !!point && (saved
    ? ["dx", "dy", "radius"].some(k => point[k] !== saved[k])
    : !!(point.dx || point.dy));
  function select(value) {
    active.current = value;
    setPoint(value);
  }
  useEffect(() => {
    const current = active.current;
    if (current) {
      const edits = project.settings.shapeEdits?.[current.pieceId] || [];
      const index = edits.findIndex(p => sameAnchor(current, p));
      select(index < 0 ? null : {...edits[index], pieceId:current.pieceId, index});
    }
    gesture.current = null;
    setMessage("");
    return () => { request.current?.abort(); request.current = null; };
  }, [project]);
  useEffect(() => {
    if (active.current && active.current.pieceId !== piece?.id) {
      select(null);
      gesture.current = null;
    }
  }, [piece?.id]);
  function canLeave() {
    if (busy) return false;
    if (dirty) setMessage("Applique ou annule la retouche en cours avant de choisir un autre point.");
    return !dirty;
  }
  function choosePiece(id) {
    if (!canLeave()) return;
    const next = pieces.find(p => p.id === id);
    if (!next) return;
    setFabricTarget((pieceMaterials(next).includes(material) ? material : pieceMaterials(next)[0]) + "/" + id);
    select(null);
    setMessage("");
  }
  function pick({pieceId, u, v, index}) {
    if (busy) return false;
    const next = pieces.find(p => p.id === pieceId);
    if (!next || !Number.isFinite(u) || !Number.isFinite(v)) return false;
    const previous = active.current;
    if (previous?.pieceId === pieceId && sameAnchor(previous, {u,v})) {
      gesture.current = previous;
      return true;
    }
    if (!canLeave()) { gesture.current = null; return false; }
    if (pieceId !== piece?.id) choosePiece(pieceId);
    const saved = editsFor(pieceId);
    const hit = index ?? saved.findIndex(p => sameAnchor(p, {u,v}));
    const located = {u:clamp(u,0,1), v:clamp(v,0,1)};
    const dist = distanceToSeam(next, anchor(next, located));
    const [x0,y0,x1,y1] = next.editBounds;
    const radius = tenth(clamp(Math.max(2 + 1.6 * dist, Math.min(x1-x0,y1-y0) * .24), 3, 100));
    const chosen = {pieceId, index:hit, ...(saved[hit] || {...located, dx:0, dy:0, radius})};
    select(chosen);
    gesture.current = chosen;
    setMessage("");
    return true;
  }
  function change(field, value) {
    if (!active.current || !Number.isFinite(value) || busy) return;
    if (active.current[field] === value) return;
    select({...active.current, [field]:value});
    setMessage("");
  }
  function drag({pieceId, u, v, dx, dy, phase}) {
    let base = gesture.current;
    if (!base && active.current?.pieceId === pieceId && sameAnchor(active.current,{u,v}))
      base = gesture.current = active.current;
    if (!base || base.pieceId !== pieceId || !sameAnchor(base,{u,v}) || busy) return;
    select(phase === "cancel" ? base : {...base, dx:tenth(clamp(base.dx + dx, -20,20)), dy:tenth(clamp(base.dy + dy, -20,20))});
    if (phase !== "preview") gesture.current = null;
    setMessage("");
  }
  function cancel() {
    if (busy) return;
    select(null);
    gesture.current = null;
    setMessage("");
  }
  async function apply(remove = false) {
    const current = active.current;
    if (!current || request.current || (!dirty && !remove)) return;
    const candidate = withShapePoint(project, current, remove);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      await api("pattern","POST",candidate,{signal:controller.signal});
      if (controller.signal.aborted || live.current !== project) return;
      edit(old => old === project ? candidate : old);
      if (remove) select(null);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (request.current === controller) request.current = null;
      if (live.current === project || controller.signal.aborted) setBusy(false);
    }
  }
  return {point, busy, dirty, message, piece, pieces, material, edits: piece ? editsFor(piece.id) : [],
    choosePiece, pick, drag, change, cancel, apply, canLeave};
}

export function ShapeBoard({editor, project}) {
  const {piece, material, edits, point, dirty} = editor;
  const [preview, setPreview] = useState(null);
  // The pointer follows the local paper calculation without latency. After a
  // pause, use the pattern engine for the exact cutting line and seam allowances.
  useEffect(() => {
    if (!dirty || !point || editor.busy) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await api("pattern", "POST", withShapePoint(project, point), {signal:controller.signal});
        if (!controller.signal.aborted)
          setPreview({project, point, piece:data.pieces.find(p => p.id === point.pieceId)});
      } catch { /* The apply action reports rejected geometry and preserves the gesture. */ }
    }, 260);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [project, point, dirty, editor.busy]);
  const svg = useRef(null), gesture = useRef(null);
  const swatch = useCutSwatches(project, piece ? [{pieceId:piece.id,material}] : []);
  if (!piece) return null;
  const current = point?.pieceId === piece.id ? point : null;
  const inheritedCount = piece.sourceId && piece.sourceId !== piece.id
    ? (project.settings.shapeEdits?.[piece.sourceId] || []).filter(p=>p.dx || p.dy).length : 0;
  const inherited = (piece.editHandles || []).slice(0, inheritedCount);
  const working = [...edits];
  if (current) working[current.index >= 0 ? current.index : working.length] = current;
  const [x0,y0,x1,y1] = piece.editBounds;
  const allEdits = [...inherited, ...working];
  const checked = dirty ? preview?.project === project && preview.point === point && preview.piece : piece;
  const outline = checked ? checked.seam : sampledLine(piece, allEdits, seamOf(piece), true);
  const marks = checked ? checked.marks : previewMarks(piece, allEdits);
  const grain = checked ? checked.grain : previewGrain(piece, allEdits);
  const netCut = piece.materialCuts?.find(c => c.material === material)?.net;
  const cut = netCut ? outline : (checked || piece).points;
  const actualX = piece.points.map(p=>p[0]), actualY = piece.points.map(p=>p[1]);
  const xmin = Math.min(x0,...actualX), xmax = Math.max(x1,...actualX);
  const ymin = Math.min(y0,...actualY), ymax = Math.max(y1,...actualY);
  const pad = Math.max(2,Math.min(12,Math.max(x1-x0,y1-y0)*.15));
  const box = [xmin-pad,ymin-pad,xmax-xmin+pad*2,ymax-ymin+pad*2];
  const glyph = Math.max(box[2],box[3]) / 95;
  function local(e) {
    const p = new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.current.getScreenCTM().inverse());
    return [p.x,p.y];
  }
  function start(e) {
    if (e.button !== 0 || gesture.current || editor.busy) return;
    const pos = local(e);
    let handle;
    const handleIndex = e.target.closest("[data-point]")?.dataset.point;
    if (handleIndex !== undefined) handle = working[Number(handleIndex)];
    else if (!e.target.closest("[data-panel]")) return;
    // Invert the current displacement field at the touched point of the drawn piece.
    let base = pos;
    if (!handle) for (let i=0;i<10;i++) {
      const warped = move(piece, allEdits, base);
      base = [base[0]+pos[0]-warped[0],base[1]+pos[1]-warped[1]];
    }
    const hit = handle || normalized(piece, base);
    if (!editor.pick({...hit, pieceId:piece.id, index:handleIndex === undefined ? undefined : Number(handleIndex)})) return;
    e.preventDefault();
    svg.current.setPointerCapture(e.pointerId);
    gesture.current = {id:e.pointerId, pieceId:piece.id,u:hit.u,v:hit.v,pos};
  }
  function during(e, phase) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const [x,y] = local(e);
    editor.drag({...g, dx:x-g.pos[0],dy:y-g.pos[1],phase});
    if (phase !== "preview") {
      gesture.current = null;
      if (svg.current.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId);
    }
  }
  const center = current && anchor(piece,current);
  return <div className="drawing-view shape-drawing">
    <svg ref={svg} className="plan-svg shape-paper" aria-label={"Retoucher la pièce " + piece.name} viewBox={box.join(" ")}
      onPointerDown={start} onPointerMove={e=>during(e,"preview")} onPointerUp={e=>during(e,"commit")}
      onPointerCancel={e=>during(e,"cancel")}>
      {swatch.definitions}
      <polygon data-panel="" className="shape-cut" points={coords(cut)} />
      <polygon className="shape-base" points={coords(seamOf(piece))} />
      <polygon data-panel="" className="shape-face" points={coords(outline)} fill={swatch.fill(piece.id,material)} />
      <Markings marks={marks} grain={grain} glyph={glyph} />
      <polygon data-panel="" className="shape-edge-target" points={coords(outline)} />
      {center && <circle className="shape-influence" cx={center[0]} cy={center[1]} r={current.radius} />}
      {working.map((p,i) => {
        const [x,y] = move(piece,allEdits,anchor(piece,p));
        const selected = current && sameAnchor(current,p);
        return <g key={i} className={"shape-handle" + (selected ? " selected" : "")} data-point={i}>
          {selected && <line x1={center[0]} y1={center[1]} x2={x} y2={y} />}
          <circle cx={x} cy={y} r={glyph * 3} fill="transparent" stroke="none" />
          <circle className="shape-dot" cx={x} cy={y} r={glyph * (selected ? 1.1 : .85)} />
        </g>;
      })}
    </svg>
    <div className="shape-key">
      <span><i className="seam"/>Couture retouchée</span>
      <span><i className="cut"/>{checked ? "Ligne de coupe" : "Dernière coupe validée"}</span>
      <span><i className="original"/>Couture d’origine</span>
      <span><i className="marks"/>Repères</span>
      {current && <span><i className="influence"/>Zone d’influence</span>}
    </div>
  </div>;
}

export function ShapeTools({editor, model}) {
  const {point, piece, pieces, edits, busy, dirty, message} = editor;
  if (!piece) return null;
  return <section className="shape-tools" aria-label="Réglages de la retouche par points">
    <div className="shape-choice-row">
      <label>Pièce du patron
        <select value={piece.id} disabled={busy} onChange={e=>editor.choosePiece(e.target.value)}>
          {pieces.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label>Point de retouche
        <select value={point ? String(point.index) : ""} disabled={busy} onChange={e=>{
          if (e.target.value === "") { if(editor.canLeave()) editor.cancel(); return; }
          const i = Number(e.target.value);
          editor.pick({...edits[i],pieceId:piece.id,index:i});
        }}>
          <option value="">Choisir un emplacement</option>
          {edits.map((_,i)=><option key={i} value={i}>Point {i+1}</option>)}
          {point?.index === -1 && <option value="-1">Nouveau point</option>}
        </select>
      </label>
    </div>
    {point && <div className="shape-values">
      <NumberField updateWhileTyping label="Horizontal" value={point.dx} min={-20} max={20} onChange={v=>editor.change("dx",v)} />
      <NumberField updateWhileTyping label="Vertical" value={point.dy} min={-20} max={20} onChange={v=>editor.change("dy",v)} />
      <NumberField updateWhileTyping label="Rayon d’influence" value={point.radius} min={1} max={100} onChange={v=>editor.change("radius",v)} />
    </div>}
    <p className="shape-hint">{point
      ? "Les valeurs positives déplacent le tissu vers la droite et vers le bas du patron."
      : model ? "Fais glisser un point sur le vêtement ou le fond vide pour tourner le mannequin. Les pièces internes se retouchent à plat."
      : "Touche le contour ou l’intérieur de la pièce, puis fais glisser le point pour modifier la ligne de couture."}</p>
    {point && <div className="shape-actions">
      <button className="primary" disabled={busy || !dirty} onClick={()=>editor.apply()}><Check size={15}/>{busy?"Vérification…":"Appliquer au patron"}</button>
      <button className="outline" disabled={busy} onClick={editor.cancel}><Undo2 size={14}/>{dirty ? "Annuler la retouche" : "Quitter ce point"}</button>
      {point.index >= 0 && <button className="text-btn" disabled={busy} onClick={()=>editor.apply(true)}><Trash2 size={14}/>Supprimer le point</button>}
    </div>}
    {message && <p className="shape-message" role="alert">{message}</p>}
  </section>;
}

export function ShapeSwitch({enabled, onClick, disabled}) {
  return <button type="button" className="shape-switch" aria-pressed={enabled} disabled={disabled} onClick={onClick}>
    <ScanLine size={16}/>Retoucher par points
  </button>;
}
