import { canCloseDrawing, curveControls } from "./custom-drawing-geometry.js";
import { appendSketchVertex, closeSketch } from "./studio-remove.js";
import { remapFinishEdges } from "./studio-finish-edit.js";
import { solveSketch } from "./studio-sketch-constraint-solver.js";
import { remapSketchConstraints } from "./studio-sketch-constraints.js";
import { findSketchOutline } from "./studio-sketch-strokes-outline.js";

const samePoint = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1])<.00001;
const validPoint = p => Array.isArray(p) && p.length===2 && p.every(v=>Number.isFinite(v) && Math.abs(v)<=250);

export function pieceStrokes(piece) {
  return [{vertices:piece.vertices,curves:piece.curves ?? {},closed:Boolean(piece.sketchLoop || piece.closed!==false)},
    ...(piece.sketchStrokes ?? [])];
}

export function hasClosedSketchOutline(piece) {
  if(!piece || piece.sketchRole)return false;
  if(piece.closed!==false)return true;
  try {return Boolean(findSketchOutline(pieceStrokes(piece),{closeOpenEnds:false}));}
  catch {return false;}
}

export function draftRelations(parts) {
  const rules=[...(parts[0]?.sketchRelations ?? [])];
  parts.forEach((s,stroke)=>{
    for(const rule of s.sketchConstraints ?? [])rules.push({...rule,refs:rule.refs.map(r=>({...r,stroke}))});
  });
  return rules;
}

function updateStroke(piece,index,stroke) {
  if(index===0){
    const {sketchLoop,...rest}=piece;
    return {...rest,vertices:stroke.vertices,curves:stroke.curves,...(stroke.closed && {sketchLoop:true})};
  }
  const others=[...(piece.sketchStrokes ?? [])];
  others[index-1]=stroke;
  return {...piece,sketchStrokes:others};
}

function checkCapacity(piece,next) {
  const max=piece.paper ? 512 : 128;
  if(pieceStrokes(next).reduce((n,s)=>n+s.vertices.length,0)>max)
    throw new Error("La pièce peut contenir jusqu’à "+max+" sommets pendant le tracé.");
  return next;
}

function checkGuide(piece) {
  if(piece.closed!==false || piece.sketchRole)throw new Error("Choisis une pièce en cours de dessin.");
}

export function appendPieceStroke(piece,shape) {
  checkGuide(piece);
  const stroke={vertices:shape.vertices,curves:shape.curves ?? {},closed:Boolean(shape.closed),
    ...(shape.sketchConstraints?.length && {sketchConstraints:shape.sketchConstraints})};
  if(!stroke.vertices?.length || !stroke.vertices.every(validPoint) || !Object.values(stroke.curves).every(c=>curveControls(c).every(validPoint)))
    throw new Error("Les points de la pièce doivent se situer entre −250 et 250 cm.");
  const strokes=pieceStrokes(piece);
  const abandoned=strokes.findIndex(s=>!s.closed && s.vertices.length<2);
  const index=abandoned<0 ? strokes.length : abandoned;
  const next=updateStroke(piece,index,stroke);
  if(index===0 && stroke.sketchConstraints)next.sketchConstraints=stroke.sketchConstraints;
  return {piece:checkCapacity(piece,next),strokeIndex:stroke.closed ? null : index};
}

export function closeStroke(piece,index,control=null) {
  checkGuide(piece);
  const stroke=pieceStrokes(piece)[index];
  if(!stroke || stroke.closed || !canCloseDrawing(stroke,Boolean(control)))
    throw new Error("Trace au moins trois sommets ou un bord courbe avant de fermer ce tracé.");
  if(control && !curveControls(control).every(validPoint))throw new Error("Les poignées doivent rester entre −250 et 250 cm.");
  const curves=control ? {...stroke.curves,[stroke.vertices.length-1]:control} : stroke.curves;
  return {piece:updateStroke(piece,index,{...stroke,curves,closed:true}),strokeIndex:null};
}

