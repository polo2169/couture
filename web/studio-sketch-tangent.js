// A tangent rule records the two contour edges. Their unique shared endpoint
// identifies both the Bézier handle and the ray extending the straight seam.
export function tangentJoint(piece,rule) {
  if (rule?.type!=='tangent' || rule.refs?.length!==2 || rule.refs.some(r=>r?.kind!=='edge')) return null;
  const n=piece.vertices.length, count=n-Number(piece.closed===false);
  const [a,b]=rule.refs.map(r=>r.index);
  if (![a,b].every(i=>Number.isInteger(i) && i>=0 && i<count) || a===b || count<2 || n===2 && piece.closed!==false) return null;
  if (Boolean(piece.curves?.[a])===Boolean(piece.curves?.[b])) return null;
  const curve=piece.curves?.[a] ? a : b, line=curve===a ? b : a;
  if ((line+1)%n===curve) return {curve,line,anchor:curve,outer:line,slot:0};
  if ((curve+1)%n===line) return {curve,line,anchor:line,outer:(line+1)%n,slot:1};
  return null;
}

export function applyTangencies(piece,dragged) {
  let curves=piece.curves;
  for (const rule of piece.sketchConstraints ?? []) {
    const joint=tangentJoint(piece,rule);
    if (!joint) continue;
    const {curve,anchor,outer,slot}=joint, start=piece.vertices[curve], end=piece.vertices[(curve+1)%piece.vertices.length];
    const origin=piece.vertices[anchor], vector=origin.map((v,k)=>v-piece.vertices[outer][k]);
    const length=Math.hypot(...vector);
    if (length<.001) return null;
    const direction=vector.map(v=>v/length), source=curves[curve];
    // Degree elevation preserves the opposite derivative when the initial
    // curve is quadratic. Each end can then carry its own tangent rule.
    const handles=Array.isArray(source[0]) ? source : [start,end].map(p=>p.map((v,k)=>v+(source[k]-v)*2/3));
    const delta=handles[slot].map((v,k)=>v-origin[k]);
    const isDragged=dragged?.kind==='control' && dragged.index===curve && dragged.slot===slot;
    const reach=isDragged ? Math.max(.001,delta[0]*direction[0]+delta[1]*direction[1]) :
      Math.hypot(...delta) || Math.max(.001,Math.hypot(...end.map((v,k)=>v-start[k]))/3);
    const point=origin.map((v,k)=>v+reach*direction[k]);
    if (handles===source && point.every((v,k)=>Math.abs(v-source[slot][k])<1e-9)) continue;
    if (curves===piece.curves) curves={...curves};
    curves[curve]=handles.map((p,i)=>i===slot ? point : p);
  }
  return curves===piece.curves ? piece : {...piece,curves};
}
