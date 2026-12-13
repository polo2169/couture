import { isDrawingClosed } from "./custom-drawing-geometry.js";
import { remapBackNecks } from "./studio-finish-edit.js";
import { transformSubject } from "./studio-transform.js";
import { remapSketchConstraints } from "./studio-sketch-constraints.js";
import { offsetSketch } from "./studio-sketch-modify-offset.js";
import { repeatSketch } from "./studio-sketch-modify-pattern.js";
import { trimSketch } from "./studio-sketch-modify-trim.js";

function tangentArc(a,b,u,v,corner,angle,radius) {
  const sweep=Math.PI-angle;
  const count=Math.ceil(sweep/(radius>35 ? Math.PI/3 : Math.PI/2)-1e-10);
  const turn=Math.sign(u[1]*v[0]-u[0]*v[1]);
  const center=corner.map((p,k)=>p+(u[k]+v[k])*radius/Math.sin(angle));
  const initial=Math.atan2(a[1]-center[1],a[0]-center[0]);
  const handle=4/3*radius*Math.tan(sweep/(4*count));
  const points=[a], controls=[];
  const tangent=p=>[turn*(center[1]-p[1])/radius,turn*(p[0]-center[0])/radius];
  for (let i=1;i<=count;i++) {
    const theta=initial+turn*sweep*i/count, from=points.at(-1);
    const to=i===count ? b : [center[0]+radius*Math.cos(theta),center[1]+radius*Math.sin(theta)];
    const startDirection=tangent(from), endDirection=tangent(to);
    controls.push([from.map((x,k)=>x+handle*startDirection[k]),to.map((x,k)=>x-handle*endDirection[k])]);
    points.push(to);
  }
  return {points,controls};
}

function reshapeCorner(project,piece,index,operation,distance) {
  const {vertices}=piece, count=vertices.length, before=(index+count-1)%count, after=(index+1)%count;
  if (!Number.isInteger(index) || !vertices[index] || count<3 ||
    !isDrawingClosed(piece) && (index===0 || index===count-1)) throw new Error("Choisis un sommet entre deux bords.");
  if (piece.curves?.[before] || piece.curves?.[index]) throw new Error("Choisis un angle formé par deux segments droits.");
  if (!(Number.isFinite(distance) && distance>0)) throw new Error("Saisis une dimension positive en centimètres.");
  const corner=vertices[index], left=vertices[before].map((v,k)=>v-corner[k]), right=vertices[after].map((v,k)=>v-corner[k]);
  const leftLength=Math.hypot(...left), rightLength=Math.hypot(...right);
  const u=left.map(v=>v/leftLength), v=right.map(v=>v/rightLength);
  const angle=Math.acos(Math.max(-1,Math.min(1,u[0]*v[0]+u[1]*v[1])));
  if (!(angle>.001 && angle<Math.PI-.001)) throw new Error("Les segments doivent former un angle.");
  const setback=operation==="fillet" ? distance/Math.tan(angle/2) : distance;
  if (setback>=Math.min(leftLength,rightLength)-.05)
    throw new Error("La dimension dépasse la longueur disponible sur les deux bords.");
  const tangent=direction=>corner.map((x,k)=>x+setback*direction[k]);
  const a=tangent(u), b=tangent(v);
  if (Math.hypot(b[0]-a[0],b[1]-a[1])<.05) throw new Error("Élargis l’angle modifié à au moins 0,05 cm.");
  const arc=operation==="fillet" ? tangentArc(a,b,u,v,corner,angle,distance) : {points:[a,b],controls:[]};
  const added=arc.points.length-1, newEdges=Array.from({length:added},(_,j)=>index+j);
  if (count+added>(piece.paper ? 512 : 128)) throw new Error("La pièce a atteint sa limite de sommets.");
  const edge=e=>e+(e>=index ? added : 0);
  const curves=Object.fromEntries(Object.entries(piece.curves ?? {}).map(([i,c])=>[edge(Number(i)),c]));
  arc.controls.forEach((c,j)=>{curves[index+j]=c;});
  const next={...piece,vertices:[...vertices.slice(0,index),...arc.points,...vertices.slice(index+1)],curves};
  if (piece.notches) next.notches=piece.notches.map(n=>{
    let f=n.fraction;
    if (n.edge===before) f=f*leftLength/(leftLength-setback);
    if (n.edge===index) f=(f*rightLength-setback)/(rightLength-setback);
    if (f < -1e-8 || f>1+1e-8) throw new Error("Un cran se trouve dans l’angle à retirer. Déplace le cran ou réduis la dimension.");
    return {...n,edge:edge(n.edge),fraction:Math.max(0,Math.min(1,f))};
  });
  const mapChain=edges=>edges.flatMap((e,j)=>e===before && (edges[j+1]===index || edges.length===count)
    ? [edge(e),...newEdges] : [edge(e)]);
  if (piece.finishes) next.finishes=piece.finishes.map(f=>{
    if (!["hem","cuff","collar","topstitch","zipper"].includes(f.type)) return f;
    const edges=f.edges ?? [f.edge];
    const {edge:old,...rest}=f;
    return {...rest,edges:mapChain(edges)};
  });
  if (piece.paper) {
    const period=piece.paper.vertices.length, times=piece.paperPositions ?? vertices.map((_,i)=>i);
    const t=times[index], t0=times[before]-(index===0 ? period : 0), t1=times[after]+(after===0 ? period : 0);
    const begin=t-(t-t0)*setback/leftLength, end=t+(t1-t)*setback/rightLength;
    const stations=[...times.slice(0,index),...arc.points.map((_,j)=>begin+(end-begin)*j/added),...times.slice(index+1)];
    // Keep imported paper at the same cyclic stations when rounding its first corner.
    const start=Math.floor(stations[0]/period)*period;
    next.paperPositions=stations.map(s=>s-start);
  }
  if (piece.sketchConstraints) next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
    if (ref.kind==="vertex" && ref.index===index) return [];
    if (ref.kind==="edge" || ref.kind==="vertex") return [{...ref,index:edge(ref.index)}];
    return [ref];
  });
  const settings={...project.settings,customPieces:project.settings.customPieces.map(p=>p.id===piece.id ? next : p)};
  settings.customPieces=remapBackNecks(settings.customPieces,piece.id,mapChain);
  const remap=ref=>ref.pieceId===piece.id ? {...ref,edge:edge(ref.edge)} : ref;
  if (settings.customSeams) settings.customSeams=settings.customSeams.map(s=>({...s,a:remap(s.a),b:remap(s.b)}));
  return {project:{...project,settings},pieceId:piece.id,selection:{id:piece.id,kind:"edge",index}};
}

export function applySketchModification(project,pieceId,selection,operation,options,layouts,fabricOf) {
  const piece=project.settings.customPieces?.find(p=>p.id===pieceId);
  if (!piece || selection?.id && selection.id!==pieceId) throw new Error("Sélectionne la pièce ou le tracé à modifier.");
  const part=transformSubject(selection ?? {kind:"body",id:pieceId});
  if (operation==="trim") return trimSketch(project,piece,part,options?.point,layouts,options?.mode,options?.reverse);
  if (operation==="offset") return offsetSketch(project,piece,part,options,layouts);
  if (operation==="rectangular-pattern" || operation==="circular-pattern")
    return repeatSketch(project,piece,part,operation,options,layouts,fabricOf);
  if (operation!=="fillet" && operation!=="chamfer") throw new Error("Commande d’esquisse inconnue.");
  if (part.kind!=="vertex") throw new Error("Sélectionne le sommet de l’angle à modifier.");
  return reshapeCorner(project,piece,part.index,operation,options);
}
