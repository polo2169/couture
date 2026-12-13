import { relinkFinishes } from "./studio-finish-edit.js";
import { curveControls, drawingProject, edgeCount, edgeOf, isDrawingClosed } from "./custom-drawing-geometry.js";
import { draftPart, removeDraftPart } from "./studio-sketch-stroke-edit.js";
import { removePatternSelection } from "./studio-remove.js";
import { newPieceId } from "./studio-drafting.js";
import { nativeLiningSource } from "./studio-native-lining.js";
import { internalBounds, selectionBounds, transformInternal } from "./studio-transform.js";
import { cleanSketchConstraints, remapSketchConstraints } from "./studio-sketch-constraints.js";
import { appendPieceStroke, pieceStrokes } from "./studio-sketch-strokes.js";

const prefix = "Lisière · esquisse 1\n";
const zero = [0,0];
const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const clone = value => JSON.parse(JSON.stringify(value));
const pieceId = value => typeof value === "string" && /^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(value);
const originOf = (piece, layouts) => layouts?.get(piece.id) ?? piece.sheetOrigin ?? zero;
const midpoint = box => [box.x+box.width/2, box.y+box.height/2];
const internalKinds = ["internal","internalControl","internalVertex"];
const borderKinds = ["edge","control"];
const strokeKinds = ["draftEdge","draftControl"];

export function canCopySketch(selection, pieceIds) {
  return pieceIds?.length>1 || selection?.kind==="body" || internalKinds.includes(selection?.kind) ||
    borderKinds.includes(selection?.kind) || strokeKinds.includes(selection?.kind);
}

function validTrace(mark) {
  if (Array.isArray(mark)) return mark.length >= 2 && mark.length <= 4 && mark.every(point);
  if (!point(mark?.center)) return false;
  return mark.type === "circle" ? Number.isFinite(mark.diameter) && mark.diameter>0
    : mark.type === "ellipse" && point(mark.radii) && mark.radii.every(r=>r>0) && Number.isFinite(mark.angle ?? 0);
}

function asTextError() {
  return new Error("Le presse-papiers ne contient pas une sélection d’esquisse Lisière valide.");
}

export function encodeSketch(payload) {
  return prefix+JSON.stringify(payload);
}

export function cutSketch(project,selection,pieceIds,layouts,fabricOf) {
  const payload=copySketch(project,selection,pieceIds,layouts,fabricOf);
  // Verify a complete round trip before removing anything, including oversized
  // template selections which can exceed the clipboard format's read limit.
  const text=encodeSketch(payload);
  decodeSketch(text);
  const pieces=project.settings.customPieces;
  let next;
  if(payload.kind==="pieces"){
    const ids=new Set(payload.items.map(item=>item.piece.id));
    next=pieces.filter(p=>ids.has(p.id)).reduce((state,p)=>drawingProject(state,p,null),project);
  }else{
    const piece=pieces.find(p=>p.id===selection.id);
    const edge={...selection,kind:payload.internal ? "internal" : strokeKinds.includes(selection.kind) ? "draftEdge" : "edge"};
    const part=draftPart(piece,edge);
    next=part ? drawingProject(project,piece,removeDraftPart(piece,part)) : removePatternSelection(project,edge,originOf(piece,layouts));
  }
  const remaining=next.settings.customPieces;
  const id=remaining.find(p=>p.id===selection?.id)?.id ?? remaining[0]?.id ?? "";
  return {project:next,payload,text,selection:id ? {kind:"body",id} : null,pieceIds:id ? [id] : []};
}

export function decodeSketch(text) {
  if (typeof text !== "string" || !text.startsWith(prefix) || text.length>600000) throw asTextError();
  try {
    const data = JSON.parse(text.slice(prefix.length));
    if (data?.kind === "trace" && validTrace(data.mark)) return data;
    if (data?.kind === "pieces" && data.items?.length > 0 && data.items.length <= 24
      && data.items.every(({piece,origin})=>pieceId(piece.id) && typeof piece.name==="string" &&
        Array.isArray(piece.vertices) && piece.vertices.length<=512 && piece.vertices.every(point) && point(origin))
      && new Set(data.items.map(item=>item.piece.id)).size === data.items.length
      && Array.isArray(data.seams) && data.seams.length<=128) return data;
  } catch { /* The clipboard can contain arbitrary text from another application. */ }
  throw asTextError();
}

