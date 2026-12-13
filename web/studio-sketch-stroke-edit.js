import { curveControls, edgeCount, mapCurveControl, measureDrawingEdge, moveDrawingHandle, moveDrawingVertex, removeDrawingVertex, splitDrawingEdge } from "./custom-drawing-geometry.js";
import { constrainSketchTransform, remapSketchConstraints } from "./studio-sketch-constraints.js";
import { remapFinishEdges } from "./studio-finish-edit.js";
import { tangentJoint } from "./studio-sketch-tangent.js";
import { draftRelations, pieceStrokes } from "./studio-sketch-strokes.js";

const near=(a,b)=>a && b && Math.hypot(a[0]-b[0],a[1]-b[1])<.00001;

export function draftPart(piece,part) {
  if(!piece || piece.closed!==false || !(piece.sketchEditing || piece.sketchLoop || piece.sketchStrokes?.length) || !part)return null;
  if(["draftEdge","draftVertex","draftControl"].includes(part.kind))return part;
  const kind={edge:"draftEdge",vertex:"draftVertex",control:"draftControl"}[part.kind];
  return kind ? {...part,kind,stroke:0} : null;
}

export function draftPartStroke(piece,part) {
  if(!piece || piece.closed!==false || !part || !Number.isInteger(part.stroke) || !Number.isInteger(part.index) || part.index<0)return null;
  const stroke=pieceStrokes(piece)[part.stroke];
  if(!stroke)return null;
  const valid=part.kind==="draftVertex" ? part.index<stroke.vertices.length
    : part.kind==="draftEdge" ? part.index<edgeCount(stroke)
    : part.kind==="draftControl" && Boolean(curveControls(stroke.curves?.[part.index])[part.slot ?? 0]);
  return valid ? stroke : null;
}

function sources(piece) {
  return [{...piece,closed:Boolean(piece.sketchLoop)},...(piece.sketchStrokes ?? [])];
}

function sharedAnchorsMatch(before,after) {
  const anchors=new Map();
  return before.every((s,stroke)=>s.vertices.every((p,i)=>{
    const key=p.join(","), q=after[stroke].vertices[i];
    if(anchors.has(key))return near(anchors.get(key),q);
    anchors.set(key,q);return true;
  }));
}

function saveSources(piece,parts) {
  const [main,...others]=parts;
  const {sketchLoop,sketchStrokes,...rest}=main;
  return {...rest,closed:false,...(main.closed && {sketchLoop:true}),...(others.length && {sketchStrokes:others})};
}

export function splitDraftEdge(piece,part,t) {
  const parts=sources(piece);
  if(!draftPartStroke(piece,part) || part.kind!=="draftEdge" || !(t>0 && t<1))throw new Error("Choisis un point à l’intérieur du bord.");
  if(parts.reduce((count,s)=>count+s.vertices.length,0)>=(piece.paper ? 512 : 128))
    throw new Error("La pièce a atteint sa limite de sommets.");
  parts[part.stroke]=splitDrawingEdge(parts[part.stroke],part.index,t);
  if(piece.sketchRelations)parts[0]={...parts[0],sketchRelations:piece.sketchRelations.flatMap(rule=>
    remapSketchConstraints([rule],ref=>{
      if(ref.stroke!==part.stroke || !["vertex","edge"].includes(ref.kind))return [ref];
      if(ref.kind==="edge" && ref.index===part.index)return [ref,{...ref,index:ref.index+1}];
      return [{...ref,index:ref.index+Number(ref.index>part.index)}];
    }))};
  return saveSources(piece,parts);
}

