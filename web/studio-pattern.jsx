import { arrange, bounds } from "./studio-sheet-layout.js";
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { slideTape } from "./studio-mount-path.js";
import { MountDrawing } from "./studio-mount";
import { SketchRibbon, sketchCommandLabel, sketchShortcuts } from "./studio-sketch-ribbon";
import { DraftActions, DraftEditTargets, DraftNodes, AttachedGuides, guideLabel } from "./studio-sketch-session";
import { draftPart, draftPartStroke, moveDraftHandle, removeDraftPart } from "./studio-sketch-stroke-edit.js";
import { pieceStrokes, addStrokePoint, appendPieceStroke, closeStroke, finishSketchPiece, removePieceStroke } from "./studio-sketch-strokes.js";
import { SketchCreateOptions, SketchCreateOverlay, useSketchCreate } from "./studio-sketch-create";
import { constraintHint, constrainSketchDrag, pickSketchConstraint } from "./studio-sketch-constraints.js";
import { SketchConstraintLegend, SketchConstraintMarks } from "./studio-sketch-constraints-view";
import { constraintLabels, sketchConstraintColors } from "./studio-sketch-constraint-colors.js";
import { applySketchModification } from "./studio-sketch-modify.js";
import { acceptsModification, modificationHint, modificationTools, SketchModifyOptions } from "./studio-sketch-modify-options";
import { ChevronDown, FlipHorizontal2, Focus, Layers, Magnet, Minus, Palette, Plus, Ruler, SquareDashedMousePointer, Trash2, UserRound } from "lucide-react";
import { pieceFabricProject, pieceMaterials } from "./fabric-zones.js";
import { visibleFinishCuts, moveFinishMark, relatedFinishMarks } from "./studio-finish-selection.js";
import { FinishAssemblyPaper, FinishMarks } from "./studio-finish-paper";
import { finishLabel } from "./studio-finish-types.js";
import { avatarCentreX, paperPlacementAnchor } from "./studio-avatar-outline.js";
import { StudioClipboard, fabricOf } from "./studio-clipboard";
import { StudioTransformInspector } from "./studio-transform-inspector";
import { mirrorWholePanel, mirrorSketchCopy } from "./studio-mirror-copy.js";
import { mirrorThrough, selectionBounds, transformSelection, transformSubject } from "./studio-transform.js";
import { axisFor, mirrorTraceCopy, selectionTrace, sizeTraceLength, traceLength } from "./studio-trace-tools.js";
import { dimensionKey, findDimensionLink, removeDimensionLink, resolveDimensionLinks, setDimensionLink } from "./studio-dimension-links.js";
import { dimensionRef, DimensionReferencesInk, DimensionLinksMenu, LinkedLength, LinkLengthEditor } from "./studio-dimension-references";
import { cm, DimensionEditor, SketchDimensions, SketchToolOptions, SketchToolOverlay } from "./studio-dimensions";
import { boxCorners, cornerTransform } from "./studio-resize.js";
import { asCubic, canCloseDrawing, curveAt, curveControls, drawingControlPoints, drawingProject, edgeCount, edgeOf, edgePath, isDrawingClosed, mapCurveControl, measureDrawingEdge, moveDrawingHandle, moveDrawingVertex, piecePath } from "./custom-drawing-geometry.js";
import { newPieceId, splitPatternEdge } from "./studio-drafting.js";
import { circleOutline, curveThrough, internalLineLabel, internalLinePath } from "./studio-shapes.js";
import { removePatternSelection, selectionExists } from "./studio-remove.js";
import { api } from "./project";
import "./studio-pattern.css";
import "./studio-sketch-constraint-colors.css";

const empty = [];
const round = value => Math.round(value * 100) / 100;
const endpoint = (id, index) => id + "/" + index;
const seamColors = ["#317663", "#9d5940", "#466b93", "#8d668c", "#9a7538", "#317c81"];
const format = value => round(value).toLocaleString("fr-FR");
const validXY = xy => xy.every(v => Number.isFinite(v) && Math.abs(v) <= 250);
const numeric = value => String(value).trim() ? Number(String(value).replace(",", ".")) : NaN;

const draftKinds=["draftVertex","draftEdge","draftControl"];
function exists(piece,part) {
  return part && (draftKinds.includes(part.kind) ? Boolean(piece && draftPartStroke(piece,part)) :
    selectionExists(piece,part.kind,part.index,part.slot));
}
function partFromHit(hit) {
  if(!hit?.dataset.kind)return null;
  const {piece:id,kind,index,slot,stroke}=hit.dataset;
  return {id,kind,index:Number(index),slot:Number(slot ?? 0),...(stroke!==undefined && {stroke:Number(stroke)})};
}

function curveMiddle(piece, index) {
  const [a, c, b] = edgeOf(piece, index);
  return curveAt(a,c,b,.5);
}

function nearestTrace(event,straightOnly,pieces,edgePiece) {
  const hits=document.elementsFromPoint(event.clientX,event.clientY)
    .filter(el=>el.matches("path.studio-edge-hit,path.studio-mark-hit[data-kind=internal]"))
    .filter(el=>!edgePiece || el.dataset.kind==="edge" && el.dataset.piece===edgePiece)
    .filter(el=>!straightOnly || selectionTrace(pieces.find(p=>p.id===el.dataset.piece),
      partFromHit(el))?.length===2);
  if (hits.length<2) return hits[0];
  // Wide touch targets overlap around intersections. Pick the nearest visible line of ink.
  let chosen=hits[0], best=Infinity;
  for (const el of hits) {
    const m=el.getScreenCTM(), p=new DOMPoint(event.clientX,event.clientY).matrixTransform(m.inverse());
    const length=el.getTotalLength(), steps=Math.min(192,Math.max(1,Math.ceil(length*m.a/5)));
    let a=el.getPointAtLength(0);
    for (let i=1;i<=steps;i++) {
      const b=el.getPointAtLength(i*length/steps), x=b.x-a.x, y=b.y-a.y;
      const t=Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y || 1)));
      const d=Math.hypot(p.x-a.x-t*x,p.y-a.y-t*y)*m.a;
      if (d<best) {chosen=el;best=d;}
      a=b;
    }
  }
  return chosen;
}

const markName = (kind,index,piece) => {
  if (kind === "internal") return internalLineLabel(piece.internalLines[index],index);
  if (kind === "paperMark") return piece.paper.marks[index].label;
  return "Cran "+(index+1);
};

function PaperMark({kind,index,piece,mark,active,handle,select,tool,ink}) {
  const label = markName(kind,index,piece)+(ink ? " · "+constraintLabels[ink] : "");
  const paths = kind === "internal" ? [internalLinePath(piece.internalLines[index])] :
    (mark.guides || [mark]).map(({points})=>points.length === 1
      ? "M"+points[0].join(" ")+"h0.001" : "M"+points.map(p=>p.join(" ")).join(" L"));
  const chosen = active && handle?.index===index && (handle.kind===kind ||
    kind==="internal" && ["internalControl","internalVertex"].includes(handle.kind));
  return <g className="studio-editable-mark" data-selected={chosen} data-mark={kind}>
    <title>{label}</title>
    {paths.map((d,i)=><path key={i} d={d} className="studio-mark-ink" data-constraint-state={ink}/>)}
    {tool === "select" && <path d={paths.join(" ")} className="studio-mark-hit" data-kind={kind}
      data-piece={piece.id} data-index={index} role="button" tabIndex={active ? 0 : -1}
      aria-pressed={chosen} aria-label={piece.name+" · "+label} onKeyDown={event=>{
        if (event.key==="Enter" || event.key===" ") {
          event.preventDefault();event.stopPropagation();select(piece.id,{id:piece.id,kind,index});
        }
      }}/>}
  </g>;
}

function removalLabel(piece,kind) {
  switch (kind) {
    case "draftVertex": case "vertex": return "Supprimer le sommet";
    case "draftEdge": return "Supprimer le bord du tracé";
    case "draftControl": return "Supprimer la poignée du tracé";
    case "edge": return isDrawingClosed(piece) ? "Supprimer le bord et ouvrir" : "Supprimer le bord";
    case "control": return "Supprimer la poignée";
    case "internalControl": return "Supprimer la poignée interne";
    case "notch": return "Supprimer le cran";
    case "internal": case "internalVertex": return "Supprimer le tracé";
    case "paperMark": return "Supprimer le repère";
    default: return "Supprimer la pièce";
  }
}

function StrokePreview({start,end,cursor,first,twoHandles,unit,dimensions}) {
  const to = end ?? cursor;
  const points = !end || !cursor ? [start,to] : twoHandles ? [start,first ?? cursor,first ? cursor : end,end] : [start,curveThrough(start,end,cursor),end];
  return <g className="studio-line-preview">
    {to && <path d={internalLinePath(points)}/>}
    {to && dimensions && <text fontSize={11*unit} x={(start[0]+to[0])/2} y={(start[1]+to[1])/2-6*unit}>{cm(traceLength(points))}</text>}
    {twoHandles && end && cursor && <>
      <line x1={start[0]} y1={start[1]} x2={points[1][0]} y2={points[1][1]}/>
      {first && <line x1={end[0]} y1={end[1]} x2={cursor[0]} y2={cursor[1]}/>}
    </>}
    <circle cx={start[0]} cy={start[1]} r={3*unit}/>
    {end && <circle cx={end[0]} cy={end[1]} r={3*unit}/>}
  </g>;
}

function ControlHandles({points,kind,piece,index,unit,onKeyDown,colors}) {
  const controls = points.slice(1,-1);
  return <g>{kind==="internalControl" && [points[0],points.at(-1)].map((point,slot)=>{
    const part={id:piece.id,kind:"internalVertex",index,slot};
    return <circle key={slot} cx={point[0]} cy={point[1]} r={4*unit} data-kind={part.kind} data-slot={slot}
      data-piece={piece.id} data-index={index} data-constraint-state={colors?.[slot]} className="studio-point" tabIndex="0" role="button"
      aria-label={slot===0 ? "Départ du tracé interne" : "Extrémité du tracé interne"}
      onKeyDown={e=>onKeyDown(e,piece,part,point)}/>;
  })}{controls.map((point,slot)=>{
    const start = slot===0 ? points[0] : points.at(-1);
    const guide = controls.length===1 ? points : [start,point];
    const part = {id:piece.id,kind,index,slot};
    const name = controls.length === 1 ? "Poignée de courbe" : slot === 0 ? "Poignée de départ" : "Poignée d’arrivée";
    return <React.Fragment key={slot}>
      <polyline points={guide.map(v=>v.join(",")).join(" ")} className="studio-curve-guide"/>
      <circle cx={point[0]} cy={point[1]} r={5*unit} data-kind={kind} data-slot={slot} data-piece={piece.id} data-index={index}
        className="studio-point control" tabIndex="0" role="button" aria-label={name}
        onKeyDown={e=>onKeyDown(e,piece,part,point)}/>
    </React.Fragment>;
  })}</g>;
}

function Coordinates({point, label, action, onSubmit, disabled}) {
  const [xy, setXY] = useState(["", ""]);
  useEffect(() => { setXY(point ? point.map(String) : ["", ""]); }, [point?.[0], point?.[1], label]);
  const values = xy.map(v => v.trim() === "" ? NaN : Number(v.replace(",", ".")));
  return <form className="studio-xy" onSubmit={event => {
    event.preventDefault();
    if (validXY(values)) onSubmit(values.map(round));
  }}>
    <span>{label}</span>
    {["X", "Y"].map((axis, i) => <label key={axis}>{axis}
      <input aria-label={axis + " en centimètres"} inputMode="decimal" value={xy[i]}
        onChange={event => setXY(xy.map((v, k) => k === i ? event.target.value : v))}/>
    </label>)}
    <span>cm</span><button type="submit" disabled={disabled || !validXY(values)}>{action}</button>
  </form>;
}

function LineEntry({open,busy,addPoint}) {
  const [mode,setMode]=useState("xy");
  const polar=mode==="polar" && open?.vertices.length;
  return <div className="sketch-line-entry">
    {open?.vertices.length>0 && <label>Saisie <select value={mode} onChange={e=>setMode(e.target.value)}>
      <option value="xy">Coordonnées X/Y</option><option value="polar">Longueur et angle</option></select></label>}
    {polar ? <form className="sketch-mod-params" onSubmit={e=>{
      e.preventDefault();
      const f=e.currentTarget.elements, angle=f.angle.valueAsNumber*Math.PI/180, length=f.lengthCm.valueAsNumber;
      const [x,y]=open.vertices.at(-1);
      addPoint([round(x+length*Math.cos(angle)),round(y+length*Math.sin(angle))],true);
    }}><label>Longueur<input name="lengthCm" type="number" step="any" min=".05" required/> cm</label>
      <label title="0° vers la droite, 90° vers le bas du plan">Angle<input name="angle" type="number" step="any" defaultValue="0" required/> °</label>
      <button type="submit" disabled={busy}>Placer</button></form>
      : <Coordinates label="Point suivant" action="Placer" disabled={busy} onSubmit={xy=>addPoint(xy,true)}/>}
  </div>;
}

function EdgeTools({piece, edge, join, busy, onSplit, onNotch}) {
  const {length} = measureDrawingEdge(piece,edge);
  const [offset,setOffset] = useState(String(round(length/2)));
  const [sense,setSense] = useState("");
  useEffect(() => {setOffset(String(round(length/2)));setSense("");}, [length,edge]);
  const fraction = numeric(offset)/length;
  const valid = fraction > 0 && fraction < 1;
  return <div className="studio-xy studio-edge-tools">
    <label>Depuis le sommet {edge+1}<input aria-label="Distance depuis le début du bord" inputMode="decimal"
      value={offset} onChange={event=>setOffset(event.target.value)}/> cm</label>
    <button type="button" disabled={busy || !valid || !isDrawingClosed(piece)} onClick={()=>onNotch(fraction)}>Poser un cran</button>
    {join && join.reverse == null && <label>Sens du raccord<select value={sense} onChange={event=>setSense(event.target.value)}>
      <option value="">Choisir…</option><option value="true">Inversé</option><option value="false">Même sens</option>
    </select></label>}
    <button type="button" disabled={busy || !valid || (join && join.reverse == null && sense === "")}
      onClick={()=>onSplit(fraction, sense === "true")}>{join ? "Diviser les bords cousus" : "Diviser le bord"}</button>
  </div>;
}