// Keep structural joins inside the selection. A copy never uses an edge from the original garment.
export function copySketch(project, selection, pieceIds, layouts, fabricOf) {
  const {customPieces=[],customMounts={},customSeams=[],pieceFabrics={}} = project.settings;
  const ids = new Set(pieceIds?.length>1 ? pieceIds : selection ? [selection.id] : []);
  const pieces = customPieces.filter(p=>ids.has(p.id));
  if (!pieces.length) throw new Error("Sélectionne une pièce, un bord ou un tracé interne à copier.");
  if (pieces.length === 1 && selection?.kind !== "body") {
    const piece = pieces[0];
    const kind=selection?.kind, internal=internalKinds.includes(kind), index=selection?.index;
    const strokeIndex=strokeKinds.includes(kind) ? selection.stroke : 0;
    const source=pieceStrokes(piece)[strokeIndex];
    let mark;
    if (internal) mark = piece.internalLines?.[index];
    if ((borderKinds.includes(kind) || strokeKinds.includes(kind)) &&
        source && Number.isInteger(index) && index>=0 && index<edgeCount({...source,closed:Boolean(source.closed)})) {
      const [a,controls,b] = edgeOf(source,index);
      mark = [a,...curveControls(controls),b];
    }
    if (!validTrace(mark)) throw new Error("Sélectionne une pièce, un bord ou un tracé interne à copier.");
    const ends=[index,(index+1)%source.vertices.length];
    const rules=remapSketchConstraints(strokeIndex===0 ? piece.sketchConstraints : source.sketchConstraints,ref=>{
      if (ref.kind===(internal ? "internal" : "edge") && ref.index===index) return [{kind:"edge",index:0}];
      if (internal && ref.kind==="internalVertex" && ref.index===index) return [{kind:"vertex",index:ref.slot}];
      if (!internal && ref.kind==="vertex" && ends.includes(ref.index)) return [{kind:"vertex",index:ends.indexOf(ref.index)}];
      return [];
    });
    return {kind:"trace",sourceId:piece.id,mark:clone(mark),name:piece.name,...(internal && {internal:true}),
      ...(rules.length && {sketchConstraints:rules})};
  }
  const items = pieces.map(piece=>{
    const materials = new Set(piece.paper?.materialCuts?.length
      ? piece.paper.materialCuts.map(cut=>cut.material) : [piece.paper?.material ?? "fabric"]);
    for (const key of Object.keys(pieceFabrics)) {
      const [material,id] = key.split("/");
      if (id===piece.id) materials.add(material);
    }
    const fabrics = Object.fromEntries([...materials].map(material=>{
      const explicit = pieceFabrics[material+"/"+piece.id];
      return [material,{explicit:Boolean(explicit),spec:fabricOf?.(project,piece.id,material) ?? explicit}];
    }));
    const finishFabrics = Object.entries(pieceFabrics).flatMap(([key,spec])=>{
      const [material,id]=key.split("/");
      return id?.startsWith(piece.id+":") ? [{material,suffix:id.slice(piece.id.length),spec}] : [];
    });
    if (piece.finishes?.some(f=>f.type==="lining")) {
      const explicit=pieceFabrics["lining/"+piece.id];
      fabrics.lining={explicit:Boolean(explicit),spec:fabricOf?.(project,piece.id,"lining") ?? explicit};
    }
    const nativeHost=nativeLiningSource(piece,customPieces);
    return {piece:nativeHost ? {...piece,nativeLiningFor:nativeHost} : piece, origin:originOf(piece,layouts), mount:customMounts[piece.id], fabrics, finishFabrics,
      allowance:piece.allowance ?? project.settings.allowance ?? 1};
  });
  const dimensionLinks=(project.settings.dimensionLinks??[]).filter(link=>
    [link.target,...link.sources].every(ref=>ids.has(ref.pieceId)));
  return clone({kind:"pieces",items,seams:customSeams.filter(s=>ids.has(s.a.pieceId) && ids.has(s.b.pieceId)),
    ...(dimensionLinks.length && {dimensionLinks})});
}

function groupBounds(items) {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for (const {piece,origin} of items) {
    const b = selectionBounds(piece,{kind:"body"});
    const x = origin[0]+(b?.x ?? 0), y = origin[1]+(b?.y ?? 0);
    left = Math.min(left,x); top = Math.min(top,y);
    right = Math.max(right,x+(b?.width ?? 0)); bottom = Math.max(bottom,y+(b?.height ?? 0));
  }
  return {x:left,y:top,width:right-left,height:bottom-top};
}

