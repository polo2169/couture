import { draftPartStroke } from "./studio-sketch-stroke-edit.js";
import { curveControls, edgeOf, measureDrawingEdge } from "./custom-drawing-geometry.js";
import { appendSketchMark, pasteSketch } from "./studio-clipboard-model.js";
import { circleOutline } from "./studio-shapes.js";
import { internalBounds, mirrorThrough, transformInternal, transformSelection } from "./studio-transform.js";

export function selectionTrace(piece, part) {
  if(part?.kind==="draftEdge"){
    const stroke=draftPartStroke(piece,part);
    return stroke ? selectionTrace(stroke,{kind:"edge",index:part.index}) : null;
  }
  if (part?.kind==="internal") return piece?.internalLines?.[part.index] ?? null;
  if (part?.kind!=="edge" || !piece?.vertices?.[part.index]) return null;
  const [a,c,b]=edgeOf(piece,part.index);
  return [a,...curveControls(c),b];
}

export function traceLength(trace) {
  if (!trace) return 0;
  if (trace.type==="circle") return Math.PI*trace.diameter;
  if (trace.type==="ellipse") {
    // Simpson integrates the speed around a quadrant, also for very thin ellipses.
    const [a,b]=trace.radii, n=128, step=Math.PI/(2*n);
    let sum=a+b;
    for (let i=1;i<n;i++) sum+=(i%2 ? 4 : 2)*Math.hypot(a*Math.sin(i*step),b*Math.cos(i*step));
    return 4*sum*step/3;
  }
  const [a,...rest]=trace, b=rest.pop();
  return measureDrawingEdge({vertices:[a,b],closed:false,curves:{0:rest.length===1 ? rest[0] : rest.length ? rest : null}},0).length;
}

export function sizeTraceLength(piece, part, length, pivot) {
  const trace=selectionTrace(piece,part), initial=traceLength(trace);
  if (!(initial>0 && Number.isFinite(length) && length>=.05))
    throw new Error("Indique une longueur d’au moins 0,05 cm.");
  const anchor=pivot ?? trace.center ?? trace[0];
  let factor=length/initial, result;
  // Curve flattening can add a station as the scale grows. Refine against the length displayed in the studio.
  for(let i=0;i<5;i++){
    if (Array.isArray(trace) && trace.some(pt=>pt.some((n,k)=>Math.abs(anchor[k]+(n-anchor[k])*factor)>250)))
      throw new Error("Cette longueur placerait un point du tracé au-delà de 250 cm sur le plan.");
    if (!Array.isArray(trace) && (trace.radii ?? [trace.diameter/2]).some(r=>r*factor>125 || r*factor<.05))
      throw new Error("Les diamètres de ce tracé doivent rester entre 0,1 et 250 cm.");
    result=transformSelection(piece,part,{sx:factor,sy:factor,dx:(1-factor)*anchor[0],dy:(1-factor)*anchor[1]});
    const actual=traceLength(selectionTrace(result,part));
    if (Math.abs(actual-length)<.0005 || !actual) break;
    factor*=length/actual;
  }
  return result;
}

export function axisFor(mode, points) {
  if (!points[0]) return null;
  if (mode==="vertical" || mode==="horizontal") {
    const [x,y]=points[0];
    return [points[0],mode==="vertical" ? [x,y+1] : [x+1,y]];
  }
  return mirrorThrough(points[0],points[1]) ? points.slice(0,2) : null;
}

function detachedTrace(project, mark, origin, layouts) {
  const bounds=internalBounds(mark), center=[bounds.x+bounds.width/2,bounds.y+bounds.height/2];
  const at=center.map((v,k)=>v+origin[k]);
  if (Array.isArray(mark)) {
    const local=mark.map(p=>p.map((v,k)=>v-center[k]));
    return pasteSketch(project,{kind:"trace",mark:local},null,layouts,at);
  }
  const [rx,ry]=mark.radii ?? [mark.diameter/2,mark.diameter/2];
  const radius=Math.max(.3,rx,ry), base=circleOutline(radius*2), theta=(mark.angle ?? 0)*Math.PI/180;
  const map=([x,y])=>[(rx*x*Math.cos(theta)-ry*y*Math.sin(theta))/radius,(rx*x*Math.sin(theta)+ry*y*Math.cos(theta))/radius];
  const piece={id:"trace",name:mark.type==="circle" ? "Cercle" : "Ellipse",closed:true,quantity:1,
    vertices:base.vertices.map(map),curves:Object.fromEntries(Object.entries(base.curves).map(([i,c])=>[i,map(c)]))};
  return pasteSketch(project,{kind:"pieces",items:[{piece,origin:[0,0]}],seams:[]},null,layouts,at);
}

export function mirrorTraceCopy(project, piece, part, matrix, destination, layouts) {
  const mark=transformInternal(selectionTrace(piece,part),matrix);
  if(destination==="draft"){
    const box=internalBounds(mark);
    return pasteSketch(project,{kind:"trace",mark},piece.id,layouts,[box.x+box.width/2,box.y+box.height/2]);
  }
  if (destination==="internal") return appendSketchMark(project,piece,mark);
  return detachedTrace(project,mark,layouts.get(piece.id),layouts);
}
