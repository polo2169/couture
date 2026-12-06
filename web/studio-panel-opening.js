import { newPieceId } from "./studio-drafting.js";
import { splitStudioPanel } from "./studio-panel-split.js";

export function buttonRowOnOpening({top,bottom,axis},count,diameter,overlap) {
  if (!Number.isInteger(count) || count<1 || count>16) throw new Error("Choisis entre 1 et 16 boutons.");
  if (!Number.isFinite(diameter) || diameter<.3 || diameter>6) throw new Error("Le diamètre du bouton doit être compris entre 0,3 et 6 cm.");
  if (!Number.isFinite(overlap) || overlap<diameter+.4 || overlap>12) throw new Error("Prévois une croisure entre le diamètre du bouton + 0,4 cm et 12 cm.");
  const length=bottom[1]-top[1];
  // Leave the same clearance at the neck and hem; centre a single button.
  const margin=Math.max(diameter/2+.2,Math.min(3,length*.1));
  if (length<2*margin) throw new Error("Cette ouverture est trop courte pour ce diamètre de bouton.");
  const spacing=count===1 ? 5 : Math.min(40,(length-2*margin)/(count-1));
  if (count>1 && spacing<Math.max(.5,diameter)) throw new Error("Réduis le nombre ou le diamètre des boutons pour les espacer sur cette ouverture.");
  return {count,spacing,diameter,position:[axis,(top[1]+bottom[1]-(count-1)*spacing)/2]};
}

export function createPanelOpening(project,pieceId,{mode="free",count=6,diameter=1.5,overlap=3,...options}={}) {
  if (!["free","zipper","buttons"].includes(mode)) throw new Error("Choisis une finition d’ouverture.");
  const cut=splitStudioPanel(project,pieceId,{...options,overlap:mode==="buttons"?overlap:0});
  if (mode==="free") return cut;
  const settings=cut.project.settings, id=newPieceId();
  const attachments=new Map();
  if (mode==="zipper") {
    const tape=ref=>{
      const piece=settings.customPieces.find(p=>p.id===ref.pieceId);
      return {edges:[ref.edge],reverse:piece.vertices[ref.edge][1]>piece.vertices[(ref.edge+1)%piece.vertices.length][1]};
    };
    attachments.set(cut.left.pieceId,{id,type:"zipper",name:"Zip d’ouverture",...tape(cut.left),zipPosition:1,
      target:{pieceId:cut.right.pieceId,...tape(cut.right)}});
  } else {
    const row=buttonRowOnOpening(cut,count,diameter,overlap), holeId=newPieceId();
    attachments.set(cut.left.pieceId,{...row,id,type:"button",name:"Rangée de boutons",target:{pieceId:cut.right.pieceId,holeId}});
    attachments.set(cut.right.pieceId,{...row,id:holeId,type:"buttonhole",name:"Boutonnières en regard",length:diameter+.3});
  }
  const customPieces=settings.customPieces.map(piece=>attachments.has(piece.id)?
    {...piece,finishes:[...(piece.finishes??[]),attachments.get(piece.id)]}:piece);
  return {...cut,project:{...cut.project,settings:{...settings,customPieces}},finishId:id};
}
