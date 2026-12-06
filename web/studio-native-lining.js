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
