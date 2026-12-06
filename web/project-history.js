// States after the current one are kept in redo order, with the closest at the end.
export function stepHistory(history, current, offset) {
  const forward = offset > 0;
  const from = forward ? history.future : history.past;
  const to = forward ? history.past : history.future;
  const count = Math.min(from.length, Math.abs(offset));
  for (let i=0; i<count; i++) {
    to.push(current);
    current=from.pop();
  }
  history.key="";
  return current;
}

const changed = (a,b) => a!==b && JSON.stringify(a)!==JSON.stringify(b);

export function editDescription(before, after) {
  const previous=before.settings, next=after.settings;
  const parts=previous.customPieces ?? [], current=next.customPieces ?? [];
  const added=current.filter(p=>!parts.some(old=>old.id===p.id));
  const removed=parts.filter(p=>!current.some(now=>now.id===p.id));
  if(added.length) return added.length===1 ? "Ajout · "+added[0].name : "Ajout de "+added.length+" pièces";
  if(removed.length) return removed.length===1 ? "Suppression · "+removed[0].name : "Suppression de "+removed.length+" pièces";
  if(changed(previous.customSeams,next.customSeams)) {
    const delta=(next.customSeams?.length ?? 0)-(previous.customSeams?.length ?? 0);
    return delta>0 ? "Ajout de couture" : delta<0 ? "Suppression de couture" : "Modification de couture";
  }
  if(changed(previous.customMounts,next.customMounts)) return "Placement sur le mannequin";
  for(const p of current) {
    const old=parts.find(part=>part.id===p.id);
    if(!changed(p,old))continue;
    if(p.name!==old.name)return "Renommage · "+p.name;
    if(old.closed===false && p.closed!==false)return "Validation · "+p.name;
    if(changed(p.sketchConstraints,old.sketchConstraints))return "Contraintes · "+p.name;
    if(changed(p.finishes,old.finishes))return "Finitions · "+p.name;
    if(changed(p.sheetOrigin,old.sheetOrigin))return "Position sur le plan · "+p.name;
    return "Modification · "+p.name;
  }
  if(["fabric","pieceFabrics","materialFabrics","clothPhysics","color"].some(key=>changed(previous[key],next[key])))return "Modification du tissu";
  if(changed(before.measures,after.measures) || before.profile!==after.profile)return "Mensurations du mannequin";
  if(changed(before.fittings,after.fittings))return "Carnet d’essayage";
  return "Réglages du projet";
}
