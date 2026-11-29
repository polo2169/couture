import catalog from "../atelier/fabric_zones.json";

const byPiece = new Map(Object.entries(catalog).flatMap(([id, group]) =>
  group.pieces.map(piece => [piece, id])));

export function zoneForPiece(project, pieceId) {
  const garment = project?.garment ?? "skirt";
  if (garment === "dress" && (pieceId === "front" || pieceId === "back"))
    return project.patternId === "gathered-dress" ? "bodice" : pieceId;
  if (garment === "skirt" && /^(front|back)(-upper|-lower)?$/.test(pieceId))
    return pieceId.split("-")[0];
  if (garment === "shirt") {
    if (["front", "back", "back-yoke"].includes(pieceId)) return pieceId === "front" ? "front" : "back";
    if (["button-stand", "buttonholes"].includes(pieceId)) {
      const place = project?.settings?.buttonConfig?.position ?? "front";
      return ["front", "back"].includes(place) ? place : undefined;
    }
  }
  return byPiece.get(pieceId);
}

export function fabricZones(project, draft) {
  const visible = new Set();
  for (const piece of draft?.pieces ?? []) {
    if (piece.material && piece.material !== "fabric") continue;
    if (piece.materialCuts && !piece.materialCuts.some(cut => cut.material === "fabric")) continue;
    visible.add(zoneForPiece(project, piece.id));
  }
  return Object.entries(catalog)
    .filter(([id]) => visible.has(id))
    .map(([id, { label }]) => ({ id, label }));
}

export function fabricProject(project, zone) {
  const fabric = project?.settings?.fabricZones?.[zone];
  if (!fabric) return project;
  return { ...project, settings: { ...project.settings, fabric, color: fabric.color || project.settings.color } };
}

export function drapeGeometryKey(project) {
  if (!project) return "";
  const { color, colour, fabricColor, fabric, fabricZones, printFabric, placement, materialPlacements, ...shape } = project.settings || {};
  return JSON.stringify([project.garment ?? "skirt", project.patternId, project.profile, project.measures, shape]);
}