function PieceActions({piece, busy, docked, mountZone, defaultAllowance, onSave, onDevelop, onRemove}) {
  const menu = useRef(null);
  const [name, setName] = useState(piece.name);
  const [allowance, setAllowance] = useState("");
  const [note,setNote]=useState(piece.sketchText ?? "");
  const [hand,setHand] = useState("");
  const sided = piece.paper?.pair || piece.paper?.marks?.some(m=>["gauche","droite"].includes(m.hand));
  function reset() {
    setName(piece.name);setNote(piece.sketchText ?? "");
    setAllowance(String(piece.allowance ?? defaultAllowance));
    setHand(mountZone?.startsWith("left") ? "gauche" : mountZone?.startsWith("right") ? "droite" : "");
  }
  function close() {
    if (menu.current) menu.current.open = false;
  }
  useEffect(() => {
    const outside = event => {
      if (menu.current?.open && !menu.current.contains(event.target)) close();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return <details className="studio-piece-actions" ref={menu} onKeyDown={event => {
    if (event.key === "Escape") { close(); menu.current.querySelector("summary").focus(); }
  }}>
    <summary aria-label={"Actions pour "+piece.name} title={"Actions pour "+piece.name}
      onClick={() => { if (!menu.current.open) reset(); }}>
      <span>{docked ? "Réglages de la pièce" : piece.name}</span><ChevronDown size={13}/>
    </summary>
    <div className="studio-piece-menu">
      <form onSubmit={async event => {
        event.preventDefault();
        const next = name.trim();
        if (next && await onSave({...piece,name:next})) close();
      }}>
        <label>Nom de la pièce<input value={name} onChange={event => setName(event.target.value)} maxLength={64} required/></label>
        <button type="submit" disabled={busy || !name.trim() || name.trim() === piece.name}>Renommer</button>
      </form>
      {piece.sketchRole==="text" && <form onSubmit={async event=>{
        event.preventDefault();if(note.trim() && await onSave({...piece,sketchText:note.trim()}))close();
      }}><label>Texte sur le plan<input value={note} maxLength={120} required onChange={e=>setNote(e.target.value)}/></label>
        <button type="submit" disabled={busy || !note.trim() || note.trim()===piece.sketchText}>Appliquer</button></form>}
      {isDrawingClosed(piece) && !piece.paper && <form onSubmit={async event => {
        event.preventDefault();
        if (await onSave({...piece,allowance:numeric(allowance)})) close();
      }}>
        <label>Marge de couture (cm)<input type="number" step=".1" min="0" max="4" required value={allowance}
          onChange={event => setAllowance(event.target.value)}/></label>
        <button type="submit" disabled={busy || numeric(allowance) === (piece.allowance ?? defaultAllowance)}>Appliquer</button>
      </form>}
      {(piece.paper?.fold || piece.paper?.pair) && <form className="studio-develop" onSubmit={async event=>{
        event.preventDefault();if (await onDevelop(hand)) close();
      }}>
        {sided && <label>Côté porté du gabarit d’origine<select required value={hand} onChange={event=>setHand(event.target.value)}>
          <option value="">Choisir le côté…</option><option value="gauche">Gauche</option><option value="droite">Droit</option>
        </select></label>}
        <button type="submit" disabled={busy || (sided && !hand)}><FlipHorizontal2 size={14}/>
          {piece.paper.fold ? "Déplier le gabarit" : "Développer la paire"}</button>
      </form>}
      {["notches","internalLines","sketchGuides"].some(k=>Array.isArray(piece[k]) && piece[k].length>0) && <div className="studio-mark-list">
        {["notches","internalLines","sketchGuides"].map(k=>(Array.isArray(piece[k]) ? piece[k] : []).map((mark,i)=>{
          const label = k === "notches" ? "Cran "+(i+1)+" · bord "+(mark.edge+1) : k==="sketchGuides" ? guideLabel(mark)+" "+(i+1) : markName("internal",i,piece);
          return <div key={k+i}><span>{label}</span>
            <button type="button" disabled={busy} aria-label={"Supprimer "+label} onClick={()=>
              onSave({...piece,[k]:piece[k].filter((_,j)=>i!==j)})}><Trash2 size={13}/></button></div>;
        }))}
      </div>}
      {!docked && <button type="button" className="studio-remove-piece" disabled={busy} onClick={onRemove}><Trash2 size={13}/>Supprimer la pièce</button>}
    </div>
  </details>;
}

export function StudioPattern({project, draft, sewingDirections, edit, selectedPieceId, onSelectPiece, onEdgeSelection, onSplitPiece, onAvatarDrop, tool, onTool, ribbonHost, onMessage,
  sketch, members, multiSelect, onMultiSelect, onTogglePiece, wholePieceRequest, avatarOutline, silhouettePlacement=false,
  settingsHost,objectsVisible,onResumeOnPlan,inspectedSeam=-1,onSelectSeam,frameRequest,selectedFinish,onSelectFinish,onEditFinish,onFinishPoint,onEditCollarContour,mountGuide}) {
  const pieces = project.settings.customPieces ?? empty;
  const seams = project.settings.customSeams ?? empty;
  const constraintColors = useMemo(()=>new Map(sketch ? pieces.filter(p=>!p.sketchRole)
    .map(p=>[p.id,sketchConstraintColors(p)]) : []),[sketch,pieces]);
  const selected = pieces.find(part => part.id === selectedPieceId);
  const editable=piece=>piece && !piece.sketchRole && !isDrawingClosed(piece);
  const owner=editable(selected) ? selected : null;
  const strokes=useMemo(()=>owner ? pieceStrokes(owner) : [],[owner]);
  const [strokeCursor,setStrokeCursor]=useState(null);
  const defaultIndex=strokes.findLastIndex(stroke=>stroke.vertices.length && !stroke.closed);
  const strokeIndex=strokeCursor?.id===owner?.id && strokeCursor ? strokeCursor.index : defaultIndex;
  const stroke=strokes[strokeIndex];
  const open=stroke?.vertices.length && !stroke.closed ? {...stroke,id:owner.id} : null;
  const drawingContour=tool==="draw" || tool==="curve";
  const svg = useRef(null), pending = useRef(null), gesture = useRef(null), live = useRef(project);
  const transferGesture=useRef(null);
  useEffect(()=>()=>transferGesture.current?.abort(),[]);
  live.current = project;
  const [size, setSize] = useState({w: 600, h: 560});
  const [view, setView] = useState(null), [drag, setDrag] = useState(null);
  const [finishMove,setFinishMove]=useState(null);
  const [snapStep, setSnapStep] = useState(0);
  const [cutMode,setCutMode]=useState("trim");
  const [dimensionDraft,setDimensionDraft]=useState(null);
  const [dimensions,setDimensions] = useState(true), [paperTool,setPaperTool] = useState(null);
  const [choice, setChoice] = useState(null), [sewStart, setSewStart] = useState(null);
  const [mountHover,setMountHover]=useState(null),[mountDrag,setMountDrag]=useState(null);
  useEffect(()=>{setMountHover(null);},[mountGuide]);
  const [hoverEdge,setHoverEdge] = useState(null);
  const [lineStart,setLineStart] = useState(null), [cursor,setCursor] = useState(null);
  const [paperDetails,setPaperDetails] = useState(false);
  const [showAvatar,setShowAvatar]=useState(true);
  const [paperFace,setPaperFace]=useState("");
  const silhouetteMenu=useRef(null);
  const faceOfSilhouette=piece=>paperFace || (project.settings.customMounts?.[piece?.id]?.face==="back" ? "back" : "front");
  const silhouetteFace=faceOfSilhouette(selected);
  const [fabricColors,setFabricColors]=useState(()=>Boolean(project.settings.fabric || Object.keys(project.settings.pieceFabrics ?? {}).length));
  const [rectangle, setRectangle] = useState({width:"20",height:"30"});
  const [diameter,setDiameter] = useState("20");
  const [circleUse,setCircleUse] = useState("piece");
  const [arcDraft,setArcDraft] = useState(null), [internalKind,setInternalKind] = useState("line");
  const [curveMode,setCurveMode] = useState("through");
  const arc = open && owner===arcDraft?.source && strokeIndex===arcDraft.strokeIndex ? arcDraft : null;
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [firstConstraint,setFirstConstraint]=useState(null);
  const [transformOpen,setTransformOpen]=useState(false), [modifyPreview,setModifyPreview]=useState(null);
  const constraint=tool.startsWith("constraint-");
  const modifying=modificationTools.includes(tool);
  const inspect=modifying || constraint || ["dimension","trim","split","trash","transform","project-trace"].includes(tool);
  const first = tool === "sew" && pieces.some(p => p.id === sewStart?.pieceId && sewStart.edge < edgeCount(p)) ? sewStart : null;
  const grouped = sketch && tool === "select" && members.length > 1;
  const handle = !selectedFinish && !grouped && (tool === "select" || inspect) && choice?.id === selected?.id && choice
    && exists(selected,choice) ? choice : null;
  const transformPart = transformSubject(handle);
  const targetRef=dimensionRef(transformPart);
  const targetKey=targetRef && dimensionKey(targetRef);
  const activeLink=targetRef && findDimensionLink(project,targetRef);
  const workingLink=tool==="dimension" && targetKey && dimensionDraft?.base===project && dimensionKey(dimensionDraft.target)===targetKey ? dimensionDraft : null;
  const edgeId=handle?.kind==="edge" ? handle.id : first?.pieceId, edgeIndex=handle?.kind==="edge" ? handle.index : first?.edge;
  useEffect(()=>{onEdgeSelection?.(edgeId ? {id:edgeId,index:edgeIndex} : null);},[edgeId,edgeIndex,onEdgeSelection]);
  const toolSource=paperTool?.part && pieces.find(p=>p.id===paperTool.part.id);
  const uid = useId().replace(/:/g, "");
  const placementKey = JSON.stringify(pieces.map(p => [p.id,p.sheetOrigin]));
  // Keep the paper origins fixed while editing a point. Only adding/removing a
  // piece repacks the initial layout. Each hand-drawn piece keeps its own origin.
  const layout = useMemo(() => arrange(pieces), [placementKey]);
  const creation=useSketchCreate(tool,createOnSheet);
  const currentCommand=paperTool?.mode ?? (tool==="curve" ? "curve-"+curveMode : tool==="internal" ? "internal-"+internalKind
    : tool==="circle" && circleUse==="internal" ? "circle-mark" : tool);
  function finishStroke() {
    if(owner)setStrokeCursor({id:owner.id,index:null});
    setCursor(null);setArcDraft(null);setError("");
    svg.current?.focus({preventScroll:true});
  }
  async function escapeCommand() {
    if(workingLink){setDimensionDraft(null);setError("");return;}
    if(drawingContour){finishStroke();return;}
    if(creation.active && (owner || creation.started)){
      if(creation.canFinish){
        if(await creation.finish())setStrokeCursor(previous=>previous && {...previous,index:null});
        svg.current?.focus({preventScroll:true});
      }else{creation.cancel();finishStroke();}
      return;
    }
    if(tool==="internal" && lineStart){setLineStart(null);setCursor(null);setError("");return;}
    command("select");
  }
  function command(id) {
    if(busy || pending.current)return;
    if(tool!==id && !view)setView(camera);
    creation.cancel();setDimensionDraft(null);
    setError("");setFirstConstraint(null);setLineStart(null);setArcDraft(null);setCursor(null);
    if(id==="split-piece"){
      if(!isDrawingClosed(selected) || selected.sketchRole || selected.sketchEditing){setError("Sélectionne une pièce fermée et validée à couper.");return;}
      setPaperTool(null);onSplitPiece?.(selected);return;
    }
    if(id==="mirror-piece"){setPaperTool(null);duplicateMirror();return;}
    if(id==="measure" || id==="mirror"){
      onTool("select");
      if(paperTool?.mode!==id)beginPaperTool(id);
    }else{
      setPaperTool(null);
      if(id==="curve-bezier" || id==="curve-through"){setCurveMode(id.slice(6));onTool("curve");}
      else if(id.startsWith("internal-")){setInternalKind(id.slice(9));onTool("internal");}
      else if(id==="circle-mark" || id==="circle"){setCircleUse(id==="circle-mark"?"internal":"piece");onTool("circle");}
      else {
        if(id==="dimension")setDimensions(true);
        if(id==="transform" && selected)setTransformOpen(true);
        if(id!=="transform")setTransformOpen(false);
        onTool(id);
      }
    }
    svg.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(!sketch || !ribbonHost)return;
    function shortcut(e) {
      if(e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector("dialog[open]") ||
        e.target.closest?.('[role="menu"]') || e.key!=="Escape" && e.target.closest?.('input,textarea,select,[contenteditable=true]'))return;
      if(e.key==="Escape"){
        e.preventDefault();escapeCommand();return;
      }
      const id=sketchShortcuts[e.key.toLowerCase()];
      if(id){e.preventDefault();command(id);}
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  });
  function newDraft(base,origin) {
    if(pieces.length>=24)throw new Error("Le dessin contient déjà 24 éléments.");
    let n=1;
    while(pieces.some(p=>p.name===base+" "+n))n++;
    return {id:newPieceId(),name:base+" "+n,quantity:1,closed:false,vertices:[],curves:{},sheetOrigin:origin};
  }
  async function storeStroke(previous,result) {
    const next={...result.piece,sketchEditing:true};
    if((!previous.sketchEditing || previous!==result.piece) && !await save(previous,next,false))return false;
    setStrokeCursor({id:next.id,index:result.strokeIndex});
    onSelectPiece(next.id);setChoice(null);setCursor(null);setArcDraft(null);setError("");
    return true;
  }
  async function createOnSheet(shape) {
    if(pending.current)return false;
    try {
      const piece=owner ?? newDraft(shape.name,shape.sheetOrigin);
      const emptyDrawing=owner && !drawingControlPoints(owner).length;
      const origin=emptyDrawing ? shape.sheetOrigin : layout.layouts.get(piece.id) ?? piece.sheetOrigin;
      const target=emptyDrawing ? {...piece,sheetOrigin:origin} : piece;
      const toLocal=p=>p.map((v,k)=>Number((shape.sheetOrigin[k]-origin[k]+v).toFixed(8)));
      const vertices=shape.vertices.map(toLocal);
      const curves=Object.fromEntries(Object.entries(shape.curves ?? {}).map(([i,c])=>[i,mapCurveControl(c,toLocal)]));
      let ok;
      if(shape.sketchRole && !owner){
        const guide={...piece,...shape,id:piece.id,name:piece.name};
        ok=await save(piece,guide,true);
        if(ok)onSelectPiece(guide.id);
      }else if(shape.sketchRole){
        const guide={sketchRole:shape.sketchRole,closed:false,vertices,curves,...(shape.sketchText && {sketchText:shape.sketchText})};
        if(!(await save(piece,{...target,sketchEditing:true,sketchGuides:[...(piece.sketchGuides ?? []),guide]},true)))return false;
        onSelectPiece(piece.id);ok=true;
      }else{
        const result=appendPieceStroke(target,{vertices,curves,closed:shape.closed});
        ok=await storeStroke(piece,result);
      }
      if(ok){
        const box=bounds(shape.vertices.map(p=>p.map((v,k)=>v+shape.sheetOrigin[k])));
        const outside=box.x+box.w<x || box.x>x+width || box.y+box.h<y || box.y>y+height;
        setView(outside ? fit(box) : camera);setChoice(null);setError("");
      }
      return ok;
    } catch(reason){setError(reason.message);return false;}
  }
  function updatePaperTool(patch) { setPaperTool(old=>old && {...old,...patch}); }
  function beginPaperTool(mode) {
    setError("");
    if (paperTool?.mode===mode) {setPaperTool(null); return;}
    const part=mode==="mirror" && selectionTrace(selected,transformPart) ? transformPart : null;
    setPaperTool({mode,part,points:[],cursor:null,axis:"points",destination:part?.kind==="internal" ? "internal" : selected?.sketchEditing ? "draft" : "detached"});
    svg.current?.focus({preventScroll:true});
  }
  useEffect(()=>{setPaperTool(null);setFirstConstraint(null);},[wholePieceRequest,project,sketch]);
  const drawingBounds = useMemo(() => {
    if (!pieces.length) return layout.box;
    const points = [];
    for (const piece of pieces) {
      const o = layout.layouts.get(piece.id);
      for (const p of drawingControlPoints(piece)) points.push([o[0]+p[0], o[1]+p[1]]);
    }
    return points.length ? bounds(points) : layout.box;
  }, [pieces, layout]);
  const highlights=useMemo(()=>relatedFinishMarks(pieces,selectedFinish),[pieces,selectedFinish]);
  const finishGroups=useMemo(()=>visibleFinishCuts(draft,layout.layouts,selectedFinish,drawingBounds),[draft,layout,selectedFinish,drawingBounds]);
  const activeFinishGroup=finishGroups.find(({ref})=>ref.pieceId===selectedFinish?.pieceId && ref.finishId===selectedFinish.finishId);
  const cuts=activeFinishGroup?.cuts ?? [];
  const inkBounds=useMemo(()=>{
    if(!finishGroups.length)return drawingBounds;
    const b=drawingBounds, points=[[b.x,b.y],[b.x+b.w,b.y+b.h]];
    for(const {cuts} of finishGroups)for(const {box,origin:[x,y]} of cuts)points.push([box.x+x,box.y+y],[box.x+x+box.w,box.y+y+box.h]);
    return bounds(points);
  },[drawingBounds,finishGroups]);
  const finishInteraction=Boolean(!onFinishPoint && onSelectFinish && tool==="select" && !paperTool && !multiSelect && !busy);
  const chosenFinish=selected?.finishes?.find(f=>selected.id===selectedFinish?.pieceId && f.id===selectedFinish.finishId);
  function retouchCollar(contourEdits) {
    if(chosenFinish?.type!=="collar")return;
    return save(selected,{...selected,finishes:selected.finishes.map(f=>f===chosenFinish ? {...f,contourEdits} : f)});
  }
  function chooseFinish(pieceId,id){
    setChoice(null);setError("");onSelectFinish(pieceId,id);
  }
  function beginFinishDrag(event,hostId,mark,ref){
    if(ref.pieceId!==selectedFinish?.pieceId || ref.finishId!==selectedFinish?.finishId ||
      !["pocket","button","buttonhole","fly"].includes(mark.type))return false;
    const toPaper=svg.current.getScreenCTM().inverse();
    gesture.current={pointer:event.pointerId,capture:event.currentTarget,part:{kind:"finish"},world:worldPoint(event,toPaper,false),
      toPaper,project,piece:selected,finishId:ref.finishId,hostId,markId:mark.id,moved:false};
    setError("");event.currentTarget.setPointerCapture(event.pointerId);
    return true;
  }
  function fit(box) {
    return {x: box.x + box.w/2, y: box.y + box.h/2,
      unit: Math.max((Math.max(28, box.w) + 16)/size.w, (Math.max(32, box.h) + 16)/size.h)};
  }
  const pendingFrame=useRef(null);
  const frameKey=selectedFinish ? selectedFinish.pieceId+":"+selectedFinish.finishId : null;
  function framePattern(){
    if(!selectedFinish){setView(fit(inkBounds));return;}
    const points=[];
    for(const paper of draft?.pieces ?? []){
      const origin=layout.layouts.get(paper.id);
      if(!origin)continue;
      for(const mark of paper.finishMarks ?? []){
        if(!highlights.get(paper.id)?.has(mark.id))continue;
        for(const path of mark.paths)for(const [x,y] of path.points)points.push([x+origin[0],y+origin[1]]);
      }
    }
    for(const {cut,origin} of cuts)for(const [x,y] of cut.points)points.push([x+origin[0],y+origin[1]]);
    if(!points.length){pendingFrame.current=frameKey;return;}
    pendingFrame.current=null;
    const area=bounds(points), next=fit(area);
    if(mountGuide?.type==="collar"){
      // On a tall sheet keep the body below the neckline in view too.
      const margin=Math.max(0,(next.unit*size.h-area.h)/2);
      next.y+=Math.max(0,margin-next.unit*size.h*.12);
    }
    setView(next);
  }
  useLayoutEffect(()=>{
    if(!pendingFrame.current)return;
    if(pendingFrame.current!==frameKey)pendingFrame.current=null;
    else if(draft?.pieces?.length)framePattern();
  },[draft,frameKey]);
  // Frame the assembled neckline with its cut parts once. Further changes
  // must leave the user's pan/zoom alone while they trace a new edge.
  const framedMount=useRef(null);
  const beforeMount=useRef(null);
  useLayoutEffect(()=>{
    if(mountGuide && !beforeMount.current)beforeMount.current={view};
    if(!mountGuide && beforeMount.current){
      setView(beforeMount.current.view);beforeMount.current=null;
    }
  },[!!mountGuide]);
  useLayoutEffect(()=>{
    if(!mountGuide){framedMount.current=null;return;}
    if(!frameKey || !draft || framedMount.current===frameKey || mountGuide.type!=="collar" || !cuts.length)return;
    framedMount.current=frameKey;
    framePattern();
  },[mountGuide,frameKey,draft,cuts.length]);
  function boundsWithAvatar(box=inkBounds){
    const a=avatarOutline, left=silhouetteFace==="back" ? 2*avatarCentreX-a.x-a.width : a.x;
    const {x,y,w,h}=box;
    return bounds([[x,y],[x+w,y+h],[left,a.y],[left+a.width,a.y+a.height]]);
  }
  function frameSilhouette(){
    setShowAvatar(true);setView(fit(boundsWithAvatar()));
    silhouetteMenu.current.open=false;
  }
  const includeAvatar = silhouettePlacement && showAvatar && avatarOutline && tool==="select" && pieces.some(isDrawingClosed);
  const camera = view ?? fit(includeAvatar ? boundsWithAvatar(inkBounds) : inkBounds);
  const priorCamera=useRef(null);
  const previewMode=Boolean(onFinishPoint);
  useLayoutEffect(()=>{
    if((previewMode || selectedFinish) && !view)setView(priorCamera.current ?? camera);
    if(!previewMode && !selectedFinish)priorCamera.current=camera;
  },[previewMode,frameKey,camera.x,camera.y,camera.unit,view]);
  const {unit} = camera, width = size.w*unit, height = size.h*unit;
  const x = camera.x-width/2, y = camera.y-height/2;
  const joins = new Map();
  seams.forEach((s, i) => { for (const end of [s.a,s.b]) joins.set(endpoint(end.pieceId,end.edge), i); });
  const selectedJoin = handle?.kind === "edge" && seams[joins.get(endpoint(selected.id,handle.index))];
  const resolvedJoin = selectedJoin && (sewingDirections?.find(s => [s.a,s.b].some(ref=>
    ref.pieceId===selected.id && ref.edge===handle.index)) ?? selectedJoin);
  const hoveredJoin = tool === "sew" && hoverEdge && seams[joins.get(endpoint(hoverEdge.pieceId,hoverEdge.edge))];
  const compared = hoveredJoin ? [hoveredJoin.a,hoveredJoin.b]
    : first && hoverEdge && endpoint(first.pieceId,first.edge) !== endpoint(hoverEdge.pieceId,hoverEdge.edge)
      ? [first,hoverEdge] : null;
  const comparison = compared?.map(ref => {
    const piece = pieces.find(p=>p.id === ref.pieceId);
    if (!piece || ref.edge >= edgeCount(piece)) return null;
    const point = curveMiddle(piece,ref.edge), origin = layout.layouts.get(piece.id);
    return {point:point.map((n,k)=>n+origin[k]), length:measureDrawingEdge(piece,ref.edge).length};
  });
  const comparedLengths = comparison?.every(Boolean) && comparison;

  // The tool options and selection inspector change the sheet's available height.
  // Read its new size before paint so the visible edge and its hit target agree.
  useLayoutEffect(()=>{
    const {width:w,height:h}=svg.current.getBoundingClientRect();
    if(w && h)setSize(prior=>prior.w===w && prior.h===h ? prior : {w,h});
  },[tool,paperTool?.mode,handle?.kind,ribbonHost]);
  useEffect(() => {
    const el = svg.current;
    function resize() {
      const {width:w, height:h} = el.getBoundingClientRect();
      if (w && h) setSize({w,h});
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => { observer.disconnect(); pending.current?.abort(); };
  }, []);
  useEffect(() => {
    if(!inspect && tool!=="select")setChoice(null);
    setFinishMove(null);setMountDrag(null);
    setFirstConstraint(null);setSewStart(null); setHoverEdge(null); setLineStart(null); setCursor(null); setDrag(null); setError("");
    gesture.current = null;
    setArcDraft(null);
  }, [tool]);

  useEffect(() => { setChoice(null);setSewStart(null);setHoverEdge(null);setDimensionDraft(null); }, [wholePieceRequest]);
  useEffect(()=>{
    if(!frameRequest?.ids?.length)return;
    const points=pieces.filter(p=>frameRequest.ids.includes(p.id)).flatMap(p=>{
      const origin=layout.layouts.get(p.id);
      return drawingControlPoints(p).map(v=>[v[0]+origin[0],v[1]+origin[1]]);
    });
    if(points.length)setView(fit(bounds(points)));
    svg.current?.focus({preventScroll:true});
  },[frameRequest]);

  function worldPoint(event, transform = svg.current.getScreenCTM().inverse(), snap = Boolean(sketch && snapStep && tool!=="select")) {
    const point = svg.current.createSVGPoint();
    point.x = event.clientX; point.y = event.clientY;
    const mapped = point.matrixTransform(transform);
    return [mapped.x, mapped.y].map(v=>snap && !event.altKey ? Math.round(v/snapStep)*snapStep : v);
  }
  function select(id, part = null) {
    if(inspect && part){pickGeometry(pieces.find(p=>p.id===id),part);return;}
    if (paperTool && part) {
      const piece=pieces.find(p=>p.id===id);
      if (paperTool.mode==="mirror" && (!toolSource || paperTool.axis==="edge")) {
        markPaperTool({altKey:true},piece,part,null);
      } else {
        const p=partPoint(piece,part), origin=layout.layouts.get(id);
        if (p && origin) placePaperPoint(p.map((v,k)=>v+origin[k]));
      }
      return;
    }
    if (!(grouped && part?.kind==="body" && members.includes(id))) onSelectPiece(id);
    setChoice(part);
    setError("");
  }
  useEffect(() => {
    const el = svg.current;
    function zoomAtPointer(event) {
      if (!event.ctrlKey && !event.metaKey || gesture.current) return;
      event.preventDefault();
      const pivot = worldPoint(event,undefined,false);
      const factor = Math.exp(Math.max(-1,Math.min(1,event.deltaY*(event.deltaMode===1 ? .055 : .008))));
      setView(previous=>{
        const from = previous ?? camera;
        const nextUnit = Math.max(.016,Math.min(5,from.unit*factor));
        return {unit:nextUnit,x:pivot[0]+(from.x-pivot[0])*nextUnit/from.unit,y:pivot[1]+(from.y-pivot[1])*nextUnit/from.unit};
      });
    }
    el.addEventListener("wheel",zoomAtPointer,{passive:false});
    return ()=>el.removeEventListener("wheel",zoomAtPointer);
  },[camera.x,camera.y,unit]);
  async function commit(candidate, validate = true, development = null) {
    if (pending.current) return false;
    setError("");
    try {candidate=resolveDimensionLinks(project,candidate);}
    catch(reason){setError(reason.message);return false;}
    if (validate) {
      const controller = new AbortController();
      pending.current = controller;
      setBusy(true);
      try {
        if (development) {
          const developed=await api("drawing/develop-piece","POST",{project:candidate,...development},{signal:controller.signal});
          candidate=resolveDimensionLinks(candidate,developed);
          if(candidate!==developed)await api("pattern","POST",candidate,{signal:controller.signal});
        } else await api("pattern", "POST", candidate, {signal: controller.signal});
        if (controller.signal.aborted) return false;
        if (live.current !== project) { setError("Le patron a changé. Reprends le point sur le tracé actuel."); return false; }
      } catch (e) {
        if (!controller.signal.aborted) setError(e.message);
        return false;
      } finally {
        pending.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    edit(old => old === project ? candidate : old);
    return true;
  }
  function save(previous, next, validate = isDrawingClosed(next)) {
    return commit(drawingProject(project, previous, next),validate);
  }
  async function removeSelection(part) {
    if (!part || busy || pending.current) return;
    const piece = pieces.find(p=>p.id===part.id);
    if (!exists(piece,part)) return;
    try {
      if (grouped) {
        const remaining = pieces.filter(p=>!members.includes(p.id));
        const next = pieces.filter(p=>members.includes(p.id)).reduce((state,p)=>drawingProject(state,p,null),project);
        if (await commit(next)) {
          select(remaining[0]?.id ?? "");setChoice(null);setSewStart(null);
          onMessage?.(members.length+" pièces supprimées.");svg.current?.focus({preventScroll:true});
        }
        return;
      }
      const segment=draftPart(piece,part);
      if(segment){
        const next=removeDraftPart(piece,segment);
        if(await save(piece,next,false)){setChoice(null);finishStroke();onSelectPiece(piece.id);}
        return;
      }
      const target=piece.sketchRole && ["edge","vertex"].includes(part.kind) ? {id:piece.id,kind:"body"} : part;
      const candidate = removePatternSelection(project,target,layout.layouts.get(piece.id));
      if (!await commit(candidate)) return;
      const after = candidate.settings.customPieces.find(p=>p.id===piece.id);
      const i = pieces.indexOf(piece);
      select(after?.id ?? pieces[i+1]?.id ?? pieces[i-1]?.id ?? "");
      setSewStart(null);
      const lost = seams.length-(candidate.settings.customSeams?.length ?? 0);
      const summary = !after ? "« "+piece.name+" » supprimée." : isDrawingClosed(piece) && !isDrawingClosed(after)
        ? "Contour ouvert. Tu peux reprendre le tracé." : "Sélection supprimée.";
      onMessage?.(summary+(lost ? " "+lost+(lost===1 ? " couture retirée." : " coutures retirées.") : ""));
      svg.current?.focus({preventScroll:true});
    } catch (reason) { setError(reason.message); }
  }
  function moved(piece, part, xy) {
    const target=draftPart(piece,part);
    if(target)return moveDraftHandle(piece,target,xy);
    if (part.kind === "control") return moveDrawingHandle(piece,part.index,part.slot ?? 0,xy);
    if (["internalControl","internalVertex","internal"].includes(part.kind)) {
      const internalLines = piece.internalLines.map((line,i)=>{
        if (i !== part.index) return line;
        if (part.kind === "internalControl") return line.map((p,j)=>j===part.slot+1 ? xy : p);
        if (part.kind === "internalVertex") {
          const at = part.slot===0 ? 0 : line.length-1, delta = xy.map((v,k)=>v-line[at][k]);
          return line.map((p,j)=>j===at ? xy : line.length===4 && Math.abs(j-at)===1 ? p.map((v,k)=>v+delta[k]) : p);
        }
        if (line.center) return {...line,center:xy};
        return line.map(p=>p.map((v,k)=>round(v+xy[k]-line[0][k])));
      });
      return constrainSketchDrag(piece,{...piece,internalLines},part);
    }
    return moveDrawingVertex(piece,part.index,xy);
  }
  function drop(piece, part, xy) {
    if (!validXY(xy)) { setError("Les coordonnées de la pièce vont de −250 à 250 cm."); return; }
    try {save(piece,moved(piece,part,xy.map(round)),true);}catch(reason){setError(reason.message);}
  }
  function registration(piece,origin,grabbed,face) {
    if(!silhouettePlacement || !showAvatar || !avatarOutline || !isDrawingClosed(piece) || piece.sketchRole)return null;
    const seam=draft?.pieces.find(p=>p.id===piece.id)?.seam ?? piece.vertices;
    return paperPlacementAnchor(seam,origin,grabbed,point=>avatarOutline.contains(point,face));
  }
  function moveOnSheet(piece,origin,grabbed,overSheet=true) {
    // Pin the neighbouring origins as well, so moving a single panel on the
    // cutting table never repacks the other panels or alters their paper.
    const from = layout.layouts.get(piece.id);
    const ids = grouped && members.includes(piece.id) ? members : [piece.id];
    const face=faceOfSilhouette(piece);
    const placements={};
    const customPieces=pieces.map(p=>{
      const start = layout.layouts.get(p.id);
      if(!ids.includes(p.id))return {...p,sheetOrigin:start};
      const sheetOrigin=start.map((v,k)=>round(v+origin[k]-from[k]));
      const aim=overSheet && registration(p,sheetOrigin,p.id===piece.id ? grabbed : null,face);
      if(aim){
        const mount=avatarOutline.mountAt(p.id,aim.point,face,aim.anchor);
        if(mount)placements[p.id]={...project.settings.customMounts?.[p.id],...mount};
      }
      return {...p,sheetOrigin};
    });
    const placed=Object.keys(placements).length>0;
    edit(old => old===project ? {...old,settings:{...old.settings,customPieces,
      ...(placed && {customMounts:{...old.settings.customMounts,...placements}})}} : old);
    if(placed)onMessage?.("Placement 3D mis à jour sur le mannequin.");
  }

  function saveTransform(piece) {
    const next = drawingProject(project,selected,piece);
    next.settings.customPieces = next.settings.customPieces.map(p=>p.sheetOrigin ? p : {...p,sheetOrigin:layout.layouts.get(p.id)});
    return commit(next);
  }
  async function saveMirrorCopy(mirrored,matrix) {
    const result = mirrorSketchCopy(project,mirrored,transformPart,matrix,layout.layouts,fabricOf);
    if (!await commit(result.project)) return false;
    onSelectPiece(result.selection.id,result.pieceIds);
    setChoice(result.selection);
    onMultiSelect(false);
    setView(null);
    onMessage?.("Copie symétrique créée.");
    return true;
  }
  function pointOnPlan(event,world) {
    if (event.altKey) return world;
    let best=null, nearest=8*unit;
    for (const piece of pieces) {
      const origin=layout.layouts.get(piece.id);
      const ends=(piece.internalLines ?? []).flatMap(line=>Array.isArray(line) && line.length ? [line[0],line.at(-1)] : line?.center ? [line.center] : []);
      for (const p of [...piece.vertices,...(piece.sketchStrokes ?? []).flatMap(s=>s.vertices),...(piece.sketchGuides ?? []).flatMap(g=>g.vertices),...ends]) {
        if (!Array.isArray(p)) continue;
        const x=p[0]+origin[0],y=p[1]+origin[1], distance=Math.hypot(x-world[0],y-world[1]);
        if (distance<nearest) {nearest=distance;best=[x,y];}
      }
    }
    return best ?? world.map(v=>snapStep ? round(Math.round(v/snapStep)*snapStep) : round(v));
  }
  function markPaperTool(event,piece,part,world) {
    setError("");svg.current?.focus({preventScroll:true});
    const source=transformSubject(part), trace=selectionTrace(piece,source);
    if (paperTool.mode==="mirror" && !toolSource) {
      if (!trace) {setError("Sélectionne un bord du contour ou une ligne interne.");return;}
      onSelectPiece(piece.id);setChoice(source);onMultiSelect(false);
      updatePaperTool({part:source,destination:source.kind==="internal" ? "internal" : piece.sketchEditing ? "draft" : "detached"});
      return;
    }
    if (paperTool.mode==="mirror" && paperTool.axis==="edge") {
      if (!Array.isArray(trace) || trace.length!==2) {setError("Choisis un bord droit ou une ligne interne droite pour l’axe.");return;}
      const origin=layout.layouts.get(piece.id);
      updatePaperTool({points:trace.map(p=>p.map((v,k)=>v+origin[k])),cursor:null});return;
    }
    placePaperPoint(pointOnPlan(event,world));
  }
  function placePaperPoint(p) {
    setError("");
    const [a,b]=paperTool.points;
    const single=paperTool.mode==="mirror" && ["vertical","horizontal"].includes(paperTool.axis);
    if (!single && a && !b && Math.hypot(p[0]-a[0],p[1]-a[1])<.01) {setError("Écarte les deux points d’au moins 0,01 cm.");return;}
    updatePaperTool({points:!single && a && !b ? [a,p] : [p],cursor:null});
  }
  async function applyTraceMirror() {
    const axis=axisFor(paperTool.axis,paperTool.points), origin=layout.layouts.get(toolSource?.id);
    if (!axis || !origin) return;
    const matrix=mirrorThrough(...axis.map(p=>p.map((v,k)=>v-origin[k])));
    try {
      if (paperTool.destination==="replace") {
        const transformed=transformSelection(toolSource,paperTool.part,matrix);
        if (!await save(toolSource,transformed,true)) return;
      } else {
        const result=mirrorTraceCopy(project,toolSource,paperTool.part,matrix,paperTool.destination,layout.layouts);
        if (!await commit(result.project)) return;
        onSelectPiece(result.selection.id,result.pieceIds);setChoice(result.selection);setView(null);
      }
      setPaperTool(null);onMessage?.("Symétrie du tracé appliquée.");
    } catch (reason) {setError(reason.message);}
  }
  function sew(pieceId, edge) {
    if (busy) return;
    if (joins.has(endpoint(pieceId,edge))) {
      if(!first){setError("");onSelectSeam?.(seams[joins.get(endpoint(pieceId,edge))]);}
      else setError("Ce bord a déjà une couture. Choisis un bord libre.");
      return;
    }
    select(pieceId);
    if (!first) { setSewStart({pieceId, edge}); return; }
    if (first.pieceId === pieceId && first.edge === edge) { setSewStart(null); return; }
    if (seams.length >= 128) { setError("Le patron contient déjà 128 coutures."); return; }
    const a = first, b = {pieceId,edge};
    edit(old => {
      const existing = old.settings.customSeams ?? [];
      if (existing.some(s => [s.a,s.b].some(end => [a,b].some(target => end.pieceId===target.pieceId && end.edge===target.edge)))) return old;
      return {...old, settings: {...old.settings, customSeams: [...existing,{a,b}]}};
    });
    setSewStart(null);
    onSelectSeam?.({a,b});
    onMessage?.("Couture ajoutée.");
  }
  function strokePoint(piece,world,local){
    const origin=layout.layouts.get(piece.id) ?? piece.sheetOrigin;
    const point=local ? world : world.map((v,k)=>v-origin[k]);
    // Keep an existing anchor exact, including submillimetre points on imported curves.
    return pieceStrokes(piece).flatMap(s=>s.vertices).find(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<.00001)
      ?? (local ? point : point.map(round));
  }
  async function addPoint(world, local = false) {
    if(pending.current)return;
    try {
      const piece=owner ?? newDraft("Pièce",local ? [0,0] : world.map(round));
      const start=owner && !local && !drawingControlPoints(owner).length ? world.map(round) : null;
      const xy=start ? world.map((v,k)=>round(v-start[k])) : strokePoint(piece,world,local);
      const result=addStrokePoint(start ? {...piece,sheetOrigin:start} : piece,open ? strokeIndex : null,xy);
      if(await storeStroke(piece,result))setView(camera);
    }catch(reason){setError(reason.message);}
  }
  async function closeCurrentStroke() {
    if(!open || pending.current)return;
    try {await storeStroke(owner,closeStroke(owner,strokeIndex));}
    catch(reason){setError(reason.message);}
  }
  async function validatePiece() {
    if(!owner || busy || pending.current)return;
    if(arc || creation.started || lineStart){
      setError("Termine le tracé en cours ou utilise Échap avant de valider la pièce.");return;
    }
    try {
      const next=finishSketchPiece(owner);
      if(!await save(owner,next,true))return;
      setStrokeCursor(null);setCursor(null);setArcDraft(null);onSelectPiece(next.id);setChoice(null);
      onMessage?.("« "+next.name+" » validée.");
      svg.current?.focus({preventScroll:true});
    }catch(reason){setError(reason.message);}
  }
  async function removeDraftTrace(index,guide) {
    if(!owner || pending.current)return;
    try {
      const next=guide ? {...owner,sketchGuides:owner.sketchGuides.filter((_,i)=>i!==index)} : removePieceStroke(owner,index);
      if(await save(owner,next,false))finishStroke();
    }catch(reason){setError(reason.message);}
  }
  async function insertShape(at) {
    if (pending.current) return;
    const circle = tool === "circle", name = circle ? "Cercle" : "Rectangle";
    let outline, radius = 0;
    if (circle) {
      try { outline = circleOutline(numeric(diameter)); }
      catch (reason) { setError(reason.message); return; }
      radius = numeric(diameter)/2;
    } else {
      const w = numeric(rectangle.width), h = numeric(rectangle.height);
      if (![w,h].every(n=>Number.isFinite(n) && n >= .5 && n <= 250)) {
        setError("La largeur et la hauteur doivent être comprises entre 0,5 et 250 cm."); return;
      }
      outline = {vertices:[[0,0],[w,0],[w,h],[0,h]], curves:{}};
    }
    const origin=at ?? (owner ? layout.layouts.get(owner.id) : pieces.length ? [inkBounds.x+inkBounds.w+8+radius,inkBounds.y+radius] : [radius,radius]);
    await createOnSheet({name,closed:true,sheetOrigin:origin.map(round),...outline});
  }
  async function markCircle(piece,center) {
    if (!piece || !isDrawingClosed(piece) && piece!==owner) {setError("Place le centre dans une pièce du patron.");return;}
    const size = numeric(diameter);
    if (!Number.isFinite(size) || size < .1 || size > 250) {setError("Le diamètre du cercle interne va de 0,1 à 250 cm.");return;}
    const mark = {type:"circle",center:center.map(round),diameter:size};
    if (await save(piece,{...piece,internalLines:[...(piece.internalLines ?? []),mark]})) {
      select(piece.id);setPaperDetails(true);onMessage?.("Cercle interne ajouté sur le patron.");
    }
  }
  async function duplicateMirror() {
    try {
      const result=mirrorWholePanel(project,selected?.id,fabricOf);
      if (!await commit(result.project)) return;
      select(result.pieceId);setView(null);onTool("select");
      onMessage?.("Pièce miroir ajoutée au patron.");
    } catch (error) {setError(error.message);}
  }
  async function divide(fraction, reverse) {
    try {
      const next = splitPatternEdge(project,selected.id,handle.index,fraction,resolvedJoin?.reverse ?? reverse);
      if (await commit(next)) {
        setChoice(null); onMessage?.("Division enregistrée sur le patron.");
      }
    } catch (reason) { setError(reason.message); }
  }
  async function develop(hand) {
    if (!await commit(project,true,{pieceId:selected.id,hand:hand || undefined})) return false;
    setChoice(null);setView(null);setPaperDetails(true);
    onMessage?.(selected.paper.fold ? "Gabarit déplié à sa largeur entière." : "Les deux côtés peuvent être placés et cousus indépendamment.");
    return true;
  }
  async function notch(fraction) {
    const notches = selected.notches ?? [], edge = handle.index;
    if (notches.some(n=>n.edge === edge && Math.abs(n.fraction-fraction)<1e-5)) {
      setError("Un cran existe déjà à cet endroit.");return;
    }
    if (await save(selected,{...selected,notches:[...notches,{edge,fraction}]})) {
      setPaperDetails(true); onMessage?.("Cran ajouté sur le patron.");
    }
  }
  async function internalLine(piece,world,local=false) {
    // Handles describe tangents; their endpoints may be outside the panel.
    if (lineStart?.end) piece = pieces.find(part=>part.id===lineStart.id);
    if (!piece || !isDrawingClosed(piece) && piece!==owner || (lineStart && piece.id !== lineStart.id)) {setError("Place les deux points dans la même pièce.");return;}
    const origin = layout.layouts.get(piece.id), xy = local ? world : world.map((v,i)=>round(v-origin[i]));
    if (!lineStart) {select(piece.id);setLineStart({id:piece.id,xy});setCursor(null);return;}
    if (internalKind !== "line" && !lineStart.end) {
      if (Math.hypot(...xy.map((v,k)=>v-lineStart.xy[k])) < .05) {setError("Écarte les deux extrémités de la courbe.");return;}
      setLineStart({...lineStart,end:xy});setCursor(null);setError("");return;
    }
    if (internalKind === "bezier" && !lineStart.first) {
      setLineStart({...lineStart,first:xy});setCursor(null);setError("");return;
    }
    const line = lineStart.first ? [lineStart.xy,lineStart.first,xy,lineStart.end]
      : lineStart.end ? [lineStart.xy,curveThrough(lineStart.xy,lineStart.end,xy),lineStart.end] : [lineStart.xy,xy];
    if (await save(piece,{...piece,internalLines:[...(piece.internalLines ?? []),line]})) {
      setLineStart(null);setCursor(null);setPaperDetails(true);onMessage?.("Ligne interne ajoutée sur le patron.");
    }
  }
  async function addCurve(world, local = false, close = false) {
    if (!open?.vertices.length) { await addPoint(world,local); return; }
    const xy=strokePoint(owner,world,local);
    const start=open.vertices.at(-1), end=close ? open.vertices[0] : xy;
    if(!validXY(xy)){setError("Les coordonnées de la pièce vont de −250 à 250 cm.");return;}
    if(!arc){
      if(Math.hypot(end[0]-start[0],end[1]-start[1])<.05){setError("Écarte les deux extrémités de la courbe.");return;}
      setArcDraft({source:owner,strokeIndex,end,close});setCursor(null);setError("");return;
    }
    if(curveMode==="bezier" && !arc.first){
      setArcDraft({...arc,first:xy});setCursor(null);setError("");return;
    }
    const control=curveMode==="bezier" ? [arc.first,xy] : curveThrough(start,arc.end,xy);
    try {
      const result=arc.close ? closeStroke(owner,strokeIndex,control) : addStrokePoint(owner,strokeIndex,arc.end,control);
      await storeStroke(owner,result);
    }catch(reason){setError(reason.message);}
  }
  function changeCurve() {
    const i = handle.index, [a, c, b] = edgeOf(selected,i);
    const curves = {...selected.curves};
    if (c) delete curves[i];
    else {
      const dx = b[0]-a[0], dy = b[1]-a[1], offset = Math.min(.20,3/Math.max(.01,Math.hypot(dx,dy)));
      curves[i] = [round((a[0]+b[0])/2-dy*offset),round((a[1]+b[1])/2+dx*offset)];
    }
    save(selected,{...selected,curves});
  }
  function convertToCubic() {
    const i = handle.index;
    if (handle.kind === "edge") {
      const [a,c,b] = edgeOf(selected,i);
      save(selected,{...selected,curves:{...selected.curves,[i]:asCubic(a,c,b)}});
    } else {
      const internalLines = selected.internalLines.map((line,k)=>k===i
        ? [line[0],...asCubic(line[0],line.length===3 ? line[1] : null,line.at(-1)),line.at(-1)] : line);
      save(selected,{...selected,internalLines});
    }
  }
  function partPoint(piece,part) {
    if (!piece || !part) return null;
    const {index,slot=0} = part;
    if(draftKinds.includes(part.kind)){
      const stroke=draftPartStroke(piece,part);
      if(part.kind==="draftVertex")return stroke?.vertices[index];
      if(part.kind==="draftControl")return curveControls(stroke?.curves?.[index])[slot];
      return null;
    }
    if (part.kind === "vertex") return piece.vertices[index];
    if (part.kind === "control") return curveControls(piece.curves?.[index])[slot];
    const line = piece.internalLines?.[index];
    if (part.kind === "internalVertex") return slot===0 ? line[0] : line.at(-1);
    if (part.kind === "internalControl") return line?.[slot+1];
    if (part.kind === "internal") return line?.center ?? line?.[0];
    return null;
  }
  function changeDimensionDraft(patch) {
    setError("");setDimensionDraft(current=>current && {...current,...patch});
  }
  function addDimensionSource(ref) {
    if(!workingLink || !ref)return;
    const key=dimensionKey(ref);
    if(key===targetKey){setError("Choisis un autre tracé comme référence.");return;}
    if(workingLink.sources.some(source=>dimensionKey(source)===key)){setError("Ce tracé fait déjà partie des références.");return;}
    changeDimensionDraft({sources:[...workingLink.sources,ref]});
  }
  function startDimensionLink() {
    command("dimension");
    setDimensionDraft({base:project,target:targetRef,sources:activeLink?.sources ?? [],name:activeLink?.name ?? "",
      factor:String(activeLink?.factor ?? 1),offset:String(activeLink?.offset ?? 0)});
  }
  async function saveDimensionLink(remove=false) {
    try {
      const candidate=remove ? removeDimensionLink(project,targetRef) : setDimensionLink(project,{target:workingLink.target,sources:workingLink.sources,
        factor:Number(workingLink.factor),offset:Number(workingLink.offset),name:workingLink.name.trim()});
      if(await commit(candidate)){
        setDimensionDraft(null);
        onMessage?.(remove ? "Liaison supprimée. La longueur actuelle est conservée." : "Cote liée aux tracés de référence.");
      }
    } catch(reason){setError(reason.message);}
  }
  async function pickGeometry(piece,part,world) {
    if(busy || pending.current)return;
    setError("");
    try {
      if(workingLink){
        const tracePart=transformSubject(part),source=dimensionRef(tracePart);
        if(!source || !selectionTrace(piece,tracePart)){setError("Choisis un bord ou un tracé interne comme référence.");return;}
        addDimensionSource(source);return;
      }
      if(constraint){
        const result=pickSketchConstraint(tool,piece,part,firstConstraint);
        if(result.first){onSelectPiece(piece.id);setFirstConstraint(result.first);return;}
        if(await save(piece,result.piece,true)){onSelectPiece(piece.id);setFirstConstraint(null);setChoice(part);onMessage?.(result.message);}
        return;
      }
      if(!piece || !part){setChoice(null);return;}
      onSelectPiece(piece.id);setChoice(part);
      if(tool==="trim"){
        const trace=selectionTrace(piece,part), origin=layout.layouts.get(piece.id);
        if(!trace)throw new Error("Choisis un bord ou un tracé interne.");
        let point;
        if(world) point=world.map((v,k)=>v-origin[k]);
        else if(Array.isArray(trace)){
          const controls=trace.length===4 ? trace.slice(1,-1) : trace.length===3 ? trace[1] : null;
          point=curveAt(trace[0],controls,trace.at(-1),.5);
        }else{
          const r=trace.radii?.[0] ?? trace.diameter/2, a=(trace.angle ?? 0)*Math.PI/180;
          point=[trace.center[0]+r*Math.cos(a),trace.center[1]+r*Math.sin(a)];
        }
        const join=sewingDirections?.find(s=>[s.a,s.b].some(ref=>ref.pieceId===piece.id && ref.edge===part.index));
        const result=applySketchModification(project,piece.id,part,tool,{point,mode:cutMode,reverse:join?.reverse},layout.layouts);
        if(await commit(result.project)){
          onSelectPiece(result.pieceId);setChoice(result.selection);finishStroke();onMessage?.(cutMode==="split" ? "Tracé scindé au point choisi." : "Tronçon retiré.");
        }
        return;
      }
      if(tool==="trash"){await removeSelection(part);return;}
      if(tool==="transform"){setTransformOpen(true);return;}
      if(tool==="project-trace"){
        const trace=selectionTrace(piece,part);
        if(!Array.isArray(trace))throw new Error("Choisis un bord ou un tracé interne droit ou courbe.");
        const origin=layout.layouts.get(piece.id), [start,...rest]=trace, end=rest.pop();
        const local=p=>p.map((v,k)=>round(v-start[k]));
        await createOnSheet({name:"Projection",sketchRole:"projection",closed:false,sheetOrigin:start.map((v,k)=>v+origin[k]),
          vertices:[[0,0],local(end)],curves:rest.length ? {0:rest.length===1 ? local(rest[0]) : rest.map(local)} : {}});
        return;
      }
      if(tool==="dimension" && !selectionTrace(piece,part))throw new Error("Choisis le bord ou le tracé interne à coter.");
      if(tool==="split" && part.kind!=="edge")throw new Error("Choisis le bord à diviser.");
      if(modifying && !acceptsModification(tool,part))throw new Error(modificationHint(tool));
    } catch(reason){setError(reason.message);}
  }
  async function applyModification(result) {
    if(!await commit(result.project))return;
    onSelectPiece(result.pieceId,result.pieceIds);setChoice(result.selection);setView(null);
    onTool("select");onMessage?.("Modification appliquée au patron.");
  }
  function linePoint(event,world) {
    const next=pointOnPlan(event,world);
    if(!event.shiftKey || !open?.vertices.length)return next;
    const origin=layout.layouts.get(open.id), from=open.vertices.at(-1).map((v,k)=>v+origin[k]);
    const dx=next[0]-from[0], dy=next[1]-from[1], length=Math.hypot(dx,dy);
    const angle=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4;
    return [from[0]+Math.cos(angle)*length,from[1]+Math.sin(angle)*length].map(round);
  }
  function press(event) {
    if (event.button !== 0 || !event.isPrimary || busy) return;
    let hit=event.target.closest("[data-piece]");
    if(onFinishPoint){
      event.preventDefault();svg.current.focus({preventScroll:true});
      const grip=event.target.closest("[data-mount-grip]");
      if(grip && mountGuide){
        const toPaper=svg.current.getScreenCTM().inverse(),i=Number(grip.dataset.row);
        const {key,path}=mountGuide.rows[i];
        const other=mountGuide.rows[1-i]?.path;
        setMountHover(null);
        gesture.current={pointer:event.pointerId,toPaper,grip:{key,path,end:grip.dataset.mountGrip,match:other?.length},
          world:worldPoint(event,toPaper,false),origin:layout.layouts.get(path.pieceId)};
        svg.current.setPointerCapture(event.pointerId);
        return;
      }
      const piece=pieces.find(p=>p.id===hit?.dataset.piece), toPaper=svg.current.getScreenCTM().inverse();
      const world=worldPoint(event,toPaper,false), origin=layout.layouts.get(piece?.id);
      const edge=piece && nearestTrace(event,false,pieces,piece.id);
      const finishPoint=origin && isDrawingClosed(piece) ? {pieceId:piece.id,xy:world.map((v,k)=>round(v-origin[k])),
        edgeIndex:edge ? Number(edge.dataset.index) : undefined} : null;
      gesture.current={pointer:event.pointerId,world,camera,toPaper,preview:true,finishPoint,moved:false,shiftKey:event.shiftKey};
      svg.current.setPointerCapture(event.pointerId);
      return;
    }
    if (paperTool?.mode==="mirror" && (!toolSource || paperTool.axis==="edge") ||
      (tool==="select" || inspect) && ["edge","draftEdge","internal"].includes(hit?.dataset.kind))
      hit=nearestTrace(event,Boolean(toolSource && paperTool?.axis==="edge"),pieces) ?? hit;
    const id = hit?.dataset.piece;
    const kind = hit?.dataset.kind, index = Number(hit?.dataset.index), world = worldPoint(event);
    const piece = pieces.find(p => p.id === id);
    if(tool!=="select" || paperTool){event.preventDefault();svg.current.focus({preventScroll:true});}
    if(creation.active){creation.addPoint(pointOnPlan(event,world));return;}
    if(inspect){
      pickGeometry(piece,partFromHit(hit),worldPoint(event,undefined,false));return;
    }
    if (paperTool && sketch && tool==="select") {
      markPaperTool(event,piece,partFromHit(hit),world);return;
    }
    if (tool === "circle" && circleUse === "internal") {
      const target=owner ?? piece, origin=layout.layouts.get(target?.id);
      markCircle(target,origin && world.map((v,k)=>v-origin[k]));return;
    }
    if (tool === "rectangle" || tool === "circle") {insertShape(world);return;}
    if (tool === "internal") {internalLine(owner ?? piece,world);return;}
    if (tool === "curve") {addCurve(arc ? world : pointOnPlan(event,world));return;}
    if (tool === "draw") {
      addPoint(linePoint(event,world));
      return;
    }
    if (tool === "sew") {
      if (isDrawingClosed(piece) && kind === "edge") sew(id,index);
      return;
    }
    if (kind === "resize" && piece && frameBox) {
      svg.current.focus({preventScroll:true});
      setError("");
      gesture.current = {pointer:event.pointerId, world, piece, part:{id,kind,index},
        original:boxCorners(frameBox)[index], box:frameBox, camera, project,
        toPaper:svg.current.getScreenCTM().inverse(), moved:false};
      svg.current.setPointerCapture(event.pointerId);
      return;
    }
    if (sketch && piece && (event.shiftKey || multiSelect)) {
      setChoice(null);onTogglePiece(id);svg.current.focus({preventScroll:true});return;
    }
    const part = partFromHit(hit);
    if (piece) select(id,part);
    else setChoice(null);
    svg.current.focus({preventScroll:true});
    const original = kind === "body" ? layout.layouts.get(id) : partPoint(piece,part);
    if (piece && !original) return;
    gesture.current = {pointer: event.pointerId, world, piece, part, original, camera,
      toPaper: svg.current.getScreenCTM().inverse(), moved: false};
    if(part?.kind==="body" && isDrawingClosed(piece) && onAvatarDrop && !grouped){
      event.preventDefault();
      transferGesture.current?.abort();
      const controller=new AbortController(), options={capture:true,signal:controller.signal};
      transferGesture.current=controller;
      const outside=e=>e.pointerId===event.pointerId && !svg.current?.contains(e.target);
      window.addEventListener("pointermove",e=>{if(outside(e))move(e);},options);
      window.addEventListener("pointerup",e=>{if(outside(e))end(e);},options);
      const cancel=()=>end({pointerId:event.pointerId},true);
      window.addEventListener("pointercancel",e=>{if(outside(e))cancel();},options);
      window.addEventListener("blur",cancel,options);
    }
    svg.current.setPointerCapture(event.pointerId);
  }
  function dragPosition(start, world, event) {
    const origin = start.part.kind==="body" ? [0,0] : layout.layouts.get(start.piece.id);
    return start.original.map((v,k)=>{
      const position = v+world[k]-start.world[k];
      if (sketch && snapStep && !event.altKey) return round(Math.round((position+origin[k])/snapStep)*snapStep-origin[k]);
      return start.part.kind==="resize" ? position : round(position);
    });
  }
  function resize(start, xy, proportional, finish = false) {
    const matrix = cornerTransform(start.box,start.part.index,xy,proportional);
    if (!matrix || live.current !== start.project || selected?.id !== start.piece.id) return;
    try {
      const piece = transformSelection(start.piece,{kind:"body"},matrix);
      const preview = {...start.part,piece,box:selectionBounds(piece)};
      if (finish) {
        if (Math.abs(matrix.sx-1)*start.box.width<.0001 && Math.abs(matrix.sy-1)*start.box.height<.0001) return;
        if (!drawingControlPoints(piece).every(validXY)) {
          setError("Les coordonnées de la pièce vont de −250 à 250 cm."); return;
        }
        setDrag(preview);
        saveTransform(piece).finally(()=>setDrag(old=>old===preview ? null : old));
      } else {
        start.xy = xy;
        setDrag(preview);
      }
    } catch (reason) { setError(reason.message); }
  }
  function move(event) {
    if(mountGuide && !gesture.current){
      const id=event.target.closest("[data-piece]")?.dataset.piece;
      const origin=layout.layouts.get(id);
      const hit=origin && nearestTrace(event,false,pieces,id);
      const edge=Number(hit?.dataset.index);
      if(!hit){if(mountHover)setMountHover(null);return;}
      if(!mountGuide.free && mountHover?.pieceId===id && mountHover.edge===edge)return;
      const xy=worldPoint(event,undefined,false).map((n,k)=>n-origin[k]);
      setMountHover({pieceId:id,edge,xy});return;
    }
    if(creation.active){creation.move(pointOnPlan(event,worldPoint(event)));return;}
    if (paperTool && sketch && tool==="select") {
      if (paperTool.mode==="mirror" && (!toolSource || paperTool.axis==="edge")) return;
      if (paperTool.points.length<2) updatePaperTool({cursor:pointOnPlan(event,worldPoint(event))});
      return;
    }
    if (tool === "circle") {setCursor(worldPoint(event));return;}
    if (tool === "internal" && lineStart || ["draw","curve"].includes(tool) && open) {
      const origin = layout.layouts.get(tool === "internal" ? lineStart.id : open.id);
      if (origin) {const world=worldPoint(event);setCursor((tool==="draw" ? linePoint(event,world) : world).map((v,i)=>v-origin[i]));}
      return;
    }
    const start = gesture.current;
    if (!start || event.pointerId !== start.pointer) return;
    const world = worldPoint(event, start.toPaper);
    if(start.grip){
      const {key,path,end,match}=start.grip;
      if(!start.drag && Math.hypot(world[0]-start.world[0],world[1]-start.world[1])<unit*2)return;
      const panel=draft?.pieces.find(p=>p.id===path.pieceId);
      if(!panel)return;
      const next=slideTape(panel,path,end,world.map((v,k)=>v-start.origin[k]),match,event.altKey?0:7*unit);
      if(next){start.drag={...next,key};setMountDrag(start.drag);}
      return;
    }
    if (!start.moved && Math.hypot(world[0]-start.world[0], world[1]-start.world[1]) < (start.preview ? 4 : 2)*unit) return;
    start.moved = true;
    if(start.part?.kind==="finish"){
      const delta=world.map((v,k)=>round(v-start.world[k]));
      setFinishMove({hostId:start.hostId,markId:start.markId,delta});return;
    }
    if(start.part?.kind==="body" && isDrawingClosed(start.piece) && !grouped && onAvatarDrop?.(event,start.piece.id)){
      setDrag(null);return;
    }
    if (!start.piece) {
      setView({...start.camera, x: start.camera.x+start.world[0]-world[0], y: start.camera.y+start.world[1]-world[1]});
      return;
    }
    const xy = dragPosition(start,world,event);
    setView(start.camera);
    if (start.part.kind === "resize") resize(start,xy,event.shiftKey);
    else if(start.part.kind==="body"){
      const grabbed=start.world.map((v,k)=>v-start.original[k]);
      setDrag({...start.part,xy,registration:registration(start.piece,xy,grabbed,faceOfSilhouette(start.piece))});
    }else if(validXY(xy))setDrag({...start.part,xy});
  }
  function end(event, cancelled = false) {
    const start = gesture.current;
    if (!start || event.pointerId !== start.pointer) return;
    gesture.current = null;
    transferGesture.current?.abort();transferGesture.current=null;
    setDrag(null);
    const capture=start.capture ?? svg.current;
    if (capture.hasPointerCapture(event.pointerId)) capture.releasePointerCapture(event.pointerId);
    if(start.grip){
      setMountDrag(null);
      if(!cancelled && start.drag)onFinishPoint?.(start.grip.path.pieceId,null,null,{grip:start.drag});
      return;
    }
    if(start.preview){
      if(!cancelled && !start.moved && start.finishPoint){
        const {pieceId,xy,edgeIndex}=start.finishPoint;
        onFinishPoint?.(pieceId,xy,edgeIndex,{shiftKey:start.shiftKey,unit});
      }
      return;
    }
    if(start.part?.kind==="finish"){
      setFinishMove(null);
      if(!cancelled && start.moved && start.project===live.current){
        const delta=worldPoint(event,start.toPaper,false).map((v,k)=>v-start.world[k]);
        const next=moveFinishMark(start.piece,start.finishId,start.hostId,delta);
        if(next!==start.piece)save(start.piece,next);
      }
      return;
    }
    if(cancelled){onAvatarDrop?.(null);return;}
    if (start.piece && start.moved) {
      if(start.part.kind==="body" && isDrawingClosed(start.piece) && !grouped && onAvatarDrop?.(event,start.piece.id,true))return;
      const world = worldPoint(event, start.toPaper);
      const xy = dragPosition(start,world,event);
      if (start.part.kind === "resize") resize(start,xy,event.shiftKey,true);
      else if (start.part.kind === "body") {
        const r=svg.current.getBoundingClientRect();
        const overSheet=event.clientX>=r.left && event.clientX<=r.right && event.clientY>=r.top && event.clientY<=r.bottom;
        moveOnSheet(start.piece,xy,start.world.map((v,k)=>v-start.original[k]),overSheet);
      }
      else drop(start.piece, start.part, xy);
    }
  }
  function activate(event, fn) {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); fn(); }
  }
  function paperKeys(event) {
    if(onFinishPoint)return;
    if(event.key==="Escape" && (drawingContour || creation.active && (owner || creation.started))){event.preventDefault();escapeCommand();return;}
    if(creation.canFinish && event.key==="Enter"){event.preventDefault();creation.finish();return;}
    if(creation.active && ["Backspace","Delete"].includes(event.key)){
      event.preventDefault();creation.undoPoint();return;
    }
    if(event.key==="Enter" && ["draw","curve"].includes(tool) && open && !arc){
      event.preventDefault();finishStroke();return;
    }
    if (paperTool) {
      if (event.key==="Escape") {event.preventDefault();command("select");}
      return;
    }
    const start = gesture.current;
    if(["body","finish"].includes(start?.part?.kind) && event.key==="Escape"){
      event.preventDefault();end({pointerId:start.pointer},true);return;
    }
    if (start?.part?.kind === "resize") {
      if (event.key === "Escape") {event.preventDefault();end({pointerId:start.pointer},true);}
      if (event.key === "Shift" && start.xy) resize(start,start.xy,true);
      return;
    }
    if (event.key === "Escape") {
      if(workingLink){event.preventDefault();setDimensionDraft(null);setError("");return;}
      setSewStart(null);setLineStart(null);setCursor(null);setChoice(null);setArcDraft(null);
      if (selectedFinish || grouped || multiSelect) {onSelectPiece(selected?.id);onMultiSelect(false);}
      return;
    }
    if (sketch && tool==="select" && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==="a" && pieces.length) {
      event.preventDefault();setChoice(null);onSelectPiece(pieces.at(-1).id,pieces.map(p=>p.id));return;
    }
    if (tool !== "select" || !["Delete","Backspace"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey ||
      document.querySelector("dialog[open]") || svg.current.closest("[hidden]") || !svg.current.getClientRects().length) return;
    event.preventDefault();
    if (event.repeat || gesture.current) return;
    if(selectedFinish)return;
    const target = event.target.closest("[data-piece]");
    const part=partFromHit(target) ?? handle;
    if (part || grouped) removeSelection(part ?? {id:selected.id,kind:"body"});
  }
  function nodeKeys(event, piece, part, xy) {
    activate(event, () => select(piece.id,part));
    if (paperTool || inspect) return;
    const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if (delta) {
      event.preventDefault();
      select(piece.id,part);
      drop(piece,part,xy.map((v,i) => v + delta[i]*(event.shiftKey ? 1 : .1)));
    }
  }
  const grid = sketch && snapStep ? ([1,5,10,50,100,500].find(n=>snapStep*n/unit>=4) ?? 500)*snapStep : unit > .65 ? 5 : unit > .27 ? 2 : 1;
  const scaleBar = [1,2,5,10,20,50,100].find(n => n/unit >= 33) ?? 100;
  const bodySelected = sketch && tool==="select" && !selectedFinish && !grouped && !multiSelect && selected && (!handle || handle.kind==="body");
  const selectedSize = drag?.kind==="resize" ? drag.box : bodySelected || handle?.kind==="body" ? selectionBounds(selected) : null;
  const frameBox = bodySelected && selectedSize?.width>0 && selectedSize.height>0 ? selectedSize : null;
  const frameOrigin = frameBox && (drag?.kind==="body" && drag.id===selected.id ? drag.xy : layout.layouts.get(selected.id));
  const toolAxis=paperTool?.mode==="mirror" && axisFor(paperTool.axis,[...paperTool.points,...(paperTool.cursor ? [paperTool.cursor] : [])]);
  const deleteLabel = grouped ? "Supprimer les "+members.length+" pièces" : removalLabel(selected,handle?.kind);
  const activeXY = partPoint(selected,handle);
  const selectedColors=constraintColors.get(selected?.id), activeStroke=selectedColors?.strokes[handle?.stroke ?? 0];
  const selectedInk=handle?.kind==="internal" ? selectedColors?.internals[handle.index]
    : ["edge","draftEdge"].includes(handle?.kind) ? activeStroke?.edges[handle.index] : null;
  const pointLabel = ["vertex","draftVertex"].includes(handle?.kind) ? "Sommet "+(handle.index+1)
    : handle?.kind === "internalVertex" ? (handle.slot===0 ? "Départ du tracé" : "Extrémité du tracé")
    : handle?.kind === "internal" ? (selected.internalLines[handle.index].center ? "Centre" : "Départ du tracé")
    : handle?.slot === 1 ? "Poignée d’arrivée" : "Poignée de départ";
  const nextHandle = draft => draft?.first ? "Poignée d’arrivée" : "Poignée de départ";
  const handleHint = draft => draft?.first ? "Place la poignée qui règle la tangente à l’arrivée." : "Place la poignée qui règle la tangente au départ.";
  const hint = busy ? "Vérification du patron…"
    : mountGuide ? mountGuide.issue || mountGuide.tip
    : onFinishPoint ? "Clique sur la pièce ou sur son bord pour placer la finition. Glisse pour déplacer la vue."
    : creation.active ? creation.hint
    : constraint ? constraintHint(tool,firstConstraint)
    : modifying ? modificationHint(tool)
    : workingLink ? "Clique sur le plan pour ajouter un bord de référence, ici ou sur une autre pièce."
    : tool==="dimension" ? "Choisis le bord dont tu veux définir la longueur."
    : tool==="trim" ? cutMode==="split" ? "Clique le bord ou la courbe au point de division." : "Clique la portion à enlever. Les intersections délimitent la coupe."
    : tool==="split" ? "Choisis un bord, puis indique la distance depuis son extrémité."
    : tool==="project-trace" ? "Choisis un bord à reporter sur le plan comme géométrie de construction."
    : tool==="trash" ? "Clique sur le tracé, le sommet ou la pièce à supprimer."
    : tool==="transform" ? "Choisis une pièce ou un tracé à transformer."
    : tool === "rectangle" ? "Indique les dimensions, puis place le coin supérieur gauche sur la feuille."
    : tool === "circle" ? circleUse === "internal" ? "Indique le diamètre, puis place le centre dans une pièce."
      : "Indique le diamètre, puis clique sur la feuille pour placer le centre."
    : tool === "curve" ? arc ? curveMode==="bezier" ? handleHint(arc) : "Clique à l’endroit où le milieu de la courbe doit passer."
      : open?.vertices.length ? "Place l’extrémité du bord courbe. Échap permet de choisir un autre départ." : "Choisis le point de départ du bord courbe."
    : tool === "internal" ? lineStart?.end ? internalKind==="bezier" ? handleHint(lineStart) : "Clique à l’endroit où le milieu de la courbe interne doit passer."
      : lineStart ? "Place l’autre extrémité dans la même pièce." : "Place le départ du tracé dans une pièce."
    : tool === "sew" ? comparedLengths
      ? comparedLengths.map(p=>format(p.length)+" cm").join(" ↔ ") + " · écart " + format(Math.abs(comparedLengths[0].length-comparedLengths[1].length)) + " cm"
      : first ? "Sélectionne le deuxième bord à coudre." : "Sélectionne le premier bord à coudre."
    : tool === "draw" ? open ? "Place le point suivant. Maj guide la ligne par pas de 45°. Touche le départ pour fermer." : owner ? "Choisis un nouveau départ sur la pièce ou sur le plan." : "Place le premier point de la nouvelle pièce."
    : chosenFinish ? finishLabel(chosenFinish)+" · "+selected.name+(chosenFinish.position ? " · Glisser le repère pour le déplacer" : "")
    : handle?.kind==="draftEdge" ? "Tracé "+(handle.stroke+1)+" · bord "+(handle.index+1)+" · "+cm(measureDrawingEdge(draftPartStroke(selected,handle),handle.index).length)
    : handle?.kind === "edge" ? "Bord " + (handle.index+1) + " · " + format(measureDrawingEdge(selected,handle.index).length) + " cm"
    : ["internal","notch","paperMark"].includes(handle?.kind) ? markName(handle.kind,handle.index,selected)
    : grouped ? members.length+" pièces sélectionnées."
    : selectedSize ? selected.name+" · "+format(selectedSize.width)+" × "+format(selectedSize.height)+" cm"
    : "Sélectionne une pièce, un sommet ou un tracé.";
  const context=sketch && ribbonHost && (currentCommand!=="select" || (owner && !settingsHost));
  const selectedTrace=selectionTrace(selected,transformPart);
  const lengthOptions=selectedTrace && (workingLink ? <LinkLengthEditor project={project} working={workingLink}
    change={changeDimensionDraft} add={addDimensionSource} busy={busy} apply={()=>saveDimensionLink()}
    cancel={()=>{setDimensionDraft(null);setError("");}}/> : activeLink ?
    <LinkedLength project={project} link={activeLink} length={traceLength(selectedTrace)} busy={busy} edit={startDimensionLink} remove={()=>saveDimensionLink(true)}/> :
    <DimensionEditor piece={selected} part={transformPart} busy={busy} onLink={startDimensionLink} onApply={length=>{
      try {saveTransform(sizeTraceLength(selected,transformPart,length));} catch (reason) {setError(reason.message);}
    }}/>);
  const dimensionOptions=tool==="dimension" && <>
    {!workingLink && <DimensionLinksMenu project={project} select={ref=>{
      onSelectPiece(ref.pieceId);setChoice({...ref,id:ref.pieceId});setDimensionDraft(null);setError("");
    }}/>}
    {lengthOptions}
  </>;
  const edgeOptions=handle?.kind === "edge" && <EdgeTools key={selected.id+"/"+handle.index} piece={selected} edge={handle.index}
      join={resolvedJoin} busy={busy} onSplit={divide} onNotch={notch}/>;
  const paperOptions=paperTool && <SketchToolOptions state={paperTool} source={toolSource} busy={busy} onChange={patch=>{setError("");updatePaperTool(patch);}}
      onApply={applyTraceMirror} onPoint={placePaperPoint} onCancel={()=>{setPaperTool(null);setError("");}}/>;
  const drawOptions=<>
    {tool === "draw" && <LineEntry open={open} busy={busy} addPoint={addPoint}/>}
    {tool === "curve" && <><div className="studio-xy"><label>Type de courbe
      <select value={curveMode} onChange={event=>{setCurveMode(event.target.value);setArcDraft(null);setCursor(null);setError("");}}>
        <option value="through">Par un point de passage</option><option value="bezier">Bézier à deux poignées</option>
      </select></label></div>
      <Coordinates label={arc ? curveMode==="bezier" ? nextHandle(arc) : "Point de passage" : open ? "Extrémité" : "Point de départ"}
        action="Placer" disabled={busy} onSubmit={xy=>addCurve(xy,true)}/></>}
    {tool === "internal" && <div className="studio-xy"><label>Forme du tracé interne
      <select value={internalKind} onChange={event=>{setInternalKind(event.target.value);setLineStart(null);setCursor(null);setError("");}}>
        <option value="line">Droite</option><option value="curve">Courbe</option><option value="bezier">Bézier à deux poignées</option>
      </select></label></div>}
    {tool === "internal" && internalKind==="bezier" && (owner || isDrawingClosed(selected)) &&
      <Coordinates label={lineStart?.end ? nextHandle(lineStart) : lineStart ? "Extrémité" : "Point de départ"}
        action="Placer" disabled={busy} onSubmit={xy=>internalLine(owner ?? selected,xy,true)}/>}
    {tool === "circle" && <form className="studio-xy" onSubmit={event=>{event.preventDefault();if(circleUse === "piece") insertShape();}}>
      <label>Utilisation du cercle<select value={circleUse} onChange={event=>{setCircleUse(event.target.value);setError("");}}>
        <option value="piece">Nouvelle pièce</option><option value="internal">Repère sur une pièce</option>
      </select></label>
      <label>Diamètre<input aria-label="Diamètre du cercle" type="number" step=".01" min={circleUse === "piece" ? ".6" : ".1"} max="250" required
        value={diameter} onChange={event=>setDiameter(event.target.value)}/> cm</label>
      {circleUse === "piece" && <button type="submit" disabled={busy}>Ajouter le cercle</button>}
    </form>}
    {tool === "circle" && circleUse === "internal" && (owner || isDrawingClosed(selected)) && <Coordinates label={"Centre sur "+(owner ?? selected).name}
      action="Placer le cercle interne" disabled={busy} onSubmit={xy=>markCircle(owner ?? selected,xy)}/>}
    {tool === "rectangle" && <form className="studio-xy" onSubmit={event=>{event.preventDefault();insertShape();}}>
      {[["width","Largeur"],["height","Hauteur"]].map(([key,label])=><label key={key}>{label}
        <input aria-label={label+" du rectangle"} type="number" step=".01" min=".5" max="250" required
          value={rectangle[key]} onChange={event=>setRectangle({...rectangle,[key]:event.target.value})}/> cm</label>)}
      <button type="submit" disabled={busy}>Ajouter le rectangle</button>
    </form>}
  </>;
  const target=selected && handle ? selected.name+(handle.kind==="edge" ? " · bord "+(handle.index+1) :
    handle.kind==="vertex" ? " · sommet "+(handle.index+1) : handle.kind==="internal" ? " · tracé "+(handle.index+1) : "") : "";
  const pieceActions=selected && !onFinishPoint && !selectedFinish && !grouped && <PieceActions key={selected.id} docked={Boolean(settingsHost)} piece={selected} busy={busy} mountZone={project.settings.customMounts?.[selected.id]?.zone} defaultAllowance={project.settings.allowance ?? 1}
        onSave={async piece => {
          if (!await save(selected,piece,true)) return false;
          setChoice(null);return true;
        }} onDevelop={develop} onRemove={()=>removeSelection({id:selected.id,kind:"body"})}/>;
  const draftActions=sketch && owner && <DraftActions piece={owner} strokes={strokes} busy={busy} onValidate={validatePiece} onRemove={removeDraftTrace} onResume={index=>{
    command("draw");setStrokeCursor({id:owner.id,index});onSelectPiece(owner.id);onResumeOnPlan?.();
  }}/>;
  return <div className="studio-pattern" aria-label="Éditeur du patron à plat">
    {sketch && ribbonHost && createPortal(<>
      <SketchRibbon active={currentCommand} onCommand={command} disabled={busy}/>
      {context && <div className="sketch-context" role="region" aria-label="Options de la commande">
        {!settingsHost && draftActions}
        {currentCommand!=="select" && <div className="sketch-context-head"><strong>{sketchCommandLabel(currentCommand)}</strong>
          <span role="status">{paperTool ? (paperTool.mode==="measure" ? "Indique deux points sur le plan." : "Choisis le tracé et son axe de symétrie.") : hint}</span>
          {drawingContour && open && <button type="button" title="Repartir d’un autre point (Échap)" onClick={finishStroke}>Nouveau départ</button>}
          {tool==="draw" && open && canCloseDrawing(open) && <button type="button" onClick={closeCurrentStroke}>Boucler le tracé</button>}
          <button type="button" title="Revenir à la sélection" onClick={()=>command("select")}>Quitter</button>
        </div>}
        {creation.active && <SketchCreateOptions creation={creation}/>}
        {constraint && <SketchConstraintLegend/>}
        {drawOptions}
        {paperOptions}
        {dimensionOptions}
        {tool==="split" && edgeOptions}
        {tool==="trim" && <label>Action des ciseaux <select value={cutMode} onChange={e=>{setCutMode(e.target.value);setError("");}}>
          <option value="trim">Retirer un tronçon</option><option value="split">Scinder au point cliqué</option>
        </select></label>}
        {modifying && <><SketchModifyOptions key={tool} tool={tool} piece={selected} part={handle} project={project}
          layouts={layout.layouts} fabricOf={fabricOf} busy={busy} onApply={applyModification} onPreview={setModifyPreview} onError={setError}/>
          {acceptsModification(tool,handle) && target && <small>{target}</small>}</>}
        {error && <p className="studio-tool-error" role="alert">{error}</p>}
      </div>}
    </>,ribbonHost)}
    {tool==="transform" && transformOpen && selected && <StudioTransformInspector piece={selected} selection={transformPart}
      visible onClose={()=>setTransformOpen(false)} busy={busy} onSave={saveTransform} onMirrorCopy={saveMirrorCopy} error={error}/>}
    <div className="studio-paper-surface">
      <svg ref={svg} tabIndex={-1} aria-label="Table de patronage en centimètres" viewBox={[x,y,width,height].join(" ")}
        data-tool={tool} data-mount={mountGuide?.type} data-sheet-tool={paperTool?.mode} onPointerDown={press} onPointerMove={move} onPointerUp={end} onPointerCancel={e => end(e,true)}
        onLostPointerCapture={e=>{if(!transferGesture.current)end(e,true);}}
        onPointerLeave={()=>{if(mountHover)setMountHover(null);if(creation.active)creation.move(null);if (tool === "circle") setCursor(null);}} onKeyDown={paperKeys}
        onKeyDownCapture={onFinishPoint ? event=>{
          if(mountGuide && event.target.dataset.kind==="edge" && ["Enter"," "].includes(event.key)){
            const {piece:id,index}=event.target.dataset;
            const piece=pieces.find(p=>p.id===id);
            if(piece)onFinishPoint(id,curveMiddle(piece,+index),+index,{shiftKey:event.shiftKey,unit});
          }
          if(["Enter"," ","Delete","Backspace"].includes(event.key) || (event.metaKey || event.ctrlKey) && ["x","v","z","y","a"].includes(event.key.toLowerCase())){
            event.preventDefault();event.stopPropagation();
          }
        } : undefined}
        onKeyUp={e=>{const start=gesture.current;if(e.key==="Shift" && start?.part?.kind==="resize" && start.xy)resize(start,start.xy,false);}}>
        <defs>
          <pattern id={uid+"minor"} width={grid} height={grid} patternUnits="userSpaceOnUse">
            <path d={'M0 '+grid+'V0H'+grid} className="studio-minor-grid"/></pattern>
          <pattern id={uid+"major"} width={grid*5} height={grid*5} patternUnits="userSpaceOnUse">
            <rect width={grid*5} height={grid*5} fill={'url(#'+uid+'minor)'}/>
            <path d={'M0 '+grid*5+'V0H'+grid*5} className="studio-major-grid"/></pattern>
        </defs>
        <rect x={x} y={y} width={width} height={height} fill={'url(#'+uid+'major)'}/>
        {showAvatar && avatarOutline && <image href={avatarOutline.url} x={avatarOutline.x} y={avatarOutline.y}
          width={avatarOutline.width} height={avatarOutline.height} opacity={drag?.registration ? ".23" : ".1"}
          transform={silhouetteFace==="back" ? "translate("+2*avatarCentreX+" 0) scale(-1 1)" : undefined}
          pointerEvents="none" aria-hidden="true"/>}
        {pieces.map(piece => {
          const dragging = drag?.id === piece.id, active = selectedPieceId === piece.id;
          const home = layout.layouts.get(piece.id);
          const movingGroup = grouped && drag?.kind==="body" && members.includes(drag.id) && members.includes(piece.id);
          const offset = movingGroup ? home.map((v,k)=>v+drag.xy[k]-layout.layouts.get(drag.id)[k])
            : dragging && drag.kind === "body" ? drag.xy : home;
          const shown = dragging && drag.kind === "resize" ? drag.piece : dragging && drag.kind !== "body" ? moved(piece,drag,drag.xy) : piece;
          const box = bounds(shown.vertices);
          const paper = !dragging || drag.kind==="body" ? draft?.pieces.find(p=>p.id === piece.id) : null;
          const nativeCount = piece.paper?.marks?.length ?? 0, notchCount = piece.notches?.length ?? 0;
          const markProps = {piece:shown,active,handle,select,tool:inspect ? "select" : tool};
          const material=pieceMaterials(paper ?? piece.paper ?? {})[0];
          const colors=constraintColors.get(piece.id);
          const paperColor=fabricColors && pieceFabricProject(project,piece.id,material).settings.color;
          return <g key={piece.id} transform={'translate('+offset.join(' ')+')'} data-active={active} data-group-member={grouped && members.includes(piece.id)} data-contrast-ink={Boolean(colors && paperColor)}
            style={{"--piece-ink":paperColor || undefined}}>
            <path d={piecePath(shown.sketchLoop ? {...shown,closed:true} : shown)} className={"studio-piece-outline"+(piece.sketchRole ? " studio-sketch-guide" : "")} data-open={!isDrawingClosed(shown) && !shown.sketchLoop}
              data-piece={piece.id} data-kind="body" role="button" tabIndex={tool === "select" || inspect ? 0 : -1}
              aria-pressed={active || grouped && members.includes(piece.id)} aria-label={'Sélectionner '+piece.name}
              onKeyDown={e => {
                activate(e, () => {
                  if (sketch && (e.shiftKey || multiSelect)) {setChoice(null);onTogglePiece(piece.id);}
                  else select(piece.id,{id:piece.id,kind:"body"});
                });
                const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
                if (delta && tool === "select" && !busy && !paperTool) {
                  e.preventDefault();select(piece.id,{id:piece.id,kind:"body"});
                  moveOnSheet(piece,offset.map((v,i)=>v+delta[i]*(e.shiftKey ? 1 : .1)));
                }
              }}/>
            {(shown.sketchStrokes ?? []).map((s,i)=><path key={i} data-stroke={i+1} className="studio-extra-stroke" d={piecePath({...s,closed:s.closed===true})}/>)}
            {colors && <g className="studio-constraint-lines" pointerEvents="none" aria-hidden="true">
              {Object.keys(constraintLabels).map(ink=>colors.strokes.map((stroke,k)=>{
                const source=k===0 ? shown : shown.sketchStrokes[k-1];
                return stroke.edges.map((state,i)=>state===ink && <path key={k+"-"+i} data-stroke-index={k} data-edge-index={i}
                  data-constraint-state={state} d={edgePath(source,i)}/>);
              }))}
            </g>}
            <AttachedGuides piece={shown} unit={unit}/>
            {drawingContour && owner?.id===piece.id && <DraftNodes strokes={strokes} activeIndex={open ? strokeIndex : null} unit={unit} colors={colors}
              onPoint={xy=>tool==="curve" ? addCurve(xy,true) : addPoint(xy,true)}/>}
            {["point","text"].includes(piece.sketchRole) && shown.vertices[0] && <g data-kind="body" data-piece={piece.id}
              transform={"translate("+shown.vertices[0].join(" ")+")"}>
              <circle r={7*unit} fill="transparent"/><circle className="sketch-guide-dot" r={3*unit}/>
              {piece.sketchRole==="text" && <text className="studio-sketch-note" x={6*unit} y={-3*unit} fontSize={13*unit}>{piece.sketchText}</text>}
            </g>}
            {paperDetails && paper && <g className="studio-paper-lines">
              <polygon className="studio-cutline" points={paper.points.map(p=>p.join(",")).join(" ")}><title>Ligne de coupe</title></polygon>
              {draft?.pieces.filter(p=>p.finishSource===piece.id && p.material==="lining").map(layer=>
                <polygon key={layer.id} className="studio-lining-cut" points={layer.points.map(p=>p.join(",")).join(" ")}>
                  <title>{"Ligne de coupe · "+layer.name}</title></polygon>)}
              <polyline className="studio-grainline" points={paper.grain.map(p=>p.join(",")).join(" ")}><title>Droit-fil</title></polyline>
              {paper.marks.slice(nativeCount+notchCount+(piece.internalLines?.length ?? 0)).filter(mark=>!mark.finishId).map((mark,i)=><g key={i}><title>{mark.label}</title>
                {(mark.guides || [{points:mark.points}]).map((guide,j)=>guide.points.length===1
                  ? <circle key={j} className="studio-paper-mark" cx={guide.points[0][0]} cy={guide.points[0][1]} r={2*unit}/>
                  : <polyline key={j} className="studio-paper-mark" data-kind={mark.type}
                    points={guide.points.map(p=>p.join(",")).join(" ")}/>)}
              </g>)}
            </g>}
            {lineStart?.id === piece.id && tool === "internal" &&
              <StrokePreview start={lineStart.xy} end={lineStart.end} first={lineStart.first} twoHandles={internalKind==="bezier"} cursor={cursor} unit={unit} dimensions={dimensions}/>}
            {open?.id === piece.id && open.vertices.length > 0 && ["draw","curve"].includes(tool) &&
              <StrokePreview start={open.vertices.at(-1)} end={arc?.end} first={arc?.first} twoHandles={curveMode==="bezier"} cursor={cursor} unit={unit} dimensions={dimensions}/>}
            {!piece.sketchRole && box.w > 0 && box.h > 0 && <text className="studio-piece-name" x={box.x+box.w/2} y={box.y+box.h/2}
              fontSize={Math.min(14*unit,Math.max(6*unit,box.w/(piece.name.length*.57)))}>{piece.name}</text>}
            {Array.from({length:edgeCount(shown)}, (_,index) => {
              const key = endpoint(piece.id,index), seam = joins.get(key);
              const waiting = first?.pieceId === piece.id && first.edge === index;
              const selectedEdge = active && handle?.kind === "edge" && handle.index === index;
              const middle = curveMiddle(shown,index);
              const focused = seam !== undefined && seam===inspectedSeam;
              const mark = waiting || selectedEdge || focused || (tool === "sew" && seam !== undefined);
              return <g key={key}>
                {mark && <path d={edgePath(shown,index)} className="studio-chosen-edge" data-inspected-seam={focused}
                  stroke={seam === undefined ? "#ac5337" : seamColors[seam%seamColors.length]}/>}
                {tool === "sew" && seam !== undefined && <text className="studio-seam-number"
                  x={middle[0]} y={middle[1]-2*unit} fontSize={11*unit} fill={seamColors[seam%seamColors.length]}>{seam+1}</text>}
                {(tool === "select" || tool === "sew" || inspect || onFinishPoint) && <path d={edgePath(shown,index)} className="studio-edge-hit" data-kind="edge"
                  data-piece={piece.id} data-index={index} role="button" tabIndex={((tool === "sew" || mountGuide) && isDrawingClosed(piece) || (tool === "select" && active || inspect)) ? 0 : -1}
                  onPointerEnter={()=>{if(tool === "sew")setHoverEdge({pieceId:piece.id,edge:index});}}
                  onPointerLeave={()=>{if(tool === "sew")setHoverEdge(null);}}
                  onFocus={()=>{if(tool === "sew")setHoverEdge({pieceId:piece.id,edge:index});}}
                  onBlur={()=>{if(tool === "sew")setHoverEdge(null);}}
                  aria-label={piece.name + ' · bord ' + (index+1)} aria-description={constraintLabels[colors?.strokes[0].edges[index]]} onKeyDown={e => activate(e,() =>
                    tool === "sew" ? sew(piece.id,index) : select(piece.id,{id:piece.id,kind:"edge",index}))}>
                  {colors && <title>{"Bord "+(index+1)+" · "+constraintLabels[colors.strokes[0].edges[index]]}</title>}
                </path>}
              </g>;
            })}
            {paperDetails && paper?.marks.slice(0,nativeCount).map((mark,index)=>
              <PaperMark key={"paper"+index} {...markProps} kind="paperMark" index={index} mark={mark}/>)}
            {paper?.marks?.slice(nativeCount,nativeCount+notchCount).map((mark,index)=>
              <PaperMark key={"notch"+index} {...markProps} kind="notch" index={index} mark={mark}/>)}
            {Array.isArray(piece.internalLines) && piece.internalLines.map((_,index)=>
              <PaperMark key={"internal"+index} {...markProps} kind="internal" index={index} ink={colors?.internals[index]}/>)}
            <FinishMarks piece={piece} marks={paper?.finishMarks} highlight={highlights.get(piece.id)} unit={unit}
              interactive={finishInteraction} onSelect={chooseFinish} onEdit={onEditFinish} onDrag={beginFinishDrag} move={finishMove}/>
            {active && tool === "select" && (handle?.kind === "edge" || handle?.kind === "control")
              && shown.curves?.[handle.index] && (() => {
                const index = handle.index, [a,c,b] = edgeOf(shown,index);
                return <ControlHandles points={[a,...curveControls(c),b]} kind="control" piece={piece} index={index} unit={unit} onKeyDown={nodeKeys}/>;
              })()}
            {active && tool === "select" && ["internal","internalControl","internalVertex"].includes(handle?.kind)
              && Array.isArray(shown.internalLines?.[handle.index]) && internalLinePath(shown.internalLines[handle.index]) &&
              <ControlHandles points={shown.internalLines[handle.index]} kind="internalControl" piece={piece} index={handle.index} unit={unit} onKeyDown={nodeKeys} colors={colors?.internalVertices[handle.index]}/>}
            {(active && tool === "select" && !selectedFinish || constraint || ["fillet","chamfer","trash"].includes(tool)) && shown.vertices.map(([px,py],index) => {
              const selectedPoint = handle?.kind === "vertex" && handle.index === index;
              const part = {id:piece.id,kind:"vertex",index};
              return <g key={index}><circle cx={px} cy={py} r={(selectedPoint ? 4.3 : 3.1)*unit}
                className={'studio-point'+(selectedPoint ? ' current' : '')} data-constraint-state={colors?.strokes[0].vertices[index]}/>
                <circle cx={px} cy={py} r={8*unit} className="studio-point-hit" data-kind="vertex"
                  data-piece={piece.id} data-index={index} role="button" tabIndex={tool === "select" || inspect ? 0 : -1}
                  aria-label={piece.name+" · sommet "+(index+1)}
                  onKeyDown={e => nodeKeys(e,piece,part,[px,py])}/></g>;
            })}
            {(active || workingLink || tool==="trim") && (shown.sketchEditing || shown.sketchLoop || shown.sketchStrokes?.length>0) && ["select","trash","trim","dimension","transform","project-trace"].includes(tool) && <DraftEditTargets piece={shown} edgesOnly={tool==="trim"}
              strokes={pieceStrokes(shown)} colors={colors} selected={handle} unit={unit} onSelect={select} onNodeKey={nodeKeys}/>}
            {constraint && (shown.internalLines ?? []).map((line,i)=>Array.isArray(line) && line.length>=2 &&
              <ControlHandles key={i} points={[line[0],line.at(-1)]} kind="internalControl" piece={piece} index={i} unit={unit} onKeyDown={nodeKeys} colors={colors?.internalVertices[i]}/>)}
            {sketch && (constraint || tool==="select" && active && !selectedFinish) && <SketchConstraintMarks piece={shown} unit={unit} first={firstConstraint}
              onRemove={next=>save(piece,next,true)}/>}
            {sketch && dimensions && (tool==="select" || tool==="dimension") && !selectedFinish && !grouped && !paperTool &&
              <DimensionReferencesInk piece={shown} link={workingLink || activeLink}/>}
            {active && dimensions && sketch && (tool==="select" || tool==="dimension") && !selectedFinish && !grouped && !paperTool &&
              <SketchDimensions piece={shown} part={transformPart} origin={[0,0]} unit={unit} link={activeLink}/>}
          </g>;
        })}
        {finishGroups.map(group=><FinishAssemblyPaper key={group.ref.pieceId+":"+group.ref.finishId}
          draft={draft} selection={group.ref} highlights={highlights} cuts={group.cuts} origins={layout.layouts}
          unit={unit} interactive={finishInteraction} onSelect={chooseFinish} onEdit={onEditFinish} move={finishMove}
          active={group===activeFinishGroup} finish={chosenFinish} onContourChange={onEditCollarContour ?? (finishInteraction ? retouchCollar : undefined)}/>)}
        {mountGuide && <MountDrawing guide={mountGuide} hover={mountHover} drag={mountDrag} origins={layout.layouts} unit={unit} draft={draft}/>}
        {frameBox && !paperTool && <g className="studio-resize-frame" transform={'translate('+frameOrigin.join(' ')+')'}>
          <rect x={frameBox.x-10*unit} y={frameBox.y-10*unit} width={frameBox.width+20*unit} height={frameBox.height+20*unit}/>
          {boxCorners(frameBox).map(([cx,cy],i)=>{
            const px=cx+([0,3].includes(i) ? -10 : 10)*unit, py=cy+(i<2 ? -10 : 10)*unit;
            return <g key={i} data-kind="resize" data-index={i} data-piece={selected.id}
              className={'studio-resize-corner '+(i%2===0 ? 'nwse' : 'nesw')}>
              <title>Redimensionner la pièce · Maj pour garder les proportions</title>
              <rect x={px-8*unit} y={py-8*unit} width={16*unit} height={16*unit} fill="transparent"/>
              <rect className="studio-resize-grip" x={px-3*unit} y={py-3*unit} width={6*unit} height={6*unit}/>
            </g>;
          })}
        </g>}
        {modifying && modifyPreview && <g className="sketch-modify-preview" aria-label="Aperçu de la modification">
          {modifyPreview.map(({d,origin},i)=><path key={i} d={d} transform={"translate("+origin.join(" ")+")"}/>)}</g>}
        {creation.active && <SketchCreateOverlay creation={creation} unit={unit}/>}
        {paperTool && <SketchToolOverlay state={paperTool} source={toolSource} origin={layout.layouts.get(toolSource?.id)}
          axis={toolAxis} unit={unit} span={Math.max(width,height)}/>}
        {tool === "circle" && cursor && numeric(diameter) >= (circleUse === "piece" ? .6 : .1) && numeric(diameter) <= 250 &&
          <g className="studio-line-preview">
            <path d={internalLinePath({type:"circle",center:cursor,diameter:numeric(diameter)})}/>
            <circle cx={cursor[0]} cy={cursor[1]} r={2*unit}/>
          </g>}
        {comparedLengths && <line className="studio-sew-link" x1={comparedLengths[0].point[0]} y1={comparedLengths[0].point[1]}
          x2={comparedLengths[1].point[0]} y2={comparedLengths[1].point[1]}/>}
        {drag?.registration && <g className="studio-body-registration" pointerEvents="none" aria-hidden="true"
          transform={"translate("+drag.registration.point.join(" ")+")"}>
          <circle r={5*unit}/><path d={`M${-8*unit} 0H${8*unit}M0 ${-8*unit}V${8*unit}`}/></g>}
      </svg>
      {drag?.registration && <div className="studio-silhouette-hint" role="status">Relâcher pour placer en 3D · {silhouetteFace==="back" ? "dos" : "devant"}</div>}
      {settingsHost ? createPortal(<>{pieceActions}{draftActions}</>,settingsHost) : !objectsVisible && pieceActions}
      <div className="studio-paper-zoom">
        <button type="button" title="Couleurs des tissus" aria-label="Couleurs des tissus" aria-pressed={fabricColors}
          onClick={()=>setFabricColors(value=>!value)}><Palette size={15}/></button>
        {avatarOutline && <><button type="button" title="Silhouette du mannequin à l’échelle" aria-label="Silhouette du mannequin à l’échelle"
          aria-pressed={showAvatar} onClick={()=>setShowAvatar(value=>!value)}><UserRound size={15}/></button>
          <details className="studio-silhouette-options" ref={silhouetteMenu}><summary aria-label="Options de la silhouette" title="Options de la silhouette"><ChevronDown size={12}/></summary>
            <div><label>Face de la silhouette<select value={paperFace} onChange={event=>{setPaperFace(event.target.value);setShowAvatar(true);}}>
              <option value="">Selon la pièce{!paperFace && (silhouetteFace==="back" ? " · dos" : " · devant")}</option>
              <option value="front">Devant</option><option value="back">Dos</option></select></label>
              <button type="button" onClick={frameSilhouette}><Focus size={14}/>Cadrer silhouette et pièces</button></div>
          </details></>}
        {sketch && <label className="studio-grid-step" title="Aimantation de la grille · Alt pour tracer librement">
          <Magnet size={14} aria-hidden="true"/><select aria-label="Aimantation de la grille" value={snapStep} onChange={e=>setSnapStep(Number(e.target.value))}>
            <option value="0">Libre</option><option value="0.1">1 mm</option><option value="0.5">5 mm</option><option value="1">1 cm</option>
          </select>
        </label>}
        <button type="button" title="Marges, droit-fil et repères" aria-label="Marges, droit-fil et repères"
          aria-pressed={paperDetails} onClick={()=>{setPaperDetails(!paperDetails);if (handle?.kind==="paperMark") setChoice(null);}}><Layers size={15}/></button>
        <button type="button" title="Réduire le patron" aria-label="Réduire le patron" onClick={()=>setView({...camera,unit:Math.min(5,unit*1.25)})}><Minus size={15}/></button>
        <button type="button" title="Agrandir le patron" aria-label="Agrandir le patron" onClick={()=>setView({...camera,unit:Math.max(.016,unit/1.25)})}><Plus size={15}/></button>
        <button type="button" title={selectedFinish ? "Cadrer la finition et ses coupes" : "Cadrer les pièces"}
          aria-label={selectedFinish ? "Cadrer la finition et ses coupes" : "Cadrer les pièces"} onClick={framePattern}><Focus size={15}/></button>
      </div>
      <div className="studio-scale-bar"><i style={{width: scaleBar/unit}}/>{format(scaleBar)} cm</div>
    </div>
    {sketch && tool==="select" && !paperTool && !selectedFinish && <div className="studio-sketch-actions" role="group" aria-label="Édition de l’esquisse">
      <button type="button" aria-pressed={dimensions} onClick={()=>setDimensions(!dimensions)} title="Afficher les dimensions de la sélection"><Ruler size={14}/>Cotes</button>
      <button type="button" aria-pressed={paperTool?.mode==="measure"} onClick={()=>beginPaperTool("measure")}>Mesurer</button>
      <button type="button" aria-pressed={paperTool?.mode==="mirror"} disabled={busy || !pieces.length}
        onClick={()=>beginPaperTool("mirror")}><FlipHorizontal2 size={14}/>Symétrie de tracé</button>
      {!paperTool && <>
      <button type="button" className="studio-multiple" aria-pressed={multiSelect} title="Sélection multiple · Maj + clic"
        onClick={()=>{onMultiSelect(!multiSelect);setChoice(null);svg.current.focus({preventScroll:true});}}><SquareDashedMousePointer size={14}/>Sélection multiple</button>
      <StudioClipboard project={project} selection={handle ?? (selected && {kind:"body",id:selected.id})}
        pieceIds={grouped ? members : undefined} layouts={layout.layouts} busy={busy} active={sketch && tool==="select"}
        svg={svg} commit={commit} onError={setError} onMessage={onMessage} onSelect={(id,part,ids)=>{
          onSelectPiece(id,ids);setChoice(part ?? null);setView(null);onMultiSelect(false);
        }}/>
      {!grouped && selected && <StudioTransformInspector piece={selected} selection={transformPart}
        busy={busy} onSave={saveTransform} onMirrorCopy={saveMirrorCopy} error={error}/>}
      </>}
    </div>}
    {!context && paperOptions}
    {!context && dimensionOptions}
    {sketch && dimensions && (!context || currentCommand==="select") && !paperTool && !grouped && tool==="select" && lengthOptions}
    {!context && paperTool && error && <p className="studio-tool-error" role="alert">{error}</p>}
    {!paperTool && <>
    {(!context || currentCommand==="select" || tool==="curve" && arc || tool==="internal" && lineStart) && <div className="studio-paper-status">
      {activeXY && error && <span role="alert">{error}</span>}
      {activeXY ? <Coordinates label={pointLabel}
        point={activeXY} action="Déplacer" disabled={busy} onSubmit={xy => drop(selected,handle,xy)}/>
        : <span role={error ? "alert" : "status"}>{error || hint}</span>}
      {selectedInk && <span className="sketch-ink-legend" aria-label="État du trait sélectionné">
        <span data-constraint-state={selectedInk}><i aria-hidden="true"/>{constraintLabels[selectedInk]}</span>
      </span>}
      {tool === "draw" && open && <button type="button" disabled={busy || !canCloseDrawing(open)} onClick={closeCurrentStroke}>Boucler le tracé</button>}
      {tool === "curve" && open && !arc && <button type="button" disabled={busy || !canCloseDrawing(open,true)}
        onClick={()=>addCurve(open.vertices[0],true,true)}>Courber le bord de fermeture</button>}
      {tool === "curve" && arc && <button type="button" onClick={()=>{setArcDraft(null);setCursor(null);}}>Annuler la courbe</button>}
      {tool === "sew" && first && <button type="button" onClick={()=>setSewStart(null)}>Annuler le choix</button>}
      {tool === "internal" && lineStart && <button type="button" onClick={()=>{setLineStart(null);setCursor(null);}}>Annuler le tracé</button>}
      {handle?.kind === "edge" && <button type="button" disabled={busy} onClick={changeCurve}>{selected.curves?.[handle.index] ? "Redresser" : "Courber"}</button>}
      {(handle?.kind === "edge" && curveControls(selected.curves?.[handle.index]).length<2 ||
        handle?.kind === "internal" && Array.isArray(selected.internalLines[handle.index]) && selected.internalLines[handle.index].length<4) &&
        <button type="button" disabled={busy} onClick={convertToCubic}>Convertir en Bézier</button>}
      {tool === "select" && selected && !selectedFinish && (!settingsHost || grouped || handle && handle.kind!=="body") && <button type="button" className="studio-delete-selection" disabled={busy}
        aria-keyshortcuts="Delete Backspace" title={deleteLabel+" · Suppr / Retour arrière"}
        onClick={()=>removeSelection(handle ?? {id:selected.id,kind:"body"})}><Trash2 size={13}/>{deleteLabel}</button>}
    </div>}
    {!context && drawOptions}
    {(!context || currentCommand==="select") && edgeOptions}
    </>}
  </div>;
}
