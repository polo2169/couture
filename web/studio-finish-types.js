export const finishTypes={
  pocket:"Poche plaquée",collar:"Col",button:"Boutons",buttonhole:"Boutonnières",
  hem:"Ourlet",cuff:"Poignet de manche",topstitch:"Surpiqûre",zipper:"Fermeture éclair",fly:"Braguette zippée",lining:"Doublure",
};
export const pocketShapes={square:"Rectangulaire",round:"Fond arrondi",point:"Fond en pointe",shield:"Écusson"};
export const collarShapes={straight:"Col droit",round:"Col arrondi sur pied",point:"Col chemise sur pied",spread:"Col italien",mandarin:"Col mao"};
export const cuffStyles={band:"Poignet droit",buttoned:"Poignet boutonné",rib:"Bord-côte"};
export const hemStyles={single:"Ourlet simple",double:"Double rentré",turnup:"Revers extérieur"};
export const zipStyles={metal:"Métal",molded:"Injectée",coil:"Spirale",invisible:"Invisible"};
export const zipPulls={classic:"Classique",ring:"Anneau",slim:"Fine"};
export const buttonMaterials={pearl:"Nacre",resin:"Résine",horn:"Corne",metal:"Métal"};
export const classicButtonColor="#655346", pearlButtonColor="#eee8dd";

export function finishLabel(f) {
  if (f.name?.trim()) return f.name.trim();
  if (f.type==="cuff") return cuffStyles[f.style ?? "band"];
  if (f.type==="hem" && f.style) return hemStyles[f.style];
  if (f.type==="collar") return collarShapes[f.shape ?? "straight"];
  if (f.type==="button") return (f.count ?? 1)>1 ? "Rangée de boutons" : "Bouton";
  if (f.type==="buttonhole") return (f.count ?? 1)>1 ? "Rangée de boutonnières" : "Boutonnière";
  return finishTypes[f.type] ?? f.type;
}

export function finishProperties(f, panel, backPanel, otherFront) {
  const cm=n=>n.toLocaleString("fr-FR",{maximumFractionDigits:2})+" cm";
  const size=(n,m)=>cm(n).replace(" cm","")+" × "+cm(m);
  const rows=[];
  if (["hem","cuff","topstitch","collar","zipper"].includes(f.type)) {
    const edges=f.edges ?? [f.edge];
    rows.push([edges.length===1 ? "Bord" : "Bords",edges.map(i=>i+1).join(", ")]);
    if (edges.every(i=>Number.isFinite(panel?.edgeLengths?.[i]))) {
      const length=edges.reduce((n,i)=>n+panel.edgeLengths[i],0);
      rows.push([f.backNeck ? f.otherFront ? "Encolure du pan support" : "Encolure devant" : "Longueur de bord",cm(length)]);
      if(f.type==="zipper" && f.zipRange){
        const [start,end]=f.zipRange;
        rows.push(["Départ du ruban",cm(length*start)],["Longueur du zip",cm(length*(end-start))]);
        if(f.sewBelow)rows.push(["Couture sous le zip",cm(length*(1-end))]);
      }
      if(f.backNeck && backPanel) {
        const mounts=[[f.backNeck,backPanel,"Encolure dos"]];
        if(f.otherFront)mounts.push([f.otherFront,otherFront,"Encolure de l’autre pan"]);
        let total=length;
        for(const [ref,part,label] of mounts){
          const run=(ref.edges ?? [ref.edge]).reduce((sum,i)=>sum+part?.edgeLengths?.[i],0);
          if(Number.isFinite(run))rows.push([label,cm(run)]);
          total+=run;
        }
        if(Number.isFinite(total))rows.push(["Tour d’encolure",cm(total)]);
      }
    }
  }
  if (f.type==="hem") rows.push(["Profondeur du rentré",cm(f.depth ?? 3)]);
  if (f.type==="hem" && f.style==="double") rows.push(["Premier rentré",cm(f.turnUnder ?? Math.min(1,(f.depth ?? 3)/2))]);
  if (f.type==="cuff") {
    rows.push(["Hauteur finie",cm(f.height ?? 5)]);
    if(f.style==="buttoned")rows.push(["Croisure",cm(f.overlap ?? 3)],["Bouton",cm(f.diameter ?? 1.2)]);
    if(f.style==="rib")rows.push(["Longueur de bande",Math.round((f.ratio ?? .9)*100)+" %"]);
  }
  if (["hem","cuff","collar"].includes(f.type) && f.rows!=null)rows.push(["Surpiqûre",["Invisible","Simple","Double"][f.rows]]);
  if (f.type==="pocket") rows.push(["Forme",pocketShapes[f.shape ?? "square"]],["Dimensions",size(f.width ?? 12,f.height ?? 14)],["Rentré du haut",cm(f.depth ?? 2)]);
  if (f.type==="collar") {
    rows.push(["Hauteur du pied",cm(f.height ?? 3)]);
    if (f.shape && !["straight","mandarin"].includes(f.shape)) rows.push(["Tombant",cm(f.fallHeight ?? 5)]);
    if(f.shape!=="mandarin")rows.push(["Rabattement",(f.foldAngle ?? 155)+"°"]);
  }
  if (f.type==="button" || f.type==="buttonhole") {
    rows.push(["Nombre",f.count ?? 1],f.type==="button" ? ["Diamètre",cm(f.diameter ?? 1.5)] : ["Fente",cm(f.length ?? 1.8)]);
    if (f.count>1) rows.push(["Entraxe",cm(f.spacing ?? 5)]);
  }
  if (f.type==="button") rows.push(["Perçage",(f.holes ?? 4)+" trous"],["Matière",buttonMaterials[f.buttonMaterial ?? "resin"]]);
  if (f.type==="fly") rows.push(["Glissière",cm(f.length ?? 14)],["Parement",cm(f.width ?? 3)]);
  if (f.type==="zipper" || f.type==="fly") {
    rows.push(["Chaîne",zipStyles[f.zipStyle ?? "metal"]+" · "+Math.round((f.chainWidth ?? .5)*10)+" mm"],
      ["Tirette",zipPulls[f.zipPull ?? "classic"]],
      ["Bas",f.type==="fly" || f.separable===false || f.zipStyle==="invisible" ? "Arrêt fixe" : "Séparable"]);
  }
  if (f.type==="zipper" && f.target) rows.push(["Bords en regard",(f.target.edges ?? [f.target.edge]).map(i=>i+1).join(", ")]);
  if (f.type==="topstitch") rows.push(["Distance au bord",cm(f.offset ?? .3)],["Longueur de point",cm(f.spacing ?? .3)],["Rangs",f.rows ?? 1]);
  return rows;
}
