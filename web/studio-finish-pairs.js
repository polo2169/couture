// Offer a second sleeve only when the mount, indexing and sewing lengths agree.
// Asymmetric sleeves or a different existing finish must be edited individually.
export function oppositeSleeve(settings,panels,owner,finish) {
  if(!["hem","cuff"].includes(finish.type))return null;
  const mounts=settings.customMounts ?? {};
  const otherZone={leftArm:"rightArm",rightArm:"leftArm"}[mounts[owner.id]?.zone];
  if(!otherZone)return null;
  const edges=finish.edges ?? [finish.edge];
  const matches=settings.customPieces.filter(p=>{
    if(mounts[p.id]?.zone!==otherZone)return false;
    const lengths=panels.find(panel=>panel.id===p.id)?.edgeLengths;
    return lengths?.length===owner.edgeLengths.length &&
      lengths.every((length,i)=>Math.abs(length-owner.edgeLengths[i])<.05);
  });
  if(matches.length!==1)return null;
  const piece=matches[0];
  const onEdge=(piece.finishes ?? []).filter(f=>["hem","cuff"].includes(f.type)
    && (f.edges ?? [f.edge]).some(i=>edges.includes(i)));
  const existing=onEdge[0];
  if(existing && (onEdge.length!==1 || existing.type!==finish.type ||
      (existing.edges ?? [existing.edge]).join()!==edges.join()))return null;
  return {piece,existing};
}

export function matchSleeve(piece,existing,{name,id,...parameters},newId){
  const finishes=piece.finishes ?? [];
  return {...piece,finishes:existing ? finishes.map(f=>f===existing ? {...parameters,id:f.id,name:f.name} : f)
    : [...finishes,{...parameters,id:newId}]};
}
