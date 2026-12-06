import { applyTangencies, tangentJoint } from './studio-sketch-tangent.js';

// Work in piece-local centimetres. The two endpoints of an internal trace are
// addressed after the contour vertices so both can take part in the same solve.
export function sketchPoints(piece) {
  return [...piece.vertices, ...(piece.internalLines ?? []).flatMap(line =>
    Array.isArray(line) ? [line[0],line.at(-1)] : [null,null])];
}

export function referencePoints(piece, ref) {
  if (!Number.isInteger(ref?.index) || ref.index < 0) return [];
  const {kind,index,slot} = ref, n = piece.vertices.length;
  if (kind === 'vertex' && index < n) return [index];
  if (kind === 'edge' && index < n - Number(piece.closed === false) && !piece.curves?.[index])
    return [index,(index+1)%n];
  const line = piece.internalLines?.[index], start = n+2*index;
  if (!Array.isArray(line)) return [];
  if (kind === 'internalVertex' && (slot === 0 || slot === 1)) return [start+slot];
  if (kind === 'internal' && line.length === 2) return [start,start+1];
  return [];
}

function equation(piece, rule) {
  if (!Array.isArray(rule?.refs)) return null;
  if (rule.type==='tangent') return tangentJoint(piece,rule) ? {type:'tangent',ids:[]} : null;
  const refs = rule.refs.map(ref => referencePoints(piece,ref));
  const counts = refs.map(ref=>ref.length).join(',');
  const allowed = {fix:['1'], coincident:['1,1'], horizontal:['2','1,1'], vertical:['2','1,1'],
    parallel:['2,2'], perpendicular:['2,2']};
  if (!Object.hasOwn(allowed,rule.type) || !allowed[rule.type].includes(counts)) return null;
  return {type:rule.type, ids:refs.flat()};
}

export function validSketchRules(piece) {
  return Array.isArray(piece.sketchConstraints) ? piece.sketchConstraints.filter(rule => equation(piece,rule)) : [];
}

// Move each cubic tangent along with its anchor, including when that anchor
// follows a different point. Candidate geometry may already contain the user's
// handle edit. Only add the residual displacement produced by the equations.
export function withSolvedPoints(candidate, points) {
  const original = sketchPoints(candidate);
  const changed = i => points[i] && original[i] && points[i].some((v,k)=>Math.abs(v-original[i][k])>1e-8);
  const follow = (p,i) => changed(i) ? p.map((v,k)=>v+points[i][k]-original[i][k]) : p;
  const n = candidate.vertices.length;
  if (!points.some((_,i)=>changed(i))) return candidate;
  const next = {...candidate, vertices:candidate.vertices.map((p,i)=>changed(i) ? points[i] : p)};
  if (candidate.curves) next.curves = Object.fromEntries(Object.entries(candidate.curves).map(([key,c]) => {
    const i=Number(key);
    return [key, Array.isArray(c?.[0]) ? [follow(c[0],i),follow(c[1],(i+1)%n)] : c];
  }));
  if (candidate.internalLines) next.internalLines = candidate.internalLines.map((line,i)=> {
    const start=n+2*i;
    if (!Array.isArray(line) || !(changed(start) || changed(start+1))) return line;
    return line.map((p,j)=>j===0 ? points[start] : j===line.length-1 ? points[start+1]
      : line.length===4 ? follow(p,start+Number(j===2)) : p);
  });
  return next;
}

const epsilon = 1e-8;

