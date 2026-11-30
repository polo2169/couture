import catalog from "../atelier/fabric_zones.json";

const byPiece = new Map(Object.entries(catalog).flatMap(([id, group]) =>
  group.pieces.map(piece => [piece, id])));

export function zoneForPiece(project, pieceId) {
  const garment = project?.garment ?? "skirt";
  if (garment === "trousers") {
    const [base, leg] = pieceId.split(":");
    if (leg === "left-leg" || leg === "right-leg")
      return byPiece.get(base) === "pockets" && project.settings?.fabricZones?.pockets ? "pockets" : leg;
  }
  if (garment === "dress" && project.patternId === "strapless-dress" && ["front", "back", "side-front", "side-back"].includes(pieceId))
    return "bodice";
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
  if (project?.garment === "trousers" && draft?.garment === "trousers") {
    visible.add("left-leg");
    visible.add("right-leg");
  }
  for (const piece of draft?.pieces ?? []) {
    if (piece.material && piece.material !== "fabric") continue;
    if (piece.materialCuts && !piece.materialCuts.some(cut => cut.material === "fabric")) continue;
    visible.add(zoneForPiece(project, piece.id));
    if (piece.sourceId && byPiece.get(piece.sourceId) === "pockets") visible.add("pockets");
  }
  return Object.entries(catalog)
    .filter(([id]) => visible.has(id))
    .map(([id, { label }]) => ({ id, label }));
}

export const materialNames = {
  fabric: "Tissu extérieur",
  lining: "Doublure",
  interfacing: "Entoilage",
  canvas: "Toile tailleur",
  specialty: "Feutre de dessous de col",
};
const materialDefaults = {
  lining: { kind: "satin", color: "#b9a9a0" },
  interfacing: { kind: "canvas", color: "#e3ddd1" },
  canvas: { kind: "canvas", color: "#c5b28e" },
  specialty: { kind: "wool", color: "#756e67" },
};

export function pieceMaterials(piece) {
  if (piece.materialCuts?.length) return [...new Set(piece.materialCuts.map(cut => cut.material))];
  return [piece.material || "fabric"];
}

export function fabricProject(project, zone) {
  const fabric = project?.settings?.fabricZones?.[zone];
  if (!fabric) return project;
  return { ...project, settings: { ...project.settings, fabric, color: fabric.color || project.settings.color } };
}

function sourceForCut(project, pieceId, material) {
  const { pieceFabrics = {}, materialFabrics = {}, fabricZones = {} } = project.settings;
  const key = material + "/" + pieceId;
  const sourceKey = material + "/" + pieceId.split(":")[0];
  if (pieceFabrics[key]) return [key, pieceFabrics[key]];
  if (pieceFabrics[sourceKey]) return [sourceKey, pieceFabrics[sourceKey]];
  if (material === "fabric") {
    const zone = zoneForPiece(project, pieceId);
    if (fabricZones[zone]) return [zone, fabricZones[zone]];
    return ["main", project.settings.fabric];
  }
  return [material, materialFabrics[material] || materialDefaults[material]];
}

export function pieceFabricKey(project, pieceId, material = "fabric") {
  return sourceForCut(project, pieceId, material)[0];
}

export function pieceFabricProject(project, pieceId, material = "fabric") {
  const [, fabric] = sourceForCut(project, pieceId, material);
  if (!fabric) return project;
  const color = fabric.color || materialDefaults[material]?.color || project.settings.color;
  return { ...project, settings: { ...project.settings, fabric, color } };
}

export function drapeGeometryKey(project) {
  if (!project) return "";
  const { color, colour, fabricColor, fabric, fabricZones, pieceFabrics, materialFabrics, printFabric, placement, materialPlacements, motifMatches, shapeEdits, ...shape } = project.settings || {};
  return JSON.stringify([project.garment ?? "skirt", project.patternId, project.profile, project.measures, shape]);
}
