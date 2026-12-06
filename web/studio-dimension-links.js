import { edgeCount } from "./custom-drawing-geometry.js";
import { pieceStrokes } from "./studio-sketch-strokes.js";
import { selectionTrace, sizeTraceLength, traceLength } from "./studio-trace-tools.js";

const tolerance=.0006; // centimetres, below the precision of the displayed dimensions
const piecesOf=p=>p?.settings?.customPieces ?? [];
const linksOf=p=>p?.settings?.dimensionLinks ?? [];
const resolvedFrom=new WeakMap();

function reference(ref) {
  const pieceId=ref?.pieceId ?? ref?.id;
  if (typeof pieceId!=="string" || !["edge","draftEdge","internal"].includes(ref.kind) ||
      !Number.isInteger(ref.index) || ref.index<0 ||
      (ref.kind==="draftEdge" && (!Number.isInteger(ref.stroke) || ref.stroke<0)))
    throw new Error("Choisis un bord ou un tracé interne pour la cote.");
  return {pieceId,kind:ref.kind,index:ref.index,...(ref.kind==="draftEdge" && {stroke:ref.stroke})};
}

export function dimensionKey(ref) {
  if (!ref) return "";
  const stroke=ref.kind==="draftEdge" ? ref.stroke : 0;
  return [ref.pieceId ?? ref.id,ref.kind==="draftEdge" ? "edge" : ref.kind,stroke,ref.index].join("/");
}

function traceOf(piece,ref) {
  if (!piece) return null;
  if (ref.kind==="edge" && (ref.index>=edgeCount(piece) || ref.index<0)) return null;
  return selectionTrace(piece,ref);
}

export function dimensionLength(project,ref) {
  const part=reference(ref);
  const piece=piecesOf(project).find(p=>p.id===part.pieceId);
  const trace=traceOf(piece,part);
  if (!trace) throw new Error("Le tracé de cette cote n’existe plus.");
  return traceLength(trace);
}

export function findDimensionLink(project,target) {
  return linksOf(project).find(link=>dimensionKey(link.target)===dimensionKey(target));
}

// Sketch validation can turn a temporary edge into a contour edge or an internal line.
// On a topology edit, follow only an unambiguous surviving trace, never a reused index.
export function dimensionRefsOnPiece(piece) {
  const drawing=piece.closed===false && (piece.sketchEditing || piece.sketchLoop || piece.sketchStrokes?.length);
  const refs=[];
  pieceStrokes(piece).forEach((part,stroke)=>{
    for (let index=0;index<edgeCount(part);index++) refs.push({pieceId:piece.id,index,
      ...(drawing ? {kind:"draftEdge",stroke} : {kind:"edge"})});
  });
  const point=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite);
  (piece.internalLines??[]).forEach((line,index)=>{
    const valid=Array.isArray(line) ? line.length>=2 && line.length<=4 && line.every(point) :
      point(line?.center) && (line.type==="circle" ? line.diameter>0 && Number.isFinite(line.diameter) :
      line.type==="ellipse" && point(line.radii) && line.radii.every(r=>r>0));
    if(valid)refs.push({pieceId:piece.id,kind:"internal",index});
  });
  return refs;
}

function topology(piece,kind) {
  if (kind==="internal") return piece.internalLines?.length??0;
  return [piece.closed!==false,Boolean(piece.sketchLoop),...pieceStrokes(piece).map(s=>s.vertices.length)].join("/");
}

function sameTrace(a,b) {
  if (!a || !b) return false;
  if (!Array.isArray(a) || !Array.isArray(b)) return JSON.stringify(a)===JSON.stringify(b);
  if (a.length!==b.length) return false;
  const matches=(p,q)=>Math.abs(p[0]-q[0])<1e-5 && Math.abs(p[1]-q[1])<1e-5;
  return a.every((p,i)=>matches(p,b[i])) || a.every((p,i)=>matches(p,b[b.length-i-1]));
}

