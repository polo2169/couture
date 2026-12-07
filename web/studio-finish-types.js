export const finishTypes={
  pocket:"Poche plaquée",collar:"Col",button:"Boutons",buttonhole:"Boutonnières",
  hem:"Ourlet",topstitch:"Surpiqûre",zipper:"Fermeture éclair",fly:"Braguette zippée",lining:"Doublure",
};
export const pocketShapes={square:"Rectangulaire",round:"Fond arrondi",point:"Fond en pointe",shield:"Écusson"};
export const collarShapes={straight:"Col droit",round:"Col arrondi sur pied",point:"Col chemise sur pied"};
export const classicButtonColor="#655346", pearlButtonColor="#eee8dd";

export function finishLabel(f) {
  if (f.name?.trim()) return f.name.trim();
  if (f.type==="collar") return collarShapes[f.shape ?? "straight"];
  if (f.type==="button") return (f.count ?? 1)>1 ? "Rangée de boutons" : "Bouton";
  if (f.type==="buttonhole") return (f.count ?? 1)>1 ? "Rangée de boutonnières" : "Boutonnière";
  return finishTypes[f.type] ?? f.type;
}

export function finishProperties(f, panel, backPanel, otherFront) {
  const cm=n=>n.toLocaleString("fr-FR",{maximumFractionDigits:2})+" cm";
  const size=(n,m)=>cm(n).replace(" cm","")+" × "+cm(m);
  const rows=[];
  if (["hem","topstitch","collar","zipper"].includes(f.type)) {
    const edges=f.edges ?? [f.edge];
    rows.push([edges.length===1 ? "Bord" : "Bords",edges.map(i=>i+1).join(", ")]);
    if (edges.every(i=>Number.isFinite(panel?.edgeLengths?.[i]))) {
      const length=edges.reduce((n,i)=>n+panel.edgeLengths[i],0);
      rows.push([f.backNeck ? f.otherFront ? "Encolure du pan support" : "Encolure devant" : "Longueur de bord",cm(length)]);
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
  if (f.type==="pocket") rows.push(["Forme",pocketShapes[f.shape ?? "square"]],["Dimensions",size(f.width ?? 12,f.height ?? 14)],["Rentré du haut",cm(f.depth ?? 2)]);
  if (f.type==="collar") {
    rows.push(["Hauteur du pied",cm(f.height ?? 3)]);
    if (f.shape && f.shape!=="straight") rows.push(["Tombant",cm(f.fallHeight ?? 5)]);
    rows.push(["Rabattement",(f.foldAngle ?? 155)+"°"]);
  }
  if (f.type==="button" || f.type==="buttonhole") {
    rows.push(["Nombre",f.count ?? 1],f.type==="button" ? ["Diamètre",cm(f.diameter ?? 1.5)] : ["Fente",cm(f.length ?? 1.8)]);
    if (f.count>1) rows.push(["Entraxe",cm(f.spacing ?? 5)]);
  }
  if (f.type==="button") rows.push(["Perçage",(f.holes ?? 4)+" trous"]);
  if (f.type==="fly") rows.push(["Glissière",cm(f.length ?? 14)],["Parement",cm(f.width ?? 3)]);
  if (f.type==="zipper" && f.target) rows.push(["Bords en regard",(f.target.edges ?? [f.target.edge]).map(i=>i+1).join(", ")]);
  if (f.type==="topstitch") rows.push(["Distance au bord",cm(f.offset ?? .3)],["Longueur de point",cm(f.spacing ?? .3)],["Rangs",f.rows ?? 1]);
  return rows;
}
