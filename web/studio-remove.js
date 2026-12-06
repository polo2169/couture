import { remapFinishEdges } from "./studio-finish-edit.js";
import { curveControls, drawingProject, edgeCount, isDrawingClosed, removeDrawingVertex } from "./custom-drawing-geometry.js";
import { newPieceId } from "./studio-drafting.js";
import { remapSketchConstraints } from "./studio-sketch-constraints.js";
import { tangentJoint } from "./studio-sketch-tangent.js";

export function selectionExists(piece, kind, index, slot=0) {
  if (!piece) return false;
  switch (kind) {
    case "body": return true;
    case "vertex": return Boolean(piece.vertices[index]);
    case "edge": return Number.isInteger(index) && index >= 0 && index < edgeCount(piece);
    case "control": return Boolean(curveControls(piece.curves?.[index])[slot]);
    case "internalControl": return Boolean(Array.isArray(piece.internalLines?.[index]) && slot < piece.internalLines[index].length-2);
    case "internalVertex": return Boolean(Array.isArray(piece.internalLines?.[index]) && (slot === 0 || slot === 1));
    case "internal": return Boolean(piece.internalLines?.[index]);
    case "notch": return Boolean(piece.notches?.[index]);
    case "paperMark": return Boolean(piece.paper?.marks?.[index]);
    default: return false;
  }
}

// Keep the identity of each surviving half-edge, including the edge crossing
// the original vertex zero. Imported paper stores matching cyclic stations.
function portion(piece, order, closed = false) {
  const next = {...piece, closed, vertices:order.map(i=>piece.vertices[i]), curves:{}};
  const edges = new Map(order.slice(0,edgeCount(next)).map((old,i)=>[old,i]));
  if (piece.sketchConstraints) next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
    if (ref.kind!=="edge" && ref.kind!=="vertex") return [ref];
    const index=ref.kind==="edge" ? edges.get(ref.index) : order.indexOf(ref.index);
    return index>=0 ? [{...ref,index}] : [];
  });
  for (const [old,i] of edges) {
    if (piece.curves?.[old]) next.curves[i] = piece.curves[old];
  }
  if (piece.finishes) next.finishes = remapFinishEdges(piece.finishes,i=>edges.has(i) ? [edges.get(i)] : []);
  if (piece.notches) next.notches = piece.notches.flatMap(n=>edges.has(n.edge) ? [{...n,edge:edges.get(n.edge)}] : []);
  if (piece.paper) {
    const n = piece.paper.vertices.length;
    const times = order.map(i=>(piece.paperPositions?.[i] ?? i)%n);
    next.paperPositions = times.map(t=>t < times[0] ? t+n : t);
  }
  return next;
}

export function appendSketchVertex(piece, xy) {
  const next = {...piece,vertices:[...piece.vertices,xy]};
  if (piece.paper) {
    const times = piece.paperPositions ?? piece.vertices.map((_,i)=>i);
    const station = times.length ? (times.at(-1)+times[0]+piece.paper.vertices.length)/2 : 0;
    next.paperPositions = [...times,station];
  }
  return next;
}

export function closeSketch(piece) {
  const closed = {...piece,closed:true};
  if (!piece.paper || !piece.paperPositions) return closed;
  // Restore the reference seam's origin so that a fold is again its last edge.
  const n = piece.paper.vertices.length;
  const stations = piece.paperPositions.map(t=>t%n);
  const start = stations.indexOf(Math.min(...stations));
  const order = piece.vertices.map((_,i)=>(i+start)%piece.vertices.length);
  return portion(closed,order,true);
}