export function addStrokePoint(piece,index,xy,control=null) {
  checkGuide(piece);
  if(!validPoint(xy) || control && !curveControls(control).every(validPoint))
    throw new Error("Les points de la pièce doivent se situer entre −250 et 250 cm.");
  const strokes=pieceStrokes(piece);
  if(index==null){
    const tail=strokes.findIndex(s=>!s.closed && s.vertices.length && samePoint(s.vertices.at(-1),xy));
    if(tail>=0)return {piece,strokeIndex:tail};
    return appendPieceStroke(piece,{vertices:[xy]});
  }
  const stroke=strokes[index];
  if(!stroke || stroke.closed)throw new Error("Choisis le départ du nouveau tracé.");
  const count=stroke.vertices.length;
  if(count>1 && samePoint(stroke.vertices[0],xy))return closeStroke(piece,index,control);
  if(count && Math.hypot(xy[0]-stroke.vertices.at(-1)[0],xy[1]-stroke.vertices.at(-1)[1])<.05)
    throw new Error("Éloigne le nouveau sommet du précédent d’au moins 0,05 cm.");
  const curves=control && count ? {...stroke.curves,[count-1]:control} : stroke.curves;
  // Imported paper assigns a station in the unclosed interval to each new main vertex.
  const next=index===0 && piece.paper ? appendSketchVertex({...piece,curves},xy)
    : updateStroke(piece,index,{...stroke,vertices:[...stroke.vertices,xy],curves,closed:false});
  return {piece:checkCapacity(piece,next),strokeIndex:index};
}

export function removePieceStroke(piece,index) {
  checkGuide(piece);
  const strokes=pieceStrokes(piece);
  if(!strokes[index])return piece;
  if(index===0 && (piece.paper || piece.notches?.length || piece.finishes?.length || piece.sketchConstraints?.length))
    throw new Error("Le tracé principal porte des repères ou des contraintes. Modifie ses bords sur le plan.");
  const remaining=strokes.filter((_,i)=>i!==index);
  const [main,...others]=remaining;
  const {sketchLoop,sketchStrokes,sketchRelations,...rest}=piece;
  const relations=(sketchRelations ?? []).flatMap(rule=>{
    if(rule.refs.some(r=>r.stroke===index && (r.kind==="edge" || r.kind==="vertex")))return [];
    return [{...rule,refs:rule.refs.map(r=>({...r,stroke:Math.max(0,r.stroke-Number(r.stroke>=index))}))}];
  });
  const result={...rest,vertices:main?.vertices ?? [],curves:main?.curves ?? {},...(main?.closed && {sketchLoop:true}),
    ...(others.length && {sketchStrokes:others}),...(relations.length && {sketchRelations:relations})};
  if(index===0 && main){
    for(const key of ["notches","sketchConstraints","finishes","paperPositions"])if(main[key])result[key]=main[key];
  }
  return result;
}

