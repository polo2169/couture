import { appendSketchMark, copySketch, pasteSketch } from "./studio-clipboard-model.js";
import { mirrorTransform, selectionBounds, transformSelection } from "./studio-transform.js";
import { arrange } from "./studio-sheet-layout.js";
import { nativeLiningSource } from "./studio-native-lining.js";
import { transformFinishes } from "./studio-finish-edit.js";

const opposite = {left:"right",right:"left",leftArm:"rightArm",rightArm:"leftArm",leftLeg:"rightLeg",rightLeg:"leftLeg"};

export function mirroredMount(mount={}) {
  const {face="front",zone="torso",x=0} = mount;
  const flatAt=mount.flatAt;
  return {...mount,x:x ? -x : 0,face:opposite[face] ?? face,
    ...(mount.zone && {zone:opposite[zone] ?? zone}),
    ...(mount.rotation && {rotation:-mount.rotation}),
    ...(flatAt && {flatAt:{...flatAt,x:flatAt.x ? -flatAt.x : 0}})};
}

// Keep the same registration point on the sheet as the reflected geometry.
// Internal lines belong to their panel. A second outline edge is an independent open trace.
export function mirrorSketchCopy(project, mirrored, selection, matrix, layouts, fabricOf) {
  const part = selection ?? {id:mirrored.id,kind:"body"};
  const settings = project.settings;
  const source = settings.customPieces.find(piece=>piece.id===part.id);
  if (!source || mirrored.id!==part.id) throw new Error("La sélection à refléter a changé.");
  const reflectedProject = {...project,settings:{...settings,
    customPieces:settings.customPieces.map(piece=>piece===source ? mirrored : piece)}};
  const payload = copySketch(reflectedProject,part,null,layouts,fabricOf);
  if (part.kind==="internal") return appendSketchMark(project,source,payload.mark,payload.sketchConstraints);
  if (part.kind==="body" && matrix.sx<0) {
    const item = payload.items[0];
    item.mount = mirroredMount(item.mount);
  }
  const box = selectionBounds(mirrored,part);
  const [ox,oy] = layouts?.get(part.id) ?? source.sheetOrigin ?? [0,0];
  const center = [ox+box.x+box.width/2,oy+box.y+box.height/2];
  return pasteSketch(project,payload,null,layouts,center,fabricOf);
}


function mirrorName(source,names) {
  const base=source.replace(/ · miroir(?: \d+)?$/u, "");
  for (let n=1;;n++) {
    const suffix=n===1 ? " · miroir" : " · miroir "+n;
    const name=base.slice(0,64-suffix.length)+suffix;
    if (!names.has(name)) return name;
  }
}

// A reflected shell takes its own lining and every join internal to that set.
// A seam going to a panel outside the set still belongs to the original garment.
export function mirrorWholePanel(project,pieceId,fabricOf) {
  const pieces=project.settings.customPieces??[];
  const source=pieces.find(p=>p.id===pieceId);
  if (!source || source.closed===false || source.sketchRole) throw new Error("Choisis une pièce fermée et validée à dupliquer en miroir.");
  const {layouts}=arrange(pieces);
  const linked=pieces.filter(p=>nativeLiningSource(p,pieces)===pieceId);
  const selectedIds=[pieceId,...linked.map(p=>p.id)];
  if (pieces.length+selectedIds.length>24) throw new Error("Cette symétrie dépasserait les 24 pièces du patron.");
  const payload=copySketch(project,{kind:"body",id:pieceId},selectedIds,layouts,fabricOf);
  const matrix=mirrorTransform("vertical",0);
  for (const item of payload.items) {
    const box=selectionBounds(item.piece,{kind:"body"});
    const mirrored=transformSelection(item.piece,{kind:"body"},matrix);
    // Hand-specific tailor marks must print on the opposite cut after reflection.
    if (mirrored.paper?.marks.some(m=>m.hand==="gauche" || m.hand==="droite")) {
      mirrored.paper={...mirrored.paper,marks:mirrored.paper.marks.map(m=>m.hand==="gauche" || m.hand==="droite"
        ? {...m,hand:m.hand==="gauche"?"droite":"gauche"} : m)};
    }
    if (mirrored.finishes?.some(f=>Array.isArray(f.target?.position))) mirrored.finishes=mirrored.finishes.map(f=>
      Array.isArray(f.target?.position) && selectedIds.includes(f.target.pieceId)
        ? {...f,target:transformFinishes([f.target],([x,y])=>[-x,y])[0]} : f);
    if (linked.some(p=>p.id===item.piece.id)) mirrored.nativeLiningFor=pieceId;
    item.piece=mirrored;
    item.mount=mirroredMount(item.mount);
    item.origin=[item.origin[0]+2*box.x+box.width,item.origin[1]];
  }
  const result=pasteSketch(project,payload,null,layouts,null,fabricOf);
  const names=new Set(pieces.map(p=>p.name));
  const renamed=new Map();
  for(const [i,id] of result.pieceIds.entries()) {
    const name=mirrorName(payload.items[i].piece.name,names);
    renamed.set(id,name);names.add(name);
  }
  const id=result.pieceIds[payload.items.findIndex(item=>item.piece.id===pieceId)];
  const settings=result.project.settings;
  const customPieces=settings.customPieces.map(p=>renamed.has(p.id)?{...p,name:renamed.get(p.id)}:p);
  return {...result,project:{...result.project,settings:{...settings,customPieces}},pieceId:id,selection:{kind:"body",id}};
}
