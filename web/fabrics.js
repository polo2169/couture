export const FABRICS = {
  canvas: "Toile de coton",
  denim: "Denim",
  twill: "Sergé de coton",
  satin: "Satin de doublure",
  wool: "Drap de laine",
  gingham: "Vichy",
  stripe: "Popeline rayée",
};
export function defaultFabric(project) {
  if (project.patternId === "five-pocket-jeans") return "denim";
  if (["chinos", "charlie"].includes(project.patternId)) return "twill";
  if (
    ["waistcoat", "jacket"].includes(project.garment) ||
    project.patternId === "dress-trousers"
  )
    return "wool";
  return "canvas";
}
export const motif = (kind) => ["photo", "stripe", "gingham"].includes(kind);
export const sampleUrl = (id) =>
  /^[a-f0-9]{64}$/.test(id) ? "/api/fabrics/" + id + ".jpg" : undefined;
export function selectedFabric(project) {
  const f = project.settings?.fabric || {};
  return {
    ...f,
    kind:
      FABRICS[f.kind] || f.kind === "photo" ? f.kind : defaultFabric(project),
    widthCm: Math.min(80, Math.max(0.5, Number(f.widthCm) || 8)),
    angle: Math.min(180, Math.max(-180, Number(f.angle) || 0)),
  };
}

// Shared tile for the swatch, pattern at scale and the WebGL garment.
const tiles = new Map();
export function printTile(kind, color) {
  const key = kind + color;
  if (tiles.has(key)) return tiles.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f6f0e4";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = color;
  if (kind === "gingham") {
    ctx.globalAlpha = 0.64;
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillRect(0, 0, 128, 64);
  } else {
    ctx.fillRect(0, 0, 23, 128);
    ctx.fillRect(31, 0, 5, 128);
  }
  ctx.globalAlpha = 0.07;
  for (let i = 0; i < 128; i += 3) {
    ctx.fillStyle = "#29231d";
    ctx.fillRect(i, 0, 1, 128);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, i, 128, 1);
  }
  const tile = { canvas, url: canvas.toDataURL("image/png") };
  if (tiles.size > 32) tiles.clear();
  tiles.set(key, tile);
  return tile;
}
export function tileUrl(project) {
  const f = selectedFabric(project);
  if (f.kind === "photo") return sampleUrl(f.sampleId);
  if (motif(f.kind))
    return printTile(f.kind, project.settings.color || "#536676").url;
}
export const blobData = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("La photo n’a pas pu être lue."));
    reader.readAsDataURL(blob);
  });
export async function uploadSample(data) {
  const res = await fetch("/api/fabrics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(
      detail.detail || "L’échantillon n’a pas pu être enregistré.",
    );
  }
  return res.json();
}
const assignments = ["fabricZones", "materialFabrics", "pieceFabrics"];
export function fabricSpecs(settings) {
  return [settings.fabric, ...assignments.flatMap(key => Object.values(settings[key] || {}))].filter(Boolean);
}
function photoSpecs(settings) {
  const specs = fabricSpecs(settings);
  return [...new Map(specs.filter((spec) => spec?.kind === "photo").map((spec) => [spec.sampleId, spec])).values()];
}
async function packSample(spec) {
  const url = sampleUrl(spec.sampleId);
  if (!url) throw new Error("L’échantillon du projet est invalide.");
  const res = await fetch(url);
  if (!res.ok || !res.headers.get("content-type")?.includes("image/jpeg"))
    throw new Error(
      "La sauvegarde nécessite la photo du tissu. Réessaie lorsque l’échantillon est disponible.",
    );
  return {
    image: await blobData(await res.blob()),
    name: spec.name || "Tissu photographié",
    widthCm: spec.widthCm,
  };
}
export async function packSamples(project) {
  const specs = photoSpecs(project.settings);
  if (!specs.length) return {};
  // Keep the original envelope for projects using only a primary photograph.
  if (specs.length === 1 && project.settings.fabric?.kind === "photo" &&
      !assignments.some(key => project.settings[key]))
    return { fabricSample: await packSample(specs[0]) };
  const samples = await Promise.all(specs.map(async (spec) => [spec.sampleId, await packSample(spec)]));
  return { fabricSamples: Object.fromEntries(samples) };
}
export async function unpackSamples(project, backup) {
  const settings = project.settings;
  const samples = { ...backup.fabricSamples };
  if (backup.fabricSample && settings.fabric?.kind === "photo")
    samples[settings.fabric.sampleId] = backup.fabricSample;
  const resolved = new Map();
  for (const spec of photoSpecs(settings)) {
    if (!sampleUrl(spec.sampleId)) throw new Error("L’échantillon du projet est invalide.");
    if (Object.hasOwn(samples, spec.sampleId)) {
      const { name, image, widthCm } = samples[spec.sampleId];
      const stored = await uploadSample({ name, image, widthCm });
      resolved.set(spec.sampleId, stored);
    }
  }
  if (!resolved.size) return project;
  function remap(spec) {
    const sample = spec?.kind === "photo" && resolved.get(spec.sampleId);
    return sample ? { ...spec, sampleId: sample.id, name: sample.name, averageColor: sample.averageColor } : spec;
  }
  const next = { ...settings };
  if (settings.motifMatches) {
    next.motifMatches = Object.fromEntries(Object.entries(settings.motifMatches).map(([key, match]) => {
      const updated = key.startsWith("photo-") && resolved.get(key.slice(6));
      return [updated ? "photo-" + updated.id : key, match];
    }));
  }
  if (settings.fabric) next.fabric = remap(settings.fabric);
  for (const key of assignments) {
    if (settings[key])
      next[key] = Object.fromEntries(Object.entries(settings[key]).map(([id, spec]) => [id, remap(spec)]));
  }
  return { ...project, settings: next };
}
