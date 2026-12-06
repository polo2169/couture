import { curveAt, curveControls, drawingProject, edgeCount, edgeOf, isDrawingClosed, measureDrawingEdge, splitDrawingEdge } from "./custom-drawing-geometry.js";
import { draftPart, removeDraftPart, splitDraftEdge } from "./studio-sketch-stroke-edit.js";
import { pieceStrokes } from "./studio-sketch-strokes.js";
import { splitPatternEdge } from "./studio-drafting.js";
import { removePatternSelection } from "./studio-remove.js";
import { remapSketchConstraints } from "./studio-sketch-constraints.js";
import { selectionTrace } from "./studio-trace-tools.js";

const subtract=(a,b)=>a.map((v,k)=>v-b[k]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const originOf=(p,layouts)=>layouts?.get(p.id) ?? p.sheetOrigin ?? [0,0];
const quadratic=(a,b,c)=>{
  if (Math.abs(a)<1e-12) return Math.abs(b)<1e-12 ? [] : [-c/b];
  const det=b*b-4*a*c;
  if (det< -1e-12) return [];
  if (det<=0) return [-b/(2*a)];
  const q=-.5*(b+(b<0 ? -1 : 1)*Math.sqrt(det));
  return [q/a,c/q];
};

function ovalIntersections(a,d,oval,offset) {
  const radians=(oval.angle ?? 0)*Math.PI/180, c=Math.cos(radians),s=Math.sin(radians);
  const [rx,ry]=oval.radii ?? [oval.diameter/2,oval.diameter/2];
  const local=([x,y])=>[(x*c+y*s)/rx,(y*c-x*s)/ry];
  const start=local(a.map((n,k)=>n-oval.center[k]-offset[k])), dir=local(d);
  return quadratic(dot(dir,dir),2*dot(start,dir),dot(start,start)-1);
}

// Signed distance to the clicked line is itself a scalar Bézier. Its derivative
// roots delimit monotone intervals, so tangencies and all cubic crossings count.
function curveIntersections(a,d,trace,offset,onCurve=false) {
  const points=trace.map(p=>p.map((v,k)=>v+offset[k]));
  const dist=p=>cross(d,subtract(p,a))/Math.hypot(...d);
  const values=points.map(dist), e=points.at(-1), controls=points.length===4 ? points.slice(1,-1) : points.length===3 ? points[1] : null;
  if (values.every(v=>Math.abs(v)<1e-8)) return [];
  if (points.length===2) {
    const span=subtract(e,points[0]), det=cross(d,span);
    if (Math.abs(det)<1e-10) return [];
    const start=subtract(points[0],a), station=cross(start,d)/det;
    return station>=-1e-8 && station<=1+1e-8 ? [cross(start,span)/det] : [];
  }
  const [p,q,r]=values.slice(1).map((v,i)=>v-values[i]);
  const critical=values.length===4 ? quadratic(p-2*q+r,2*(q-p),p) : values.length===3 && p!==q ? [-p/(q-p)] : [];
  const times=[0,...critical.filter(t=>t>0 && t<1).sort((a,b)=>a-b),1];
  const point=t=>curveAt(points[0],controls,e,t);
  const scalar=t=>dist(point(t));
  const roots=times.filter(t=>Math.abs(scalar(t))<1e-8);
  for (let i=1;i<times.length;i++) {
    let lo=times[i-1],hi=times[i],sign=Math.sign(scalar(lo));
    if (!sign || sign*Math.sign(scalar(hi))>=0) continue;
    for (let j=0;j<40;j++) {
      const mid=(lo+hi)/2;
      if (sign*scalar(mid)>0) lo=mid; else hi=mid;
    }
    roots.push((lo+hi)/2);
  }
  const lineStation=t=>dot(subtract(point(t),a),d)/dot(d,d);
  return onCurve ? roots.filter(t=>{const u=lineStation(t);return u>=-1e-8 && u<=1+1e-8;}) : roots.map(lineStation);
}

function edgeTrace(piece,index) {
  const [a,c,b]=edgeOf(piece,index);
  return [a,...curveControls(c),b];
}

function strokeOf(trace) {
  const controls=trace.slice(1,-1);
  return {vertices:[trace[0],trace.at(-1)],closed:false,curves:controls.length ? {0:controls.length===1 ? controls[0] : controls} : {}};
}

function cuttingTraces(project,source,selection,layouts) {
  const cutters=[], origin=originOf(source,layouts);
  for(const piece of project.settings.customPieces){
    const offset=subtract(originOf(piece,layouts),origin);
    const add=(trace,kind,index,stroke=0)=>{
      const selectedKind=selection.kind==="draftEdge" ? "edge" : selection.kind;
      if(piece.id===source.id && kind===selectedKind && index===selection.index && stroke===(selection.stroke ?? 0))return;
      if(Array.isArray(trace) ? trace.length>=2 && trace.length<=4 : ["circle","ellipse"].includes(trace?.type))
        cutters.push({trace,offset});
    };
    pieceStrokes(piece).forEach((line,k)=>{
      for(let i=0;i<edgeCount(line);i++)add(edgeTrace(line,i),"edge",i,k);
    });
    for(const guide of piece.sketchGuides ?? []){
      for(let i=0;i<edgeCount(guide);i++)add(edgeTrace(guide,i),"guide",i);
    }
    piece.internalLines?.forEach((trace,i)=>add(trace,"internal",i));
  }
  return cutters;
}

// A straight subject is intersected analytically. For a Bézier subject, bound
// the chord interpolation error using the maximum norm of its second derivative.
function sampleTrace(trace) {
  const stroke=strokeOf(trace),[a,c,b]=edgeOf(stroke,0);
  let curvature=0;
  for(let i=2;i<trace.length;i++){
    const second=trace[i].map((v,k)=>v-2*trace[i-1][k]+trace[i-2][k]);
    curvature=Math.max(curvature,(trace.length-1)*(trace.length-2)*Math.hypot(...second));
  }
  const steps=Math.max(1,Math.ceil(Math.sqrt(curvature/.008)));
  return Array.from({length:steps+1},(_,i)=>curveAt(a,c,b,i/steps));
}

function closestParameter(samples,point) {
  let best=Infinity,at=0;
  for(let i=1;i<samples.length;i++){
    const a=samples[i-1], d=subtract(samples[i],a), delta=subtract(point,a);
    const t=Math.max(0,Math.min(1,dot(delta,d)/(dot(d,d)||1)));
    const distance=Math.hypot(delta[0]-t*d[0],delta[1]-t*d[1]);
    if(distance<best){best=distance;at=(i-1+t)/(samples.length-1);}
  }
  return at;
}

function crossingStations(samples,cutters,closed=false,subject=null) {
  const stations=[];
  if(subject?.length>2){
    cutters=cutters.filter(({trace,offset})=>{
      if(trace.length!==2)return true;
      const a=trace[0].map((v,k)=>v+offset[k]),d=subtract(trace[1],trace[0]);
      if(dot(d,d)>1e-14)
        stations.push(...curveIntersections(a,d,subject,[0,0],true).filter(t=>t>1e-7 && t<1-1e-7));
      return false;
    });
  }
  for(let i=1;i<samples.length;i++){
    const a=samples[i-1], d=subtract(samples[i],a);
    if(dot(d,d)<1e-14)continue;
    for(const {trace,offset} of cutters){
      const hits=Array.isArray(trace) ? curveIntersections(a,d,trace,offset) : ovalIntersections(a,d,trace,offset);
      for(const hit of hits){
        if(hit< -1e-8 || hit>1+1e-8)continue;
        let t=(i-1+Math.max(0,Math.min(1,hit)))/(samples.length-1);
        if(closed && t>1-1e-7)t=0;
        if(closed || t>1e-7 && t<1-1e-7)stations.push(t);
      }
    }
  }
  return stations.sort((a,b)=>a-b).filter((t,i,all)=>!i || t-all[i-1]>1e-7);
}

function changeMark(project,piece,index,kept,keepStart,keepEnd) {
  const marks=piece.internalLines, shift=kept.length-1;
  if(marks.length+shift+(piece.notches?.length ?? 0)>96)throw new Error("Cette division dépasserait les 96 repères de la pièce.");
  const next={...piece,internalLines:[...marks.slice(0,index),...kept,...marks.slice(index+1)]};
  if(piece.sketchConstraints)next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
    if(ref.kind!=="internal" && ref.kind!=="internalVertex" || ref.index<index)return [ref];
    if(ref.index>index)return [{...ref,index:ref.index+shift}];
    if(ref.kind==="internal")return kept.map((_,j)=>({...ref,index:index+j}));
    if(ref.slot===0 && keepStart)return [ref];
    if(ref.slot===1 && keepEnd)return [{...ref,index:index+shift}];
    return [];
  });
  return {project:drawingProject(project,piece,next),pieceId:piece.id,
    selection:kept.length ? {id:piece.id,kind:"internal",index} : {id:piece.id,kind:"body"}};
}

