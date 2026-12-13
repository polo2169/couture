import { curveAt } from './custom-drawing-geometry.js';
import { finishLabel } from './studio-finish-types.js';
import { newPieceId } from './studio-drafting.js';
import { internalBounds } from './studio-transform.js';
import { intersectionsOnBezier } from './studio-panel-intersections.js';

// Keep the internal Bézier editable with both of its original endpoint tangents.
function splitAt(points,t) {
  const left=[points[0]],right=[points.at(-1)];
  let row=points;
  while (row.length>1) {
    row=row.slice(1).map((next,i)=>next.map((n,d)=>row[i][d]+(n-row[i][d])*t));
    left.push(row[0]);right.unshift(row.at(-1));
  }
  return [left,right];
}

export function internalFragments(line,axis) {
  const {x,width}=internalBounds(line);
  if (x>=axis-1e-8 && x+width<=axis+1e-8) return ['left','right'].map(side=>({line,side,first:true,last:true}));
  if (x>=axis-1e-8 || x+width<=axis+1e-8) return [{line,side:x>=axis-1e-8?'right':'left',first:true,last:true}];
  if (!Array.isArray(line)) throw new Error('L’axe traverse un cercle ou une ellipse interne. Déplace le tracé ou l’axe avant de couper.');
  let rest=line,prior=0;
  const parts=[];
  for (const t of intersectionsOnBezier(line,axis)) {
    const [before,after]=splitAt(rest,(t-prior)/(1-prior));
    parts.push(before);rest=after;prior=t;
  }
  parts.push(rest);
  return parts.map((points,i)=>{
    const a=points[0], b=points.at(-1), controls=points.slice(1,-1);
    if (Math.hypot(a[0]-b[0],a[1]-b[1])<.05) throw new Error('La coupe créerait un tracé interne de moins de 0,05 cm. Décale l’axe.');
    const middle=curveAt(a,controls.length>1?controls:controls[0],b,.5);
    return {line:points,side:middle[0]<axis?'left':'right',first:i===0,last:i===parts.length-1};
  });
}

export function positionSide(f,axis,marks) {
  const label=finishLabel(f);
  const {position,angle=0,direction=1}=f;
  const cos=Math.cos(angle*Math.PI/180),sin=Math.sin(angle*Math.PI/180);
  const x=(u,v)=>position[0]+u*cos-v*direction*sin;
  let xs;
  if (marks?.length) {
    xs=marks.flatMap(m=>m.paths.flatMap(path=>path.points.map(p=>p[0])));
  } else if (f.type==='button' || f.type==='buttonhole') {
    const reach=f.type==='button' ? (f.diameter??1.5)/2 : Math.abs(f.slitDirection==="vertical"?sin:cos)*(f.holeLength??f.length??(f.diameter??1.5)+.3)/2;
    xs=[0,((f.count??1)-1)*(f.spacing??5)].flatMap(v=>[x(0,v)-reach,x(0,v)+reach]);
  } else {
    const width=f.width??(f.type==='pocket'?12:3), height=f.type==='pocket' ? (f.height??14) : (f.length??14);
    const ys=f.type==='pocket' ? [-height/2,height/2] : [0,height];
    const us=f.type==='fly' ? [0,width] : [-width/2,width/2];
    xs=ys.flatMap(v=>us.map(u=>x(u,v)));
  }
  if (Math.min(...xs)<axis-1e-8 && Math.max(...xs)>axis+1e-8)
    throw new Error('L’axe traverse « '+label+' ». Déplace cette finition ou l’axe avant de couper.');
  return Math.max(...xs)<=axis+1e-8?'left':'right';
}

export function guideSide(guide,axis) {
  return (guide.vertices.reduce((sum,p)=>sum+p[0],0)/guide.vertices.length)<axis ? 'left' : 'right';
}

export function edgeFragments(piece,originalEdges,side,axis,marks) {
  const lines=[],refs=new Map();
  (piece.internalLines??[]).forEach((line,i)=>{
    const kept=[];
    for (const part of internalFragments(line,axis)) if (part.side===side) {
      kept.push({...part,index:lines.length});lines.push(part.line);
    }
    refs.set(i,kept);
  });
  const finishes=[];
  for (const f of piece.finishes??[]) {
    if (f.type==='lining') {finishes.push(f);continue;}
    if (Array.isArray(f.position)) {if (positionSide(f,axis,marks?.filter(m=>m.id===f.id))===side) finishes.push(f);continue;}
    const edges=f.edges??[f.edge];
    const mapped=edges.filter(edge=>originalEdges.has(edge)).map(edge=>originalEdges.get(edge));
    if (!mapped.length) continue;
    if ((f.type==='zipper' || f.type==='cuff' || f.type==='collar' && f.otherFront) && mapped.length!==edges.length)
      throw new Error('La coupe traverse « '+finishLabel(f)+' ». Déplace l’axe ou retire la finition avant de couper.');
    const {edge,...props}=f;
    if (f.type==='hem' || f.type==='topstitch') {
      const runs=[];
      for (const index of mapped.sort((a,b)=>a-b)) {
        if (runs.at(-1)?.at(-1)!==index-1 || !runs.length) runs.push([]);
        runs.at(-1).push(index);
      }
      runs.forEach((edges,i)=>finishes.push({...props,id:i?newPieceId():props.id,edges}));
    } else finishes.push({...props,edges:mapped});
  }
  return {lines,refs,finishes};
}