function copyName(base, taken) {
  const stem = base.replace(/ · copie(?: \d+)?$/u,"");
  for (let n=1;;n++) {
    const suffix = n===1 ? " · copie" : " · copie "+n;
    const name = stem.slice(0,64-suffix.length)+suffix;
    if (!taken.has(name)) return name;
  }
}

function pastePieces(project, payload, layouts, at, fabricOf) {
  const settings = project.settings, originals = settings.customPieces ?? [];
  if (originals.length+payload.items.length > 24) throw new Error("Ce collage dépasserait les 24 pièces du dessin.");
  const oldSeams = settings.customSeams ?? [];
  if (oldSeams.length + payload.seams.length > 128) throw new Error("Ce collage dépasserait les 128 coutures du dessin.");
  const source = groupBounds(payload.items);
  const existing = originals.map(piece=>({piece,origin:originOf(piece,layouts)}));
  const destination = existing.length ? groupBounds(existing) : null;
  const x = at ? at[0]-source.width/2 : destination ? destination.x+destination.width+8 : 0;
  const y = at ? at[1]-source.height/2 : destination?.y ?? 0;
  const ids = new Map(), names = new Set(originals.map(piece=>piece.name));
  const mounts = {...settings.customMounts}, fabrics = {...settings.pieceFabrics};
  const copies = payload.items.map(item=>{
    const piece = clone(item.piece);
    delete piece.sketchEditing;
    const id = newPieceId();
    ids.set(piece.id,id);
    piece.id = id;
    piece.name = copyName(piece.name,names);
    names.add(piece.name);
    piece.sheetOrigin = [item.origin[0]+x-source.x,item.origin[1]+y-source.y];
    if (!piece.paper && item.allowance != null && item.allowance !== (settings.allowance ?? 1)) piece.allowance = item.allowance;
    if (item.mount) mounts[id] = clone(item.mount);
    for (const [material,{explicit,spec}] of Object.entries(item.fabrics ?? {})) {
      if (spec && (explicit || JSON.stringify(spec)!==JSON.stringify(fabricOf?.(project,id,material)))) {
        fabrics[material+"/"+id] = clone(spec);
      }
    }
    for (const itemFabric of item.finishFabrics ?? []) {
      if (!/^[a-z]+$/.test(itemFabric.material) || !/^:[A-Za-z][A-Za-z0-9-]{0,48}-(pocket|shield|facing|collar|stand|cuff|lining)$/.test(itemFabric.suffix)) throw asTextError();
      fabrics[itemFabric.material+"/"+id+itemFabric.suffix]=clone(itemFabric.spec);
    }
    return piece;
  });
  for (const piece of copies) {
    if (piece.nativeLiningFor) {
      const host=ids.get(piece.nativeLiningFor);
      if (host) piece.nativeLiningFor=host;
      else delete piece.nativeLiningFor;
    }
    if (piece.finishes) piece.finishes = relinkFinishes(piece.finishes,id=>ids.get(id));
  }
  const copiedEnd = ref=>{
    if (!ids.has(ref?.pieceId)) throw asTextError();
    return {...ref,pieceId:ids.get(ref.pieceId)};
  };
  // Keep formulas entirely within a copied selection. An independent copy
  // must never drive an edge of the source garment, even across projects.
  const copiedLinks=(payload.dimensionLinks??[]).map(link=>({...link,
    target:copiedEnd(link.target),sources:link.sources.map(copiedEnd)}));
  const joined = payload.seams.map(s=>({...s,a:copiedEnd(s.a),b:copiedEnd(s.b)}));
  // Stable origins preserve the placement of unpinned originals when the auto-layout changes column count.
  const baseline = existing.map(({piece,origin})=>piece.sheetOrigin ? piece : {...piece,sheetOrigin:[...origin]});
  const next = {...project,settings:{...settings,customPieces:[...baseline,...copies],customSeams:[...oldSeams,...joined],
    ...(copiedLinks.length && {dimensionLinks:[...(settings.dimensionLinks??[]),...copiedLinks]}),
    ...(Object.keys(mounts).length && {customMounts:mounts}), ...(Object.keys(fabrics).length && {pieceFabrics:fabrics})}};
  const newIds = copies.map(p=>p.id);
  return {project:next,selection:{id:newIds.at(-1),kind:"body"},pieceIds:newIds};
}