function cutOval(project,piece,selection,trace,point,cutters,split) {
  const [rx,ry]=trace.radii ?? [trace.diameter/2,trace.diameter/2];
  const angle=(trace.angle ?? 0)*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
  const local=(u,v)=>[trace.center[0]+c*rx*u-s*ry*v,trace.center[1]+s*rx*u+c*ry*v];
  const step=Math.PI*2;
  const samples=Math.max(32,Math.ceil(Math.PI*Math.sqrt(Math.max(rx,ry)/.002)));
  const points=Array.from({length:samples+1},(_,i)=>local(Math.cos(i*step/samples),Math.sin(i*step/samples)));
  const at=closestParameter(points,point);
  let start=at,end=at+1;
  if(!split){
    const hits=crossingStations(points,cutters,true);
    if(hits.length<2)throw new Error("Deux intersections sont nécessaires pour retirer une portion du cercle ou de l’ellipse.");
    if(hits.some(t=>Math.abs(t-at)*step*Math.max(rx,ry)<.005))throw new Error("Clique d’un côté de l’intersection.");
    start=hits.find(t=>t>at) ?? hits[0]+1;
    end=(hits.filter(t=>t<at).at(-1) ?? hits.at(-1)-1)+1;
    if(end<=start)end++;
  }
  // An ellipse arc uses editable cubic spans. Limiting a span to 45° bounds
  // radial approximation error below 0.00001 of the larger radius.
  const count=Math.ceil((end-start)*8-1e-10), kept=[];
  for(let i=0;i<count;i++){
    const a=(start+(end-start)*i/count)*step,b=(start+(end-start)*(i+1)/count)*step;
    const h=4/3*Math.tan((b-a)/4), ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    kept.push([local(ca,sa),local(ca-h*sa,sa+h*ca),local(cb+h*sb,sb-h*cb),local(cb,sb)]);
  }
  return changeMark(project,piece,selection.index,kept,false,false);
}

