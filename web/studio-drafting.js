import { remapDimensionLinks } from "./studio-dimension-remap.js";
import { transformFinishes, relinkFinishes, followBackNeckVertices } from "./studio-finish-edit.js";
import { mapCurveControl, mapSketchExtras, measureDrawingEdge, splitDrawingEdge } from "./custom-drawing-geometry.js";

export function newPieceId() {
  return "piece-" + (globalThis.crypto?.randomUUID?.() ?? (Date.now().toString(36)+Math.random().toString(36).slice(2)));
}

export function mirroredPiece(piece, sheetOrigin) {
  const reflect = ([x,y]) => [-x,y];
  if (piece.paper) throw new Error("Le gabarit de coupe de référence conserve son sens.");
  const {sketchEditing, ...source} = piece;
  return {...source, ...mapSketchExtras(piece,reflect), id:newPieceId(), name:piece.name.slice(0,55)+" · miroir", quantity:1, sheetOrigin,
    vertices:piece.vertices.map(reflect),
    ...(piece.finishes && {finishes:relinkFinishes(transformFinishes(piece.finishes,reflect),()=>null)}),
    curves:Object.fromEntries(Object.entries(piece.curves ?? {}).map(([i,p])=>[i,mapCurveControl(p,reflect)])),
    ...(piece.notches && {notches:piece.notches.map(n=>({...n}))}),
    ...(piece.internalLines && {internalLines:piece.internalLines.map(line=>["circle","ellipse"].includes(line.type)
      ? {...line,center:reflect(line.center),...(line.angle && {angle:-line.angle})} : line.map(reflect))})};
}

export function splitPatternEdge(project, pieceId, edge, fraction, reverse, sourceVertexLimit) {
  if (!(fraction > 0 && fraction < 1)) throw new Error("Place la division entre les deux extrémités du bord.");
  const {customPieces, customSeams = []} = project.settings;
  const isSelected = ref => ref.pieceId === pieceId && ref.edge === edge;
  const join = customSeams.find(s => isSelected(s.a) || isSelected(s.b));
  const cuts = new Map();
  function add(ref, f) {
    const list = cuts.get(ref.pieceId) ?? [];
    list.push({edge:ref.edge, fraction:f});
    cuts.set(ref.pieceId,list);
  }
  add({pieceId,edge},fraction);
  const flipped = join?.reverse ?? reverse;
  if (join) {
    if (typeof flipped !== "boolean") throw new Error("Choisis comment les deux bords se correspondent.");
    add(isSelected(join.a) ? join.b : join.a, flipped ? 1-fraction : fraction);
    if (customSeams.length >= 128) throw new Error("La division dépasserait 128 coutures.");
  }
  const pieces = customPieces.map(piece => {
    const list = cuts.get(piece.id);
    if (!list) return piece;
    const limit=piece.id===pieceId && sourceVertexLimit ? sourceVertexLimit : (piece.paper ? 512 : 128);
    if (piece.vertices.length + list.length > limit)
      throw new Error("La pièce a atteint sa limite de sommets.");
    // Work back from the highest edge. A dart can join two edges of the same piece.
    return list.sort((a,b)=>b.edge-a.edge).reduce((next, cut) => {
      const measure = measureDrawingEdge(next,cut.edge);
      return splitDrawingEdge(next,cut.edge,measure.parameter(cut.fraction));
    }, piece);
  });
  function renumber(ref, half = 0) {
    const shift = (cuts.get(ref.pieceId) ?? []).filter(cut=>cut.edge < ref.edge).length;
    return {...ref, edge:ref.edge+shift+half};
  }
  const seams = customSeams.flatMap(seam => seam === join
    ? [0,1].map(half => ({...seam, reverse:flipped, a:renumber(seam.a,half), b:renumber(seam.b,flipped ? 1-half : half)}))
    : [{...seam, a:renumber(seam.a), b:renumber(seam.b)}]);
  let linked=pieces;
  for(const [i,prior] of customPieces.entries()){
    if(cuts.has(prior.id))linked=followBackNeckVertices(linked,prior,pieces[i]);
  }
  const refs=remapDimensionLinks(project.settings,ref=>{
    if (ref.kind!=="edge" || !cuts.has(ref.pieceId)) return [ref];
    const edge={pieceId:ref.pieceId,edge:ref.index};
    const count=cuts.get(ref.pieceId).filter(c=>c.edge===ref.index).length;
    return Array.from({length:count+1},(_,i)=>({...ref,index:renumber(edge,i).edge}));
  });
  return {...project,settings:{...project.settings,...refs,customPieces:linked,customSeams:seams}};
}