function openStroke(mark, constraints) {
  const [a,...tail] = mark;
  const b = tail.pop(), controls = tail.length===1 ? tail[0] : tail;
  const stroke={closed:false,vertices:[a,b],curves:tail.length ? {0:controls} : {}};
  return constraints?.length ? cleanSketchConstraints({...stroke,sketchConstraints:constraints}) : stroke;
}

function asOpenPiece(project,payload,layouts,at) {
  if (!Array.isArray(payload.mark)) throw new Error("Sélectionne une pièce fermée pour y coller ce repère.");
  const piece={id:"trace",name:"Tracé",quantity:1,...openStroke(payload.mark,payload.sketchConstraints)};
  return pastePieces(project,{kind:"pieces",items:[{piece,origin:zero}],seams:[]},layouts,at);
}

export function appendSketchMark(project,target,mark,traceConstraints) {
  const lines = target.internalLines ?? [];
  if (lines.length+(target.notches?.length ?? 0)>=96) throw new Error("Cette pièce porte déjà 96 crans et tracés internes.");
  const appended = {...target,internalLines:[...lines,mark]};
  if (Array.isArray(traceConstraints) && traceConstraints.length) {
    const rules=remapSketchConstraints(traceConstraints,ref=>{
      if (ref.kind==="edge" && ref.index===0) return [{kind:"internal",index:lines.length}];
      if (ref.kind==="vertex" && (ref.index===0 || ref.index===1)) return [{kind:"internalVertex",index:lines.length,slot:ref.index}];
      return [];
    });
    appended.sketchConstraints=cleanSketchConstraints({...appended,sketchConstraints:[...(target.sketchConstraints ?? []),...rules]}).sketchConstraints;
  }
  const pieces = project.settings.customPieces.map(p=>p===target ? appended : p);
  return {project:{...project,settings:{...project.settings,customPieces:pieces}},
    selection:{id:target.id,kind:"internal",index:lines.length},pieceIds:[target.id]};
}

export function pasteSketch(project, payload, targetId, layouts, at, fabricOf) {
  if (at != null && !point(at)) throw new Error("Saisis deux coordonnées en centimètres.");
  if (payload.kind === "pieces") return pastePieces(project,payload,layouts,at,fabricOf);
  const pieces = project.settings.customPieces ?? [];
  const target = pieces.find(p=>p.id === targetId);
  const editing=target?.sketchEditing && target.closed===false && !target.sketchRole;
  if (!isDrawingClosed(target) && !editing) return asOpenPiece(project,payload,layouts,at);
  const mark=payload.mark, box=internalBounds(mark), center=midpoint(box);
  let position = at;
  if (!position) {
    const bounds=selectionBounds(target), duplicate=target.id===payload.sourceId;
    if (bounds && (isDrawingClosed(target) || target.sketchLoop)) {
      // Keep local coordinates on a different panel if the mark fits. Copies on
      // their source shift toward the interior along each available dimension.
      const inset=duplicate ? midpoint(bounds).map((v,k)=>v<center[k] ? -1 : 1) : zero;
      position=center.map((v,k)=>{
        const start=k===0 ? bounds.x : bounds.y, span=k===0 ? bounds.width : bounds.height;
        const half=(k===0 ? box.width : box.height)/2;
        if (v+inset[k]-half < start || v+inset[k]+half > start+span) return start+span/2;
        return v+inset[k];
      });
    } else {
      const points=Array.isArray(mark) ? mark : [mark.center];
      position=center.map((v,k)=>{
        if (!duplicate) return v;
        if (points.every(p=>p[k]<=249)) return v+1;
        return points.every(p=>p[k]>=-249) ? v-1 : v;
      });
    }
  }
  const placed=transformInternal(mark,{sx:1,sy:1,dx:position[0]-center[0],dy:position[1]-center[1]});
  if (!editing || payload.internal || !Array.isArray(placed)) return appendSketchMark(project,target,placed,payload.sketchConstraints);
  const {piece,strokeIndex}=appendPieceStroke(target,openStroke(placed,payload.sketchConstraints));
  const selection=strokeIndex===0 ? {id:target.id,kind:"edge",index:0}
    : {id:target.id,kind:"draftEdge",stroke:strokeIndex,index:0};
  return {project:{...project,settings:{...project.settings,customPieces:pieces.map(p=>p===target ? piece : p)}},
    selection,pieceIds:[target.id]};
}
