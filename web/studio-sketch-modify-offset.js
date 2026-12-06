import { curveAt, edgeCount, isDrawingClosed, measureDrawingEdge } from "./custom-drawing-geometry.js";
import { newPieceId } from "./studio-drafting.js";
import { selectionTrace } from "./studio-trace-tools.js";

const delta = (a,b) => [a[0]-b[0],a[1]-b[1]];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1];
const length = a => Math.hypot(...a);
const rounded = p => p.map(n=>Math.round(n*1e5)/1e5);
const collapse = () => new Error("Cette distance fait disparaître ou se replier une partie du tracé. Réduis le décalage.");
const area = points => points.reduce((sum,[x,y],i)=>{
  const [u,v]=points[(i+1)%points.length];
  return sum+x*v-y*u;
},0)/2;

function parallel(points,closed,distance) {
  const count=points.length;
  const normals=points.slice(0,closed ? count : count-1).map((point,i)=>{
    const [dx,dy]=delta(points[(i+1)%count],point), len=Math.hypot(dx,dy);
    if (len<1e-8) throw collapse();
    return [-dy/len,dx/len];
  });
  // Intersection of the two displaced straight spans, including a concave corner.
  const shifted=points.map((point,i)=>{
    const a=normals[i-1] ?? (closed ? normals.at(-1) : normals[0]);
    const b=normals[i] ?? a, divisor=1+dot(a,b);
    if (divisor<1e-7) throw collapse();
    return point.map((v,k)=>v+distance*(a[k]+b[k])/divisor);
  });
  normals.forEach((normal,i)=>{
    const forward=[normal[1],-normal[0]];
    if (dot(delta(shifted[(i+1)%count],shifted[i]),forward)<=1e-6) throw collapse();
  });
  return shifted;
}

// Fit editable cubic spans to parallel samples. A parallel to a Bézier or ellipse
// is generally not another Bézier or ellipse. Split until the residual is <0.015 cm.
function fit(points) {
  const a=points[0], b=points.at(-1);
  if (points.length===2) return [[a,b]];
  const stations=[0];
  for (let i=1;i<points.length;i++) stations.push(stations[i-1]+length(delta(points[i],points[i-1])));
  const times=stations.map(s=>s/stations.at(-1));
  if (points.length===3) {
    const t=times[1], u=1-t;
    return [[a,points[1].map((v,k)=>(v-u*u*a[k]-t*t*b[k])/(2*u*t)),b]];
  }
  let aa=0, ab=0, bb=0;
  const ac=[0,0], bc=[0,0];
  for (let i=1;i<points.length-1;i++) {
    const t=times[i], u=1-t, x=3*u*u*t, y=3*u*t*t;
    aa+=x*x; ab+=x*y; bb+=y*y;
    for (let k=0;k<2;k++) {
      const remainder=points[i][k]-u**3*a[k]-t**3*b[k];
      ac[k]+=x*remainder; bc[k]+=y*remainder;
    }
  }
  const det=aa*bb-ab*ab;
  if (Math.abs(det)<1e-12) return points.slice(1).map((p,i)=>[points[i],p]);
  const c=ac.map((v,k)=>(v*bb-bc[k]*ab)/det), d=bc.map((v,k)=>(aa*v-ab*ac[k])/det);
  let worst=0, split=1;
  for (let i=1;i<points.length-1;i++) {
    const error=length(delta(curveAt(a,[c,d],b,times[i]),points[i]));
    if (error>worst) {worst=error; split=i;}
  }
  return worst<.015 ? [[a,c,d,b]] : [...fit(points.slice(0,split+1)),...fit(points.slice(split))];
}

function contourSamples(piece) {
  const runs=Array.from({length:edgeCount(piece)},(_,i)=>measureDrawingEdge(piece,i).points);
  if (!runs.length) throw new Error("Sélectionne un contour comportant au moins un bord.");
  const points=runs.flatMap(run=>run.slice(0,-1));
  if (!isDrawingClosed(piece)) points.push(runs.at(-1).at(-1));
  return {runs,points};
}

function offsetOutline(piece,distance) {
  const closed=isDrawingClosed(piece), {runs,points}=contourSamples(piece);
  const shifted=parallel(points,closed,closed ? -Math.sign(area(points))*distance : distance);
  let start=0;
  return runs.flatMap(run=>{
    const end=start+run.length-1, portion=shifted.slice(start,end+1);
    if (end===shifted.length) portion.push(shifted[0]);
    start=end;
    return fit(portion);
  });
}