// Axis-aligned coordinates share an exact degree of freedom. For angular
// relations, project the cross or dot product onto the remaining free
// coordinates. Adjacent edges can share a vertex, so sum Jacobian terms by
// degree of freedom before projection. A rejected edit leaves the old geometry.
export function solveSketch(previous, candidate, preferred = [], dragged = null) {
  const original = sketchPoints(previous), points = sketchPoints(candidate);
  const rules = Array.isArray(candidate.sketchConstraints) ? candidate.sketchConstraints : [];
  const equations = rules.map(rule => equation(candidate,rule)).filter(Boolean);
  if (!equations.length) return candidate;
  const parent = Array.from({length:points.length*2},(_,i)=>i);
  function root(i) {
    while (parent[i] !== i) {parent[i] = parent[parent[i]]; i = parent[i];}
    return i;
  }
  const angular = [], fixed = new Set();
  for (const {type,ids} of equations) {
    if (type === 'fix') fixed.add(ids[0]);
    else if (type === 'horizontal' || type === 'vertical' || type === 'coincident') {
      const axes = type === 'coincident' ? [0,1] : [Number(type==='horizontal')];
      for (const k of axes) parent[root(2*ids[1]+k)] = root(2*ids[0]+k);
    } else if (type!=='tangent') angular.push({type,ids});
  }
  const groups = parent.map((_,i)=>root(i));
  const values = [], weights = [], pins = new Map();
  for (const [i,p] of points.entries()) {
    if (!p) continue;
    for (let k=0;k<2;k++) {
      const g = groups[2*i+k];
      values[g] = (values[g] ?? 0)+p[k];
      weights[g] = (weights[g] ?? 0)+1;
    }
  }
  values.forEach((v,g)=>{values[g]=v/weights[g];});
  function pin(i,p,hard) {
    for (let k=0;k<2;k++) {
      const g=groups[2*i+k];
      if (pins.has(g)) {
        if (hard && Math.abs(values[g]-p[k])>epsilon) return false;
      } else {pins.set(g,true); values[g]=p[k];}
    }
    return true;
  }
  for (const i of fixed) if (!pin(i,original[i],true)) return null;
  for (const i of preferred) if (points[i]) pin(i,points[i],false);
  const coord = (i,k)=>values[groups[2*i+k]];
  for (let iteration=0; angular.length; iteration++) {
    let worst=0;
    for (const {type,ids:[a,b,c,d]} of angular) {
      const ux=coord(b,0)-coord(a,0), uy=coord(b,1)-coord(a,1);
      const vx=coord(d,0)-coord(c,0), vy=coord(d,1)-coord(c,1);
      const lengths=Math.hypot(ux,uy)*Math.hypot(vx,vy);
      if (lengths<1e-8) return null;
      const parallel=type==='parallel';
      const residual=parallel ? ux*vy-uy*vx : ux*vx+uy*vy;
      const error=Math.abs(residual)/lengths;
      if (error<epsilon) continue;
      worst=Math.max(worst,error);
      const du=parallel ? [vy,-vx] : [vx,vy], dv=parallel ? [-uy,ux] : [ux,uy];
      const gradient=new Map();
      for (const [id,vec,sign] of [[a,du,-1],[b,du,1],[c,dv,-1],[d,dv,1]]) {
        for (let k=0;k<2;k++) {
          const g=groups[2*id+k];
          if (!pins.has(g)) gradient.set(g,(gradient.get(g) ?? 0)+sign*vec[k]);
        }
      }
      let norm=0;
      for (const v of gradient.values()) norm+=v*v;
      if (norm<1e-16) return null;
      for (const [g,v] of gradient) values[g]-=residual*v/norm;
    }
    if (worst<epsilon) break;
    if (iteration>=119) return null;
  }
  const resolved=points.map((p,i)=>p && [coord(i,0),coord(i,1)]);
  const collapsed = (a,b) => Math.hypot(...resolved[a].map((v,k)=>v-resolved[b][k]))<.001 &&
    Math.hypot(...original[a].map((v,k)=>v-original[b][k]))>.001;
  const n=candidate.vertices.length;
  for (let i=0;i<n-Number(candidate.closed===false);i++) if (collapsed(i,(i+1)%n)) return null;
  for (let i=n;i<points.length;i+=2) if (points[i] && collapsed(i,i+1)) return null;
  return applyTangencies(withSolvedPoints(candidate,resolved),dragged);
}
