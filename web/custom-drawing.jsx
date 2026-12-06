import React, {useEffect, useId, useRef, useState} from "react";
import {Focus, Hand, Minus, Pencil, Plus, Trash2} from "lucide-react";
import {api} from "./project";
import {useCutSwatches} from "./pattern-cloth";
import {canCloseDrawing, curveControls, drawingControlPoints, drawingProject, edgeCount, edgeOf, edgePath, moveDrawingHandle, moveDrawingVertex, piecePath, removeDrawingVertex, simplifyStroke, splitDrawingEdge} from "./custom-drawing-geometry.js";
import "./custom-drawing.css";

const LEFT = 36, TOP = 24, MAX_PIECES = 24, MAX_VERTICES = 128;
const limit = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const round = n => Math.round(n * 100) / 100;
const number = text => String(text).trim() ? Number(String(text).replace(",", ".")) : NaN;
const fmt = n => Number(n.toFixed(2)).toLocaleString("fr-FR");
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function freshPiece(pieces) {
  let n = 1;
  const names = new Set(pieces.map(p => p.name));
  while (names.has("Pièce " + n)) n++;
  return {id:"piece-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)),
    name:"Pièce " + n, vertices:[], closed:false, curves:{}, quantity:1};
}

function CoordinateFields({label, initial, action, onSubmit, disabled}) {
  const [x, setX] = useState(""), [y, setY] = useState("");
  useEffect(() => { setX(initial ? String(round(initial[0])) : ""); setY(initial ? String(round(initial[1])) : ""); },
    [initial?.[0], initial?.[1], label]);
  const valid = [number(x), number(y)].every(n => Number.isFinite(n) && Math.abs(n) <= 250);
  return <form className="drawing-coordinates" onSubmit={e => {
    e.preventDefault();
    if (!valid || disabled) return;
    onSubmit([round(number(x)), round(number(y))]);
  }}>
    <strong>{label}</strong>
    <label>X <input inputMode="decimal" aria-label="X en centimètres" value={x} onChange={e => setX(e.target.value)} /></label>
    <label>Y <input inputMode="decimal" aria-label="Y en centimètres" value={y} onChange={e => setY(e.target.value)} /></label>
    <span>cm</span><button className="outline" type="submit" disabled={!valid || disabled}>{action}</button>
  </form>;
}

function ticks(start, step, count, scale) {
  const first = Math.ceil(start / step) * step;
  return Array.from({length:Math.ceil(count / (scale * step)) + 1}, (_, i) => round(first + i * step));
}