function followReference(before,after,ref) {
  if (!after) return null;
  const current=traceOf(after,ref);
  if (!before || before===after) return current ? ref : null;
  const original=traceOf(before,ref);
  if (!original) return null;
  if (sameTrace(original,current)) return ref;
  if (topology(before,ref.kind)===topology(after,ref.kind) && current) return ref;
  const matches=dimensionRefsOnPiece(after).filter(r=>sameTrace(original,traceOf(after,r)));
  return matches.length===1 ? matches[0] : null;
}

function followLinks(prior,project,links) {
  const oldPieces=new Map(piecesOf(prior).map(p=>[p.id,p]));
  const pieces=new Map(piecesOf(project).map(p=>[p.id,p]));
  const previous=new Map(linksOf(prior).map(link=>[dimensionKey(link.target),link]));
  const follow=ref=>followReference(oldPieces.get(ref.pieceId),pieces.get(ref.pieceId),ref);
  let changed=false;
  const kept=[];
  for (const link of links) {
    const old=previous.get(dimensionKey(link.target));
    if (link!==old && (!old || JSON.stringify(old)!==JSON.stringify(link))) {kept.push(link);continue;}
    const target=follow(link.target), sources=link.sources.map(follow);
    if (!target || sources.some(s=>!s)) {changed=true;continue;}
    if (target===link.target && sources.every((s,i)=>s===link.sources[i])) kept.push(link);
    else {changed=true;kept.push({...link,target,sources});}
  }
  return changed ? kept : links;
}

function dependencyOrder(links) {
  const targets=new Map(links.map(link=>[dimensionKey(link.target),link]));
  if (targets.size!==links.length) throw new Error("Un tracé ne peut être piloté que par une cote.");
  const chain=[], ordered=new Set(), visiting=new Set();
  function visit(key) {
    if (ordered.has(key) || !targets.has(key)) return;
    if (visiting.has(key)) throw new Error("Cette liaison formerait une référence circulaire entre les cotes.");
    visiting.add(key);
    const link=targets.get(key);
    for (const ref of link.sources) visit(dimensionKey(ref));
    visiting.delete(key);ordered.add(key);chain.push(link);
  }
  for (const key of targets.keys()) visit(key);
  return chain;
}

function expectedLength(link,pieces) {
  const sum=link.sources.reduce((total,ref)=>{
    const trace=traceOf(pieces.get(ref.pieceId),ref);
    if (!trace) throw new Error("Une référence de la cote est introuvable.");
    return total+traceLength(trace);
  },0);
  const length=sum*link.factor+link.offset;
  if (!(Number.isFinite(length) && length>=.05))
    throw new Error("La formule doit donner une longueur d’au moins 0,05 cm.");
  return length;
}

function pivotFor(piece,ref,trace,related) {
  if (!Array.isArray(trace) || ref.kind==="internal") return undefined;
  const counts=[0,0],ends=[trace[0],trace.at(-1)];
  for (const other of related.values()) {
    if (other.pieceId!==ref.pieceId || other.kind==="internal" || dimensionKey(ref)===dimensionKey(other)) continue;
    const points=traceOf(piece,other);
    if (!Array.isArray(points)) continue;
    ends.forEach((p,i)=>{
      if ([points[0],points.at(-1)].some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<1e-6)) counts[i]++;
    });
  }
  return ends[counts[1]>counts[0]?1:0];
}

function withLinks(project,links) {
  if (links===linksOf(project)) return project;
  const settings={...project.settings};
  if (links.length) settings.dimensionLinks=links;
  else delete settings.dimensionLinks;
  return {...project,settings};
}

