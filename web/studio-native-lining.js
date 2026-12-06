import { drawingProject } from "./custom-drawing-geometry.js";

// Native tailoring can supply an independent lining pattern with its own facing
// seam, or combine several material cuts on a single paper template.
export function removeNativeLining(project, panel, nativeId) {
  const pieces=project.settings.customPieces;
  if (nativeId) {
    const liner=pieces.find(p=>p.id===nativeId);
    if (!liner) throw new Error("Le gabarit de doublure a changé.");
    return drawingProject(project,liner,null);
  }
  const cuts=panel.paper?.materialCuts;
  if(!cuts?.some(c=>c.material==="lining") || !cuts.some(c=>c.material==="fabric"))throw new Error("Choisis un panneau extérieur doublé.");
  const kept=cuts.filter(c=>c.material!=="lining"), quantity=kept.reduce((n,c)=>n+c.quantity,0);
  const paper={...panel.paper,materialCuts:kept,quantity};
  const roles={fabric:"Tissu extérieur",canvas:"Toile tailleur",interfacing:"Entoilage",specialty:"Feutre"};
  paper.cutInstruction=kept.map(c=>(roles[c.material]||c.material)+" · "+c.quantity+(paper.fold?" au pli":c.pair?" en miroir":" sur une seule épaisseur")).join(" / ");
  const result=drawingProject(project,panel,{...panel,paper,quantity});
  if(result.settings.pieceFabrics){
    result.settings.pieceFabrics={...result.settings.pieceFabrics};
    delete result.settings.pieceFabrics["lining/"+panel.id];
  }
  return result;
}

export function nativeLiningSource(piece,pieces) {
  if (piece?.nativeLiningFor) return piece.nativeLiningFor;
  if (!['frontLining','pocketLining'].includes(piece?.id)) return null;
  const roles=piece.paper?.materialCuts?.map(c=>c.material)??[piece.paper?.material];
  if (!roles.length || roles.some(role=>role!=='lining')) return null;
  const host=piece.id.slice(0,-6);
  return pieces.some(p=>p.id===host && p.paper?.materialCuts?.some(c=>c.material==='fabric')) ? host : null;
}

// A native shell and facing-trimmed lining share seam landmarks in their source
// paper coordinates. Fit the horizontal registration of these landmarks, so an
// independently moved or graded drawing can still use the same opening line.
export function registerLiningAxis(shell,lining,axis) {
  const keyed=p=>{
    const base=p.paper?.vertices??p.vertices;
    return new Map(p.vertices.flatMap((xy,i)=>{
      const station=(p.paperPositions?.[i]??i)%base.length,index=Math.round(station);
      if (Math.abs(station-index)>1e-6) return [];
      const master=base[index%base.length];
      return [[master.map(n=>Math.round(n*1e4)).join(','),xy[0]]];
    }));
  };
  const outer=keyed(shell),inner=keyed(lining);
  const pairs=[...outer].filter(([key])=>inner.has(key)).map(([key,x])=>[x,inner.get(key)]).sort((a,b)=>a[0]-b[0]);
  const first=pairs[0],last=pairs.at(-1);
  if (!first || last[0]-first[0]<.05)
    throw new Error('Le devant et sa doublure ont trop peu de repères communs pour reporter une coupe verticale fiable.');
  const scale=(last[1]-first[1])/(last[0]-first[0]),at=x=>first[1]+(x-first[0])*scale;
  if (Math.abs(scale)<1e-5 || pairs.some(([x,y])=>Math.abs(at(x)-y)>.05))
    throw new Error('Les contours extérieur et doublure ne sont plus alignés. Aligne leurs repères ou restaure le gabarit avant de couper.');
  return {axis:at(axis),flipped:scale<0};
}