function DrawingSheet({project, piece, rendered, selection, select, onDrop, onAdd, onClose, onStroke, busy, view, setView, pan, snap, freehand, size, setSize}) {
  const svg = useRef(null), gesture = useRef(null);
  const [drag, setDrag] = useState(null);
  const [ink, setInk] = useState([]);
  const id = useId().replace(/:/g, "");
  const swatch = useCutSwatches(project, [{pieceId:piece.id,material:"fabric"}]);
  const {width, height} = size;
  const scale = (width - LEFT) / view.span;
  useEffect(() => {
    const measure = () => {
      const rect = svg.current?.getBoundingClientRect();
      if (rect?.width > LEFT && rect.height > TOP) setSize({width:rect.width, height:rect.height});
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, [setSize]);
  useEffect(() => {setDrag(null); setInk([]); gesture.current = null;}, [piece.id,freehand,pan]);
  useEffect(() => {
    function escape(e) {
      const start = gesture.current;
      if (e.key !== "Escape" || start?.kind !== "stroke") return;
      gesture.current = null;
      setInk([]);
      if (svg.current.hasPointerCapture(start.pointer)) svg.current.releasePointerCapture(start.pointer);
    }
    window.addEventListener("keydown",escape);
    return () => window.removeEventListener("keydown",escape);
  }, []);
  const step = [1, 2, 5, 10, 20, 50, 100, 200].find(n => n * scale >= 48) || 200;
  const minor = step / 5;
  const screenX = x => LEFT + (x - view.x) * scale;
  const screenY = y => TOP + (y - view.y) * scale;
  function paperAt(e, useSnap = snap) {
    const r = svg.current.getBoundingClientRect();
    const snapTo = n => limit(useSnap ? Math.round(n) : round(n), -250, 250);
    return [snapTo(view.x + (e.clientX - r.left - LEFT) / scale), snapTo(view.y + (e.clientY - r.top - TOP) / scale)];
  }
  function press(e) {
    if (busy || e.isPrimary === false || (e.button !== 0 && e.button !== 1)) return;
    const r = svg.current.getBoundingClientRect();
    if (e.clientX < r.left + LEFT || e.clientY < r.top + TOP) return;
    const hit = e.target.closest("[data-kind]");
    const kind = pan || e.altKey || e.button === 1 ? "pan" : freehand ? "stroke" : hit?.dataset.kind || "paper";
    const index = Number(hit?.dataset.index);
    const slot = Number(hit?.dataset.slot ?? 0);
    gesture.current = {kind, index, slot, pointer:e.pointerId, sx:e.clientX, sy:e.clientY, moved:false, view};
    if (kind === "stroke") {
      gesture.current.samples = [paperAt(e,false)];
      setInk(gesture.current.samples);
    }
    svg.current.setPointerCapture(e.pointerId);
    if (kind === "vertex" || kind === "edge" || kind === "control") select({kind, index, slot});
  }
  function move(e) {
    const start = gesture.current;
    if (!start || start.pointer !== e.pointerId) return;
    const dx = e.clientX - start.sx, dy = e.clientY - start.sy;
    if (Math.hypot(dx, dy) >= 3) start.moved = true;
    if (!start.moved) return;
    if (start.kind === "stroke") {
      const samples = start.samples;
      const coalesced = e.nativeEvent.getCoalescedEvents?.();
      for (const event of coalesced?.length ? coalesced : [e]) {
        const xy = paperAt(event,false), last = samples.at(-1);
        if (Math.hypot(xy[0]-last[0],xy[1]-last[1]) >= .1) samples.push(xy);
      }
      // Bound the live preview during a very long pointer gesture.
      if (samples.length > 4096) start.samples = samples.filter((_,i) => i%2 === 0 || i === samples.length-1);
      setInk([...start.samples]);
    }
    if (start.kind === "pan") setView({...start.view, x:start.view.x - dx / scale, y:start.view.y - dy / scale});
    if (start.kind === "vertex" || start.kind === "control") setDrag({...start, xy:paperAt(e)});
  }
  function end(e, cancel = false) {
    const start = gesture.current;
    if (!start || start.pointer !== e.pointerId) return;
    gesture.current = null;
    if (svg.current.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId);
    setDrag(null);
    setInk([]);
    if (cancel || busy) return;
    if (start.kind === "stroke") {
      onStroke(simplifyStroke([...start.samples, paperAt(e,false)],Math.min(.6,1.25/scale)));
    } else if (start.kind === "vertex" || start.kind === "control") {
      if (start.moved) onDrop(start.kind, start.index, paperAt(e),start.slot);
      else if (start.kind === "vertex" && start.index === 0 && !piece.closed && canCloseDrawing(piece)) onClose();
    } else if (start.kind === "paper" && !start.moved) {
      if (!piece.closed) onAdd(paperAt(e));
      else select(null);
    }
  }
  let shown = piece;
  if (drag?.kind === "vertex") shown = moveDrawingVertex(piece,drag.index,drag.xy);
  if (drag?.kind === "control") shown = moveDrawingHandle(piece,drag.index,drag.slot,drag.xy);
  const control = selection?.kind === "control" || selection?.kind === "edge" ? shown.curves?.[selection.index] : null;
  const edges = Array.from({length:edgeCount(shown)}, (_,i) => i);
  const stroke = (n) => n / scale;
  return <svg className={"drafting-sheet" + (pan ? " panning" : "")} ref={svg} aria-label="Feuille de dessin en centimètres"
    viewBox={`0 0 ${width} ${height}`} onPointerDown={press} onPointerMove={move}
    onPointerUp={e => end(e)} onPointerCancel={e => end(e, true)}>
    <defs>
      <clipPath id={id+"clip"}><rect x={LEFT} y={TOP} width={width-LEFT} height={height-TOP}/></clipPath>
      <pattern id={id+"minor"} width={scale*minor} height={scale*minor} x={screenX(0)} y={screenY(0)} patternUnits="userSpaceOnUse">
        <path d={`M 0 ${scale*minor} V0 H${scale*minor}`} fill="none" stroke="#e7e3d8" strokeWidth=".8"/>
      </pattern>
      <pattern id={id+"major"} width={scale*step} height={scale*step} x={screenX(0)} y={screenY(0)} patternUnits="userSpaceOnUse">
        <path d={`M 0 ${scale*step} V0 H${scale*step}`} fill="none" stroke="#d6d0bf" strokeWidth="1.25"/>
      </pattern>
    </defs>
    <rect width={width} height={height} fill="#fcfbf5"/>
    <g clipPath={`url(#${id}clip)`}>
      <rect width={width} height={height} fill={`url(#${id}minor)`}/>
      <rect width={width} height={height} fill={`url(#${id}major)`}/>
      <g transform={`translate(${screenX(0)} ${screenY(0)}) scale(${scale})`}>
        {swatch.definitions}
        {!drag && rendered && <polygon className="drafting-cut-line" points={rendered.points.map(p=>p.join(",")).join(" ")}/>}
        <path className="drafting-outline" d={piecePath(shown)} fill={shown.closed ? swatch.fill(piece.id,"fabric") : "none"} />
        {ink.length > 0 && <polyline className="drafting-outline" fill="none" points={ink.map(p => p.join(",")).join(" ")}/>}
        {!drag && rendered?.grain && <line className="drafting-grain" x1={rendered.grain[0][0]} y1={rendered.grain[0][1]}
          x2={rendered.grain[1][0]} y2={rendered.grain[1][1]}/>}
        {!drag && rendered?.marks.map((mark,i)=><polyline key={i} className="drafting-notch" points={mark.points.map(p=>p.join(",")).join(" ")}><title>{mark.label}</title></polyline>)}
        {edges.map(i=><React.Fragment key={i}>
          {(selection?.kind === "edge" || selection?.kind === "control") && selection.index === i &&
            <path d={edgePath(shown,i)} className="drafting-selected-edge"/>}
          <path d={edgePath(shown,i)} data-kind="edge" data-index={i} className="drafting-edge-hit"/>
        </React.Fragment>)}
        {curveControls(control).map((p,slot,controls)=>{
          const [a,,b]=edgeOf(shown,selection.index), guide=controls.length===1 ? [a,p,b] : [slot===0 ? a : b,p];
          return <g key={slot}><polyline className="drafting-control-lines" points={guide.map(v=>v.join(",")).join(" ")}/>
            <rect className="drafting-control" x={p[0]-stroke(4)} y={p[1]-stroke(4)} width={stroke(8)} height={stroke(8)} />
            <circle cx={p[0]} cy={p[1]} r={stroke(12)} fill="transparent" data-kind="control" data-index={selection.index} data-slot={slot}/></g>;
        })}
        {shown.vertices.map(([x,y],i)=><g key={i}>
          <circle className={"drafting-node"+(selection?.kind==="vertex" && selection.index===i ? " selected":"")}
            cx={x} cy={y} r={stroke(4.4)}/>
          <text className="drafting-number" x={x+stroke(7)} y={y-stroke(7)} fontSize={stroke(11)}>{i+1}</text>
          <circle cx={x} cy={y} r={stroke(12)} fill="transparent" data-kind="vertex" data-index={i}/>
        </g>)}
      </g>
    </g>
    <g className="drafting-ruler" aria-hidden="true">
      <rect width={width} height={TOP}/><rect width={LEFT} height={height}/>
      <path d={`M${LEFT} ${height} V${TOP} H${width}`}/>
      {ticks(view.x,step,width-LEFT,scale).map(n=><g key={n} transform={`translate(${screenX(n)} 0)`}><path d={`M0 ${TOP-5} v5`}/><text textAnchor="middle" y="14">{fmt(n)}</text></g>)}
      {ticks(view.y,step,height-TOP,scale).map(n=><g key={n} transform={`translate(0 ${screenY(n)})`}><path d={`M${LEFT-5} 0 h5`}/><text x={LEFT-7} y="3" textAnchor="end">{fmt(n)}</text></g>)}
      <text x="9" y="15">cm</text>
    </g>
  </svg>;
}

function initialView(piece, size) {
  const points = drawingControlPoints(piece);
  const ratio = (size.width - LEFT) / (size.height - TOP);
  if (!points.length) return {x:-3, y:-3, span:Math.max(60, 62 * ratio)};
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const span = Math.max(18, w * 1.15 + 6, (h * 1.15 + 6) * ratio);
  return {x:x + (w-span)/2, y:y + (h-span/ratio)/2, span};
}

export function CustomDrawing({p, edit, draft, selectedPieceId, onSelectPiece}) {
  const pieces = p.settings.customPieces || [];
  const [blank, setBlank] = useState(() => freshPiece([])), [localId, setLocalId] = useState(null);
  const [selection, select] = useState(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [pan, setPan] = useState(false), [snap, setSnap] = useState(true);
  const [freehand, setFreehand] = useState(false);
  const [size, setSize] = useState({width:650,height:430}), [view, setView] = useState({x:-3,y:-3,span:85});
  const live = useRef(p), request = useRef(null);
  live.current = p;
  const stored = pieces.find(item => item.id === (selectedPieceId ?? localId)) || pieces[0] || blank;
  const piece = stored.closed === undefined ? {...stored, closed:true} : stored;
  const rendered = piece.closed && draft?.pieces?.find(item => item.id === piece.id);
  const [name, setName] = useState(piece.name);
  const vertex = selection?.kind === "vertex" && piece.vertices[selection.index];
  const isEdge = (selection?.kind === "edge" || selection?.kind === "control") && selection.index < edgeCount(piece);
  const edge = isEdge && edgeOf(piece, selection.index);
  const hasSeams = p.settings.customSeams?.some(s => [s.a.pieceId, s.b.pieceId].includes(piece.id));
  const canAppend = !piece.closed && piece.vertices.length < MAX_VERTICES;
  useEffect(() => {setName(piece.name);}, [piece.id,piece.name]);
  useEffect(() => {select(null); setError(""); setPan(false); setFreehand(false);}, [piece.id]);
  useEffect(() => {setView(initialView(piece, size));}, [piece.id, size.width, size.height]);
  useEffect(() => () => {request.current?.abort();}, []);
  function selectPiece(id) {
    setLocalId(id);
    onSelectPiece?.(id);
    select(null);
    setError("");
  }
  async function save(next, {check = !!next?.closed, selected} = {}) {
    if (request.current) return false;
    const candidate = drawingProject(p, piece, next);
    setError("");
    if (check) {
      const controller = new AbortController();
      request.current = controller;
      setBusy(true);
      try {
        await api("pattern", "POST", candidate, {signal:controller.signal});
        if (controller.signal.aborted) return false;
        if (live.current !== p) {
          setError("Le projet a changé pendant la vérification. Refais ce geste sur le dessin à jour.");
          return false;
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
        return false;
      } finally {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    edit(old => old === p ? candidate : old);
    if (next && !pieces.length) selectPiece(next.id);
    if (selected !== undefined) select(selected);
    return true;
  }
  function drop(kind, index, xy, slot=0) {
    if (kind === "vertex") save(moveDrawingVertex(piece,index,xy),{check:true});
    else save(moveDrawingHandle(piece,index,slot,xy));
  }
  function add(xy) {
    if (!canAppend) return;
    const last = piece.vertices.at(-1);
    if (last && Math.hypot(last[0]-xy[0], last[1]-xy[1]) < .05) {
      setError("Place le point un peu plus loin du point précédent.");
      return;
    }
    save({...piece, vertices:[...piece.vertices, xy]}, {selected:{kind:"vertex",index:piece.vertices.length}});
  }
  function toggleClosure() {
    if (!piece.closed && !canCloseDrawing(piece)) return;
    const curves = {...piece.curves};
    if (piece.closed) delete curves[piece.vertices.length-1];
    save({...piece, closed:!piece.closed, curves}, {selected:null});
  }
  function curveEdge() {
    const [a, control, b] = edge, i = selection.index;
    const curves = {...piece.curves};
    if (control) delete curves[i];
    else {
      const [x,y] = mid(a,b), dx = b[0]-a[0], dy = b[1]-a[1];
      const offset = Math.min(.22,3/Math.max(.01,Math.hypot(dx,dy)));
      curves[i] = [round(limit(x-dy*offset,-250,250)), round(limit(y+dx*offset,-250,250))];
    }
    save({...piece, curves}, {selected:{kind:control ? "edge" : "control",index:i}});
  }
  function newPiece() {
    if (pieces.length >= MAX_PIECES) return;
    const next = pieces.length ? freshPiece(pieces) : blank;
    edit(old => ({...old, settings:{...old.settings, customPieces:[...(old.settings.customPieces || []),next]}}));
    selectPiece(next.id);
  }
  function removePiece() {
    const remaining = pieces.filter(item => item.id !== piece.id);
    save(null);
    const fallback = remaining[0] || freshPiece([]);
    if (!remaining.length) setBlank(fallback);
    selectPiece(fallback.id);
  }
  function zoom(factor) {
    const ratio = (size.width - LEFT) / (size.height - TOP);
    const span = limit(view.span * factor, 8, Math.max(550, 550*ratio));
    setView({span, x:view.x + (view.span - span) / 2, y:view.y + (view.span - span) / (2*ratio)});
  }
  function rename() {
    const value = name.trim() || piece.name;
    setName(value);
    if (value !== piece.name) save({...piece, name:value}, {check:false});
  }
  const newPoint = !piece.closed && !vertex && !isEdge;
  const edgeLabel = isEdge && `Bord ${selection.index+1} → ${(selection.index+1)%piece.vertices.length+1}`;
  return <section className="custom-drawing" aria-label="Dessin du patron">
    <div className="drawing-piece-row">
      <label>Pièce en cours
        <select value={piece.id} disabled={busy} onChange={e => selectPiece(e.target.value)}>
          {(pieces.length ? pieces : [blank]).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <button className="outline" disabled={busy || pieces.length >= MAX_PIECES} onClick={newPiece}><Plus size={15}/>Ajouter une pièce</button>
    </div>
    <div className="drawing-bar">
      <div className="drawing-pan-zoom">
        <button type="button" className="drawing-freehand" aria-pressed={freehand} disabled={busy || !!piece.vertices.length}
          title={piece.vertices.length ? "Démarre le tracé à main levée sur une pièce vide." : "Tracer le contour en un geste"}
          onClick={()=>{setFreehand(!freehand); setPan(false); setError("");}}><Pencil size={14}/>À main levée</button>
        <button type="button" title="Déplacer la feuille" aria-label="Déplacer la feuille" aria-pressed={pan} onClick={()=>{setPan(!pan);setFreehand(false);}}><Hand size={16}/></button>
        <button type="button" title="Agrandir le dessin" aria-label="Agrandir le dessin" onClick={()=>zoom(.75)}><Plus size={16}/></button>
        <button type="button" title="Réduire le dessin" aria-label="Réduire le dessin" onClick={()=>zoom(1.3333)}><Minus size={16}/></button>
        <button type="button" title="Cadrer la pièce" aria-label="Cadrer la pièce" onClick={()=>setView(initialView(piece,size))}><Focus size={16}/></button>
      </div>
      <label className="drawing-snap"><input type="checkbox" disabled={freehand} checked={snap && !freehand} onChange={e=>setSnap(e.target.checked)}/>Aimant 1 cm</label>
    </div>
    <DrawingSheet project={p} piece={piece} rendered={rendered} selection={selection} select={select}
      onDrop={drop} onAdd={add} onClose={toggleClosure} busy={busy} view={view} setView={setView}
      onStroke={vertices=>{
        if (vertices.length < 2) {setError("Trace un contour d’au moins 2 cm sur la feuille."); return;}
        save({...piece,vertices}, {selected:null});
        setFreehand(false);
      }}
      pan={pan} snap={snap} freehand={freehand && !piece.vertices.length} size={size} setSize={setSize}/>
    <p className="drawing-hint">{pan ? "Fais glisser la feuille. Désactive la main pour reprendre le tracé."
      : freehand ? "Dessine le contour en un trait. En levant le doigt ou le stylet, tu obtiens des sommets à corriger avant de fermer."
      : piece.closed ? "Touche un point pour le déplacer ou un bord pour le courber. La verticale suit le droit-fil."
      : piece.vertices.length ? "Continue autour de la pièce. Touche le premier point pour fermer la ligne de couture."
      : "Place les points de la ligne de couture dans l’ordre, au doigt, à la souris ou par coordonnées. La verticale suit le droit-fil."}</p>
    <div className="drawing-operations">
      <button className={piece.closed ? "outline" : "primary"} disabled={busy || (!piece.closed && !canCloseDrawing(piece))} onClick={toggleClosure} hidden={!!piece.paper}>
        {piece.closed ? "Rouvrir le contour" : "Fermer le contour"}</button>
      {!piece.closed && <button className="outline" disabled={busy || !canAppend} onClick={()=>select({kind:"new"})}>Ajouter par coordonnées</button>}
      {vertex && <button className="outline" disabled={busy || (piece.closed && piece.vertices.length<=3)} onClick={() =>
        save(removeDrawingVertex(piece,selection.index), {selected:null})}>Supprimer le sommet</button>}
      {isEdge && <>
        <button className="outline" disabled={busy} onClick={curveEdge}>{edge[1] ? "Redresser le bord" : "Courber le bord"}</button>
        <button className="outline" disabled={busy || piece.vertices.length >= MAX_VERTICES} onClick={() =>
          save(splitDrawingEdge(piece,selection.index), {selected:{kind:"vertex", index:selection.index+1}})}>Insérer un sommet</button>
      </>}
      {busy && <span role="status">Vérification du tracé…</span>}
    </div>
    <div className="drawing-inspector">
      {vertex && <CoordinateFields label={"Sommet "+(selection.index+1)} initial={vertex} action="Déplacer" disabled={busy} onSubmit={xy=>drop("vertex",selection.index,xy)}/>}
      {isEdge && (edge[1]
        ? curveControls(edge[1]).map((point,slot)=><CoordinateFields key={slot} label={edgeLabel+" · poignée "+(slot+1)} initial={point}
            action="Déplacer" disabled={busy} onSubmit={xy=>drop("control",selection.index,xy,slot)}/>)
        : <p className="drawing-edge-length"><strong>{edgeLabel}</strong> {fmt(Math.hypot(edge[2][0]-edge[0][0], edge[2][1]-edge[0][1]))} cm</p>)}
      {newPoint && <CoordinateFields label="Prochain sommet" action="Placer le point" disabled={busy || !canAppend} onSubmit={add}/>}
      <div className="drawing-piece-settings">
        <label>Nom de la pièce <input value={name} disabled={busy} maxLength={64} onChange={e=>setName(e.target.value)} onBlur={rename}
          onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/></label>
        <label>Quantité à couper <select value={piece.quantity ?? 1} disabled={busy || !!piece.paper?.materialCuts} onChange={e=>save({...piece,quantity:Number(e.target.value)})}>
          {[1,2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label>
        <button className="drawing-delete" disabled={busy || !pieces.length} onClick={removePiece}><Trash2 size={14}/>Supprimer la pièce</button>
      </div>
      {hasSeams && <p className="drawing-hint">Rouvrir ou supprimer la pièce, ajouter ou retirer un sommet détache ses assemblages.</p>}
      {error && <p role="alert" className="drawing-error">{error}</p>}
    </div>
  </section>;
}
