// Nominal sizes of hardware and seam allowances stay in centimetres when grading a panel.
export function transformFinishes(finishes, map) {
  return finishes.map(f => {
    if (!Array.isArray(f.position)) return f;
    const p=f.position, angle=(f.angle ?? 0)*Math.PI/180;
    const origin=map(p), x=map([p[0]+Math.cos(angle),p[1]+Math.sin(angle)]);
    const y=map([p[0]-Math.sin(angle),p[1]+Math.cos(angle)]);
    const u=x.map((n,k)=>n-origin[k]), v=y.map((n,k)=>n-origin[k]);
    return {...f,position:origin.map(n=>Math.round(n*1e5)/1e5),angle:Math.round(Math.atan2(u[1],u[0])*180/Math.PI*1e5)/1e5,
      direction:(f.direction ?? 1)*Math.sign(u[0]*v[1]-u[1]*v[0])};
  });
}

export function remapFinishEdges(finishes, edgeMap) {
  return finishes.flatMap(f => {
    if (!["hem","collar"].includes(f.type)) return [f];
    const edges=[...new Set((f.edges ?? [f.edge]).flatMap(edgeMap))];
    if (!edges.length) return [];
    const {edge,...rest}=f;
    return [{...rest,edges}];
  });
}

export function relinkFinishes(finishes, mapId) {
  return finishes.map(f=>{
    if (!f.target) return f;
    const pieceId=mapId(f.target.pieceId);
    if (pieceId) return {...f,target:{...f.target,pieceId}};
    const {target,closed,buttonStates,zipPosition,...plain}=f;
    return plain;
  });
}

export function followFinishTargets(pieces, prior, next) {
  if (!next || next.vertices===prior.vertices || next.vertices.length!==prior.vertices.length
      || !pieces.some(p=>p.finishes?.some(f=>f.target?.pieceId===prior.id))) return pieces;
  const from=prior.vertices,to=next.vertices;
  // Only a whole-panel affine change moves a fastening on another piece.
  if(from.length<3) return pieces;
  const delta=(p,q)=>[p[0]-q[0],p[1]-q[1]], cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
  const u=delta(from[1],from[0]);
  const index=from.findIndex(p=>Math.abs(cross(u,delta(p,from[0])))>1e-6);
  if(index<0)return pieces;
  const v=delta(from[index],from[0]),det=cross(u,v), a=delta(to[1],to[0]), b=delta(to[index],to[0]);
  function map(p) {
    const d=delta(p,from[0]),s=cross(d,v)/det,t=cross(u,d)/det;
    return to[0].map((n,k)=>n+a[k]*s+b[k]*t);
  }
  if(from.some((p,i)=>map(p).some((n,k)=>Math.abs(n-to[i][k])>.0001))) return pieces;
  return pieces.map(piece=>piece.finishes?.some(f=>f.target?.pieceId===prior.id)
    ? {...piece,finishes:piece.finishes.map(f=>f.target?.pieceId===prior.id
      ? {...f,target:transformFinishes([f.target],map)[0]} : f)} : piece);
}

export function discardFinishCuts(project, before, after) {
  const kept=new Set(after.pieces.map(p=>p.id));
  const removed=new Set(before.pieces.filter(p=>p.finishSource && !kept.has(p.id)).map(p=>p.id));
  if(!removed.size) return project;
  const settings={...project.settings};
  function keepCut(key) {
    // Cutting table instances add their copy number after the last colon.
    return !removed.has(key.split("/").at(-1).replace(/:\d+$/,""));
  }
  const clean=items=>Object.fromEntries(Object.entries(items).filter(([key])=>keepCut(key)));
  const cleanPlan=plan=>({...plan,moves:clean(plan.moves ?? {})});
  if(settings.pieceFabrics)settings.pieceFabrics=clean(settings.pieceFabrics);
  if(settings.placement)settings.placement=cleanPlan(settings.placement);
  if(settings.materialPlacements)settings.materialPlacements=Object.fromEntries(Object.entries(settings.materialPlacements).map(([k,v])=>[k,cleanPlan(v)]));
  if(settings.motifMatches)settings.motifMatches=Object.fromEntries(Object.entries(settings.motifMatches).map(([k,v])=>
    [k,{...v,pairs:v.pairs.filter(p=>keepCut(p.target.id)&&keepCut(p.reference.id))}]));
  return {...project,settings};
}