export function moveDraftHandle(piece,part,xy) {
  if(!draftPartStroke(piece,part) || part.kind==="draftEdge")return piece;
  if(!Array.isArray(xy) || xy.length!==2 || !xy.every(v=>Number.isFinite(v) && Math.abs(v)<=250))
    throw new Error("Les points de la pièce doivent se situer entre −250 et 250 cm.");
  const parts=sources(piece), old=parts[part.stroke];
  if(part.kind==="draftControl") {
    parts[part.stroke]=moveDrawingHandle(old,part.index,part.slot ?? 0,xy);
    return saveSources(piece,parts);
  }
  // Identical anchors on different strokes form a single junction. Apply the
  // affected strokes' constraints before moving either side, retaining the
  // junction when a fixed point or an alignment limits the requested motion.
  const before=old.vertices[part.index];
  const matches=parts.flatMap((s,stroke)=>s.vertices.flatMap((p,index)=>near(p,before) ? [{stroke,index}] : []));
  let target=xy;
  for(const {stroke,index} of matches){
    const s=parts[stroke];
    if(s.sketchConstraints?.length)target=moveDrawingVertex(s,index,target).vertices[index];
  }
  const changes=[];
  for(const {stroke,index} of matches){
    const s=parts[stroke], next=moveDrawingVertex(s,index,target);
    if(!near(next.vertices[index],target))return piece;
    parts[stroke]=next;
    for(let i=0;i<s.vertices.length;i++)if(!near(s.vertices[i],next.vertices[i]))
      changes.push({old:s.vertices[i],next:next.vertices[i]});
  }
  // Secondary anchors moved by the solver can also be junctions.
  for(const [stroke,s] of parts.entries()){
    let next=s;
    for(let i=0;i<s.vertices.length;i++){
      const change=changes.find(c=>near(c.old,s.vertices[i]));
      if(change)next=moveDrawingVertex(next,i,change.next);
    }
    parts[stroke]=next;
  }
  return sharedAnchorsMatch(sources(piece),parts) ? saveSources(piece,parts) : piece;
}

export function transformDraftEdge(piece,part,matrix) {
  const edge={...part,kind:"draftEdge"};
  if(!draftPartStroke(piece,edge))throw new Error("Choisis un bord du tracé en cours.");
  const parts=sources(piece), selected=parts[part.stroke], {index}=part;
  const {sx,sy,dx,dy,cross=0}=matrix;
  const mapped=p=>[sx*p[0]+cross*p[1]+dx,cross*p[0]+sy*p[1]+dy].map(v=>Math.round(v*1e5)/1e5);
  const a=selected.vertices[index], b=selected.vertices[(index+1)%selected.vertices.length];
  const destination=p=>near(p,a) ? mapped(a) : near(p,b) ? mapped(b) : p;
  const result=parts.map((s,stroke)=>{
    const vertices=s.vertices.map(destination), moved=vertices.map((p,i)=>!near(p,s.vertices[i]));
    if(stroke!==part.stroke && !moved.some(Boolean))return s;
    const curves=Object.fromEntries(Object.entries(s.curves ?? {}).map(([i,c])=>{
      if(stroke===part.stroke && +i===index)return [i,mapCurveControl(c,mapped)];
      if(!Array.isArray(c[0]))return [i,c];
      return [i,c.map((p,k)=>{
        const vertex=(+i+k)%vertices.length;
        return moved[vertex] ? p.map((v,axis)=>v+vertices[vertex][axis]-s.vertices[vertex][axis]) : p;
      })];
    }));
    const changed={...s,vertices,curves};
    const driver=stroke===part.stroke ? {kind:"edge",index} : {kind:"vertex",index:moved.indexOf(true)};
    const solved=constrainSketchTransform(s,changed,driver,matrix);
    if(vertices.some((p,i)=>moved[i] && !near(p,solved.vertices[i])))
      throw new Error("Cette transformation déplacerait un sommet contraint.");
    if(s.notches?.length)solved.notches=s.notches.map(n=>{
      if(!s.curves?.[n.edge])return n;
      return {...n,fraction:measureDrawingEdge(solved,n.edge).fraction(measureDrawingEdge(s,n.edge).parameter(n.fraction))};
    });
    if(![...solved.vertices,...Object.values(solved.curves ?? {}).flatMap(curveControls)].every(p=>p.every(v=>Number.isFinite(v) && Math.abs(v)<=250)))
      throw new Error("Les points de la pièce doivent se situer entre −250 et 250 cm.");
    return solved;
  });
  if(!sharedAnchorsMatch(parts,result))throw new Error("Cette transformation séparerait deux sommets raccordés.");
  return saveSources(piece,result);
}

function portion(source,order) {
  const indices=new Map(order.map((old,j)=>[old,j])), edges=new Map(order.slice(0,-1).map((old,j)=>[old,j]));
  const curves=Object.fromEntries([...edges].filter(([old])=>source.curves?.[old]).map(([old,j])=>[j,source.curves[old]]));
  const result={...source,closed:false,vertices:order.map(i=>source.vertices[i]),curves};
  if(source.notches)result.notches=source.notches.flatMap(n=>edges.has(n.edge) ? [{...n,edge:edges.get(n.edge)}] : []);
  if(source.finishes)result.finishes=remapFinishEdges(source.finishes,i=>edges.has(i) ? [edges.get(i)] : []);
  if(source.paperPositions)result.paperPositions=order.map(i=>source.paperPositions[i] ?? null);
  else if(source.paper)result.paperPositions=order;
  return {result,indices,edges};
}