export function finishSketchPiece(piece) {
  checkGuide(piece);
  const {outline,edges,sidesByStroke}=findSketchOutline(pieceStrokes(piece));
  const vertices=outline.map(e=>e.from.xy), curves={}, contour=new Map(), vertexIndices=new Map();
  outline.forEach((side,i)=>{
    vertexIndices.set(side.from,i);
    if(!side.edge)return; // Straight closing edge made by explicit validation of an open outline.
    contour.set(side.edge,{index:i,forward:side.forward});
    const control=side.edge.control;
    if(control)curves[i]=!side.forward && Array.isArray(control[0]) ? [control[1],control[0]] : control;
  });
  const internalLines=[...(piece.internalLines ?? [])], internals=new Map();
  for(const edge of edges){
    if(contour.has(edge))continue;
    internals.set(edge,internalLines.length);
    internalLines.push([edge.a.xy,...curveControls(edge.control),edge.b.xy]);
  }
  const sources=[piece,...(piece.sketchStrokes ?? [])];
  const edgeIndex=(stroke,i)=>{
    const side=sidesByStroke[stroke]?.[i], loc=contour.get(side?.edge);
    return loc && {index:loc.index,forward:side.forward===loc.forward};
  };
  const vertexAt=(stroke,i)=>{
    const list=sidesByStroke[stroke];
    return list && (i===list.length ? list.at(-1)?.to : list[i]?.from);
  };
  const {sketchLoop,sketchStrokes,sketchEditing,sketchRelations,...rest}=piece;
  let next={...rest,vertices,curves,closed:true,...(internalLines.length && {internalLines})};
  const notches=sources.flatMap((s,stroke)=>(s.notches ?? []).map(n=>{
    const loc=edgeIndex(stroke,n.edge);
    if(!loc)throw new Error("Un bord portant un cran doit rester sur le contour.");
    return {...n,edge:loc.index,fraction:loc.forward ? n.fraction : 1-n.fraction};
  }));
  if(notches.length)next.notches=notches;
  if(internalLines.length+notches.length>96)throw new Error("La pièce peut contenir jusqu’à 96 tracés internes et crans.");
  const finishes=[];
  for(const [stroke,s] of sources.entries()){
    if(!s.finishes)continue;
    for(const finish of remapFinishEdges(s.finishes,i=>{
      const loc=edgeIndex(stroke,i);
      if(!loc)throw new Error("Un bord portant une finition doit rester sur le contour.");
      return [loc.index];
    })){
      const previous=finish.id && finishes.find(f=>f.id===finish.id);
      if(previous?.edges && finish.edges)previous.edges=[...new Set([...previous.edges,...finish.edges])];
      else finishes.push(finish);
    }
  }
  if(finishes.length)next.finishes=finishes;
  const rules=draftRelations(sources);
  if(rules.length)next.sketchConstraints=remapSketchConstraints(rules,({stroke,...ref})=>{
    if(ref.kind==="edge"){
      const edge=sidesByStroke[stroke]?.[ref.index]?.edge, loc=contour.get(edge);
      if(!edge)return [];
      return [loc ? {...ref,index:loc.index} : {kind:"internal",index:internals.get(edge)}];
    }
    if(ref.kind!=="vertex")return [ref];
    const node=vertexAt(stroke,ref.index);
    if(vertexIndices.has(node))return [{...ref,index:vertexIndices.get(node)}];
    const edge=sidesByStroke[stroke]?.find(s=>(s.from===node || s.to===node) && internals.has(s.edge))?.edge;
    return edge ? [{kind:"internalVertex",index:internals.get(edge),slot:Number(edge.b===node)}] : [];
  });
  if(sketchRelations?.length){
    const solved=solveSketch(next,next);
    if(!solved)throw new Error("Les contraintes entre les tracés ne permettent pas de valider ce contour.");
    next=solved;
  }
  if(piece.paper)next=closeSketch({...next,paperPositions:reassembledStations(piece,sources,vertices,vertexAt,vertexIndices)});
  return next;
}

function reassembledStations(piece,sources,vertices,vertexAt,vertexIndices) {
  const period=piece.paper.vertices.length, positions=Array(vertices.length);
  for(const [stroke,s] of sources.entries()){
    const times=s.paperPositions ?? (stroke===0 ? s.vertices.map((_,i)=>i) : []);
    times.forEach((value,i)=>{
      if(value==null)return;
      const index=vertexIndices.get(vertexAt(stroke,i));
      if(index===undefined)throw new Error("Raccorde les extrémités du gabarit pour conserver ses repères de coupe.");
      positions[index]=value%period;
    });
  }
  const known=positions.flatMap((p,i)=>p==null ? [] : [i]);
  if(!known.length)throw new Error("Conserve au moins un sommet du gabarit pour retrouver ses repères de coupe.");
  let traveled=0;
  for(let i=0;i<known.length;i++){
    const a=known[i], b=known[(i+1)%known.length], gap=(b-a+positions.length)%positions.length || positions.length;
    const distance=(positions[b]-positions[a]+period)%period || period;
    traveled+=distance;
    for(let k=1;k<gap;k++)positions[(a+k)%positions.length]=(positions[a]+distance*k/gap)%period;
  }
  if(Math.abs(traveled-period)>.00001)throw new Error("Raccorde les sommets du gabarit dans leur ordre pour conserver les repères de coupe.");
  return positions;
}