function removeEdge(project, piece, edge, sheetOrigin) {
  const indices = piece.vertices.map((_,i)=>i);
  if (isDrawingClosed(piece)) {
    const opened = portion(piece,[...indices.slice(edge+1),...indices.slice(0,edge+1)]);
    return drawingProject(project,piece,opened);
  }
  const runs = [indices.slice(0,edge+1),indices.slice(edge+1)].filter(run=>run.length>1);
  if (!runs.length) return drawingProject(project,piece,null);
  const first = portion(piece,runs[0]);
  if (sheetOrigin) first.sheetOrigin = sheetOrigin;
  const result = drawingProject(project,piece,first);
  if (runs.length===1) return result;
  if (project.settings.customPieces.length >= 24) throw new Error("Ce bord séparerait le tracé en deux et dépasserait les 24 pièces.");
  const other = portion(piece,runs[1]);
  // A separated stroke carries only its own geometry and edge marks. The
  // original panel keeps its internal markings, material and cutting template.
  const second = {id:newPieceId(), name:piece.name.slice(0,53)+" · suite", closed:false, quantity:1,
    vertices:other.vertices, curves:other.curves, notches:other.notches, sheetOrigin:first.sheetOrigin, allowance:piece.allowance};
  if (other.sketchConstraints) second.sketchConstraints=other.sketchConstraints.filter(rule=>rule.refs.every(r=>r.kind==="edge" || r.kind==="vertex"));
  if (second.vertices.length>128) throw new Error("Le second tracé dépasserait la limite de 128 sommets d’une esquisse libre.");
  return drawingProject(result,second,second);
}

function removeVertex(project, piece, index) {
  if (piece.vertices.length===1) return drawingProject(project,piece,null);
  if (isDrawingClosed(piece) && piece.vertices.length===2)
    return drawingProject(project,piece,portion(piece,[1-index]));
  if (isDrawingClosed(piece) && piece.vertices.length===3) {
    // The remaining two vertices still share one original edge.
    return drawingProject(project,piece,portion(piece,[(index+1)%3,(index+2)%3]));
  }
  const next = removeDrawingVertex(piece,index);
  const changed = drawingProject(project,piece,next);
  if (!isDrawingClosed(piece)) return changed;
  const before = (index+piece.vertices.length-1)%piece.vertices.length;
  function renumber(ref) {
    if (ref.pieceId !== piece.id) return ref;
    if (ref.edge === index || ref.edge === before) return null;
    return {...ref,edge:ref.edge-Number(ref.edge>index)};
  }
  changed.settings.customSeams = (project.settings.customSeams ?? []).flatMap(s=>{
    const a=renumber(s.a), b=renumber(s.b);
    return a && b ? [{...s,a,b}] : [];
  });
  return changed;
}

export function removePatternSelection(project, {id,kind,index,slot=0}, sheetOrigin) {
  const piece = project.settings.customPieces.find(p=>p.id===id);
  if (!selectionExists(piece,kind,index,slot)) return project;
  if (kind==="body") return drawingProject(project,piece,null);
  if (kind==="vertex") return removeVertex(project,piece,index);
  if (kind==="edge") return removeEdge(project,piece,index,sheetOrigin);
  const next = {...piece};
  if (kind === "control") {
    next.curves = {...piece.curves};
    if (piece.sketchConstraints) next.sketchConstraints=piece.sketchConstraints.filter(rule=>{
      const joint=tangentJoint(piece,rule);
      return joint?.curve!==index || joint.slot!==slot;
    });
    const controls = curveControls(piece.curves[index]);
    if (controls.length === 2) next.curves[index] = controls[1-slot];
    else delete next.curves[index];
  } else if (kind === "internalControl") {
    next.internalLines = piece.internalLines.map((line,i)=>i===index ? line.filter((_,k)=>k!==slot+1) : line);
  } else if (kind === "paperMark") {
    next.paper = {...piece.paper,marks:piece.paper.marks.filter((_,i)=>i!==index)};
  } else {
    const field = kind === "notch" ? "notches" : "internalLines";
    next[field] = piece[field].filter((_,i)=>i!==index);
    if (field==="internalLines" && piece.sketchConstraints) next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
      if (ref.kind!=="internal" && ref.kind!=="internalVertex") return [ref];
      return ref.index===index ? [] : [{...ref,index:ref.index-Number(ref.index>index)}];
    });
  }
  return drawingProject(project,piece,next);
}