function splitIntoParts(s,index) {
  const sequence=s.vertices.map((_,i)=>i);
  if(s.closed)return [portion(s,[...sequence.slice(index+1),...sequence.slice(0,index+1)])];
  return [sequence.slice(0,index+1),sequence.slice(index+1)].filter(run=>run.length>1).map(run=>portion(s,run));
}

function secondary(s) {
  const {vertices,curves,closed,notches,paperPositions}=s;
  const finishes=s.finishes?.filter(f=>["hem","cuff","collar","topstitch","zipper"].includes(f.type));
  return {vertices,curves,closed,...(notches?.length && {notches}),...(finishes?.length && {finishes}),
    ...(paperPositions && {paperPositions})};
}

function storeRelations(parts,rules) {
  parts.forEach(s=>{delete s.sketchConstraints;});
  delete parts[0].sketchRelations;
  for(const rule of rules){
    const index=rule.refs[0]?.stroke;
    if(index==null)continue;
    if(rule.refs.every(r=>r.stroke===index))
      (parts[index].sketchConstraints ??=[]).push({...rule,refs:rule.refs.map(({stroke,...r})=>r)});
    else (parts[0].sketchRelations ??=[]).push(rule);
  }
}

export function removeDraftPart(piece,part) {
  if(!draftPartStroke(piece,part))return piece;
  const parts=sources(piece).map(s=>({...s})), s=parts[part.stroke], {index}=part;
  let rules=draftRelations(parts);
  if(part.kind==="draftControl"){
    const controls=curveControls(s.curves[index]), slot=part.slot ?? 0, curves={...s.curves};
    if(controls.length===1)delete curves[index];else curves[index]=controls[1-slot];
    parts[part.stroke]={...s,curves};
    rules=rules.filter(rule=>{
      if(!rule.refs.every(r=>r.stroke===part.stroke))return true;
      const joint=tangentJoint(s,rule);
      return joint?.curve!==index || joint.slot!==slot;
    });
  }else{
    let runs;
    const count=s.vertices.length, indices=s.vertices.map((_,i)=>i);
    if(part.kind==="draftEdge")runs=splitIntoParts(s,index);
    else if(count===1)runs=[];
    else if(s.closed && count===2)runs=[portion(s,[1-index])];
    else if(s.closed && count===3)runs=[portion(s,[(index+1)%3,(index+2)%3])];
    else {
      const remaining=indices.filter(i=>i!==index);
      const vertices=new Map(remaining.map((v,j)=>[v,j]));
      const edges=new Map(indices.filter(i=>i<edgeCount(s) && i!==index && (i+1)%count!==index).map(i=>[i,i-Number(i>index)]));
      const result=removeDrawingVertex(s,index);
      if(s.paperPositions && !s.paper)result.paperPositions=s.paperPositions.filter((_,i)=>i!==index);
      runs=[{result,indices:vertices,edges}];
    }
    const removedStroke=!runs.length && part.stroke>0;
    if(runs.length){
      parts[part.stroke]=runs[0].result;
      if(runs[1])parts.push(secondary(runs[1].result));
    }else if(removedStroke)parts.splice(part.stroke,1);
    else parts[0]=portion(s,[]).result;
    const remap=ref=>{
      if(ref.stroke!==part.stroke)return {...ref,stroke:ref.stroke-Number(removedStroke && ref.stroke>part.stroke)};
      if(ref.kind!=="vertex" && ref.kind!=="edge")return ref;
      const match=runs.findIndex(r=>(ref.kind==="edge" ? r.edges : r.indices).has(ref.index));
      if(match<0)return null;
      const run=runs[match];
      return {...ref,stroke:match===0 ? part.stroke : parts.length-1,index:(ref.kind==="edge" ? run.edges : run.indices).get(ref.index)};
    };
    rules=rules.flatMap(rule=>{
      const refs=rule.refs.map(remap);
      return refs.every(Boolean) ? [{...rule,refs}] : [];
    });
  }
  storeRelations(parts,rules);
  return saveSources(piece,parts);
}
