import { appendSketchMark, copySketch, pasteSketch } from "./studio-clipboard-model.js";
import { selectionBounds } from "./studio-transform.js";

const opposite = {left:"right",right:"left",leftArm:"rightArm",rightArm:"leftArm",leftLeg:"rightLeg",rightLeg:"leftLeg"};

export function mirroredMount(mount={}) {
  const {face="front",zone="torso",x=0} = mount;
  // Stage a centred torso panel on its other face so both copies can be picked before sewing.
  const stagedFace = !(zone in opposite) && Math.abs(x)<.1 && !opposite[face]
    ? face==="back" ? "front" : "back" : opposite[face] ?? face;
  return {...mount,...(mount.rotation && {rotation:-mount.rotation}),x:x ? -x : 0,face:stagedFace,...(mount.zone && {zone:opposite[zone] ?? zone})};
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