function offsetOval(mark,distance) {
  if (mark.type==="circle") {
    const diameter=mark.diameter+2*distance;
    if (diameter<.1 || diameter>250) throw new Error("Le diamètre décalé doit rester compris entre 0,1 et 250 cm.");
    return [{...mark,diameter}];
  }
  const [rx,ry]=mark.radii, minRadius=Math.min(rx,ry)**2/Math.max(rx,ry);
  if (distance<=-minRadius) throw collapse();
  const radians=(mark.angle ?? 0)*Math.PI/180, c=Math.cos(radians), s=Math.sin(radians);
  const steps=Math.max(8,Math.ceil(Math.PI/4*Math.sqrt((Math.max(rx,ry)+Math.abs(distance))/.01)));
  const point=theta=>{
    const u=Math.cos(theta),v=Math.sin(theta), n=[u/rx,v/ry], scale=distance/length(n);
    const x=rx*u+scale*n[0], y=ry*v+scale*n[1];
    return [mark.center[0]+x*c-y*s,mark.center[1]+x*s+y*c];
  };
  return [0,1,2,3].flatMap(q=>fit(Array.from({length:steps+1},(_,i)=>point((q+i/steps)*Math.PI/2))));
}

export function appendMarks(project,piece,marks) {
  const existing=piece.internalLines ?? [];
  if (!marks.length || existing.length+marks.length+(piece.notches?.length ?? 0)>96)
    throw new Error("Cette opération dépasserait les 96 repères de la pièce.");
  const next={...piece,internalLines:[...existing,...marks.map(m=>Array.isArray(m) ? m.map(rounded) : m)]};
  return {project:{...project,settings:{...project.settings,customPieces:project.settings.customPieces.map(p=>p.id===piece.id ? next : p)}},
    pieceId:piece.id,selection:{id:piece.id,kind:"internal",index:existing.length}};
}

function traceOutline(mark) {
  return {closed:false,vertices:[mark[0],mark.at(-1)],
    curves:mark.length===2 ? {} : {0:mark.length===3 ? mark[1] : mark.slice(1,-1)}};
}

function independentOutline(project,source,segments,closed,layouts,guide=false) {
  const pieces=project.settings.customPieces;
  const paths=guide ? segments.map(s=>[s]) : [segments];
  if (pieces.length+paths.length>24) throw new Error("Le décalage dépasserait les 24 éléments du dessin.");
  const origin=p=>layouts?.get(p.id) ?? p.sheetOrigin ?? [0,0];
  const copies=paths.map((path,j)=>{
    const vertices=path.map(segment=>rounded(segment[0])), curves={};
    if (!closed) vertices.push(rounded(path.at(-1).at(-1)));
    if (vertices.length>128) throw new Error("Le contour décalé dépasserait la limite de 128 sommets.");
    path.forEach((segment,i)=>{
      if (segment.length>2) curves[i]=segment.length===3 ? rounded(segment[1]) : segment.slice(1,-1).map(rounded);
    });
    const suffix=" · décalage"+(paths.length>1 ? " "+(j+1) : "");
    return {id:newPieceId(),name:source.name.slice(0,64-suffix.length)+suffix,closed,quantity:1,
      ...(guide && {sketchRole:"projection"}),vertices,curves,sheetOrigin:origin(source)};
  });
  const baseline=pieces.map(p=>p.sheetOrigin ? p : {...p,sheetOrigin:origin(p)});
  const ids=copies.map(p=>p.id), id=ids.at(-1);
  return {project:{...project,settings:{...project.settings,customPieces:[...baseline,...copies]}},
    pieceId:id,selection:{id,kind:"body"},pieceIds:ids};
}

export function offsetSketch(project,piece,selection,distance,layouts) {
  if (!Number.isFinite(distance) || distance===0 || Math.abs(distance)>250)
    throw new Error("Saisis un décalage non nul compris entre −250 et 250 cm.");
  if (selection.kind==="body") return independentOutline(project,piece,offsetOutline(piece,distance),isDrawingClosed(piece),layouts,Boolean(piece.sketchRole));
  const trace=selectionTrace(piece,selection);
  if (!trace) throw new Error("Sélectionne une pièce, un bord ou un tracé interne à décaler.");
  if (!Array.isArray(trace)) return appendMarks(project,piece,offsetOval(trace,distance));
  const closedEdge=selection.kind==="edge" && isDrawingClosed(piece);
  const side=closedEdge ? Math.sign(area(contourSamples(piece).points)) : 1;
  const segments=offsetOutline(traceOutline(trace),side*distance);
  // An outward parallel is a construction guide. The original paper can still
  // be printed without treating the guide as an unfinished fabric piece.
  return closedEdge && distance>0 || selection.kind==="internal" ? appendMarks(project,piece,segments)
    : independentOutline(project,piece,segments,false,layouts,closedEdge || Boolean(piece.sketchRole));
}