export function resolveDimensionLinks(previous,candidate) {
  const links=linksOf(candidate);
  if (!Array.isArray(links)) throw new Error("Les cotes liées du projet doivent former une liste.");
  if (!links.length || previous===candidate || (previous && resolvedFrom.get(candidate)===previous)) return candidate;
  if (previous?.settings.customPieces===candidate.settings.customPieces && previous?.settings.dimensionLinks===links) return candidate;
  if (!previous || previous.settings.dimensionLinks!==links) {
    for (const link of links) {
      if (!link || !Array.isArray(link.sources) || !link.sources.length || !Number.isFinite(link.factor) ||
          link.factor<=0 || !Number.isFinite(link.offset)) throw new Error("Une formule de cote est incomplète dans le projet.");
      for (const ref of [link.target,...link.sources]) {
        reference(ref);
        if (!ref.pieceId) throw new Error("La pièce d’une référence de cote est manquante.");
      }
    }
  }
  const actual=previous ? followLinks(previous,candidate,links) : links;
  let result=withLinks(candidate,actual);
  const ordered=dependencyOrder(actual);
  const pieces=new Map(piecesOf(candidate).map(p=>[p.id,p])), related=new Map();
  const free=new Map(), targets=new Set(actual.map(l=>dimensionKey(l.target)));
  for (const link of actual) for (const ref of [link.target,...link.sources]) {
    const key=dimensionKey(ref);
    if (!targets.has(key) && !free.has(key)) free.set(key,dimensionLength(candidate,ref));
    related.set(key,ref);
  }
  let changed=false;
  for (const link of ordered) {
    const target=link.target,piece=pieces.get(target.pieceId);
    const length=expectedLength(link,pieces),trace=traceOf(piece,target);
    if (!trace) throw new Error("Le tracé à piloter est introuvable.");
    if (Math.abs(traceLength(trace)-length)<=tolerance) continue;
    const next=sizeTraceLength(piece,target,length,pivotFor(piece,target,trace,related));
    pieces.set(piece.id,next);changed=true;
  }
  if (changed) {
    // Shared sketch vertices or an existing geometric constraint can also move a
    // different trace. Reject incompatible equations atomically, retaining the drivers.
    const disturbed=[...free].some(([key,value])=>{
      const ref=related.get(key);
      return Math.abs(traceLength(traceOf(pieces.get(ref.pieceId),ref))-value)>tolerance;
    });
    if (disturbed || actual.some(link=>Math.abs(traceLength(traceOf(pieces.get(link.target.pieceId),link.target))-expectedLength(link,pieces))>tolerance))
      throw new Error("Ces cotes déplaceraient un même sommet de façon incompatible. Choisis un autre tracé ou détache la cote concernée.");
    result={...result,settings:{...result.settings,customPieces:piecesOf(candidate).map(p=>pieces.get(p.id))}};
  }
  if (previous) resolvedFrom.set(result,previous);
  return result;
}

export function setDimensionLink(project,definition) {
  function normalize(ref) {
    const part=reference(ref),piece=piecesOf(project).find(p=>p.id===part.pieceId);
    if (piece?.closed===false && (piece.sketchEditing || piece.sketchLoop || piece.sketchStrokes?.length) && part.kind==="edge")
      return {...part,kind:"draftEdge",stroke:0};
    return part;
  }
  const target=normalize(definition.target);
  const sources=(definition.sources??[]).map(normalize);
  const factor=definition.factor??1,offset=definition.offset??0;
  if (!sources.length) throw new Error("Choisis au moins un tracé de référence.");
  if (new Set(sources.map(dimensionKey)).size!==sources.length) throw new Error("Chaque tracé de référence doit être choisi une seule fois.");
  if (!(Number.isFinite(factor) && factor>0 && Number.isFinite(offset))) throw new Error("Indique un coefficient positif et un décalage fini.");
  const name=String(definition.name??"").trim();
  const link={target,sources,factor,offset,...(name && {name})};
  const others=linksOf(project).filter(l=>dimensionKey(l.target)!==dimensionKey(target));
  return resolveDimensionLinks(project,withLinks(project,[...others,link]));
}

export function removeDimensionLink(project,target) {
  const links=linksOf(project), kept=links.filter(link=>dimensionKey(link.target)!==dimensionKey(target));
  return links.length===kept.length ? project : withLinks(project,kept);
}