export function trimSketch(project,piece,selection,point,layouts,mode="trim",reverse) {
  if(!Array.isArray(point) || point.length!==2 || !point.every(Number.isFinite))throw new Error("Clique le tronçon à couper.");
  const trace=selectionTrace(piece,selection), split=mode==="split";
  const cutters=split ? [] : cuttingTraces(project,piece,selection,layouts);
  if(["circle","ellipse"].includes(trace?.type))return cutOval(project,piece,selection,trace,point,cutters,split);
  if(!Array.isArray(trace) || trace.length<2 || trace.length>4)throw new Error("Choisis un bord ou un tracé interne.");
  const samples=sampleTrace(trace), stroke=strokeOf(trace), measure=measureDrawingEdge(stroke,0), length=measure.length;
  if(length<.05)throw new Error("Le tracé est trop court.");
  const at=closestParameter(samples,point), crossings=split ? [] : crossingStations(samples,cutters,false,trace);
  const part=draftPart(piece,selection), i=selection.index;
  const closed=selection.kind==="edge" && isDrawingClosed(piece);
  if(!split && !crossings.length && closed)throw new Error("Pour retirer une portion du contour fermé, ajoute un tracé qui le croise ou choisis « Scinder au point cliqué ».");
  if(!split && closed && project.settings.customSeams?.some(s=>s.a.pieceId===piece.id || s.b.pieceId===piece.id))
    throw new Error("Cette pièce est cousue. Utilise « Scinder au point cliqué » pour conserver les coutures, ou découds la pièce avant de l’ouvrir.");
  if(crossings.some(t=>Math.abs(measure.fraction(t)-measure.fraction(at))*length<.005))
    throw new Error("Clique d’un côté de l’intersection pour choisir le tronçon à retirer.");
  const lo=split ? at : crossings.filter(t=>t<at).at(-1) ?? 0, hi=split ? at : crossings.find(t=>t>at) ?? 1;
  if((split || lo>0) && measure.fraction(lo)*length<.05 || (split || hi<1) && (1-measure.fraction(hi))*length<.05)
    throw new Error("Le tronçon restant doit mesurer au moins 0,05 cm.");
  if(selection.kind==="internal"){
    const kept=[];
    if(lo>0)kept.push(edgeTrace(splitDrawingEdge(stroke,0,lo),0));
    if(hi<1)kept.push(edgeTrace(splitDrawingEdge(stroke,0,hi),1));
    return changeMark(project,piece,i,kept,lo>0,hi<1);
  }
  const cutNotches=part?.stroke ? piece.sketchStrokes[part.stroke-1]?.notches : piece.notches;
  if(!split && cutNotches?.some(n=>n.edge===i && measure.fraction(lo)<=n.fraction && n.fraction<=measure.fraction(hi)))
    throw new Error("Déplace le cran du tronçon à retirer avant d’ajuster le bord.");
  let changed=piece,cut=i;
  const divide=(edge,t)=>part ? splitDraftEdge(changed,{...part,index:edge},t) : splitDrawingEdge(changed,edge,t);
  if(split){
    const result=part ? drawingProject(project,piece,divide(i,at)) : splitPatternEdge(project,piece.id,i,measure.fraction(at),reverse);
    return {project:result,pieceId:piece.id,selection};
  }
  if(hi<1)changed=divide(i,hi);
  if(lo>0){changed=divide(i,lo/hi);cut++;}
  if(part){
    const next=removeDraftPart(changed,{...part,index:cut});
    return {project:drawingProject(project,piece,next),pieceId:piece.id,selection:{kind:"body",id:piece.id}};
  }
  if(!closed && (piece.paper || piece.finishes?.length || piece.internalLines?.length))
    throw new Error("Ce tracé porte un gabarit ou des repères. Utilise « Scinder au point cliqué » pour les conserver.");
  const originals=project.settings.customPieces;
  const baseline=originals.map(p=>p.id===piece.id ? changed : p.sheetOrigin ? p : {...p,sheetOrigin:originOf(p,layouts)});
  const candidate={...project,settings:{...project.settings,customPieces:baseline}};
  const result=removePatternSelection(candidate,{id:piece.id,kind:"edge",index:cut},originOf(piece,layouts));
  if(piece.sketchRole && result.settings.customPieces.length>originals.length){
    const other=result.settings.customPieces.at(-1);
    result.settings.customPieces=result.settings.customPieces.map(p=>p===other ? {...p,sketchRole:piece.sketchRole} : p);
  }
  const id=result.settings.customPieces.find(p=>p.id===piece.id)?.id ?? result.settings.customPieces[0]?.id ?? "";
  return {project:result,pieceId:id,selection:id ? {kind:"body",id} : null};
}
