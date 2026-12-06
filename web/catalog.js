import { modelFit } from "./models.js";
export const GARMENTS = {
  custom: {label: "Dessin libre", title: "Patron libre", panel: "Assemblage des pièces", features: []},
  skirt: {
    label: "Jupe",
    title: "Jupe droite",
    panel: "Réglages de la jupe",
    features: ["waistband", "pocket", "pleats", "loops", "slit"],
  },
  dress: {
    label: "Robe",
    title: "Robe trapèze",
    panel: "Réglages de la robe",
    features: ["pocket"],
  },
  shirt: {
    label: "Chemise",
    title: "Chemise droite",
    panel: "Réglages de la chemise",
    features: ["pocket"],
  },
  trousers: {
    label: "Pantalon",
    title: "Pantalon droit",
    panel: "Réglages du pantalon",
    features: ["pocket", "loops"],
  },
  waistcoat: {
    label: "Gilet",
    title: "Gilet de costume",
    panel: "Réglages du gilet",
    features: [],
  },
  jacket: {
    label: "Veste",
    title: "Veste de costume",
    panel: "Réglages de la veste",
    features: [],
  },
};
export const garmentOf = (p) => p?.garment ?? "skirt";
export const tailoredTop = (garment) => garment === "waistcoat" || garment === "jacket";
export const upperBody = (garment) => garment === "shirt" || garment === "dress" || tailoredTop(garment);
export const PROFILES = {
  femme: {
    height: 168,
    waist: 72,
    hip: 96,
    hipDepth: 20,
    chest: 92,
    neck: 36,
    shoulder: 38,
    armLength: 59,
    wrist: 16,
    inseam: 77,
    rise: 26,
    thigh: 56,
    biceps: 27, hpsToBust: 27.5, hpsToWaistBack: 39.5, waistToArmpit: 17,
    shoulderToElbow: 34, shoulderSlope: 13, highHip: 90, waistToHighHip: 12.5,
  },
  homme: {
    height: 178,
    waist: 84,
    hip: 100,
    hipDepth: 22,
    chest: 100,
    neck: 40,
    shoulder: 44,
    armLength: 63,
    wrist: 18,
    inseam: 81,
    rise: 28,
    thigh: 60,
    biceps: 35, hpsToBust: 28, hpsToWaistBack: 47, waistToArmpit: 21,
    shoulderToElbow: 36, shoulderSlope: 13, highHip: 87, waistToHighHip: 13,
  },
  enfant: {
    height: 128,
    waist: 59,
    hip: 69,
    hipDepth: 14,
    chest: 65,
    neck: 29,
    shoulder: 30,
    armLength: 43,
    wrist: 13,
    inseam: 58,
    rise: 21,
    thigh: 39,
    biceps: 21, hpsToBust: 20, hpsToWaistBack: 32, waistToArmpit: 14,
    shoulderToElbow: 25, shoulderSlope: 13, highHip: 65, waistToHighHip: 10,
  },
};
export const MEASURES = {
  height: ["Stature", 60, 230],
  waist: ["Tour de taille", 34, 200],
  hip: ["Tour de bassin", 36, 220],
  hipDepth: ["Hauteur de bassin", 7, 45],
  chest: ["Tour de poitrine", 42, 210],
  upperBust: ["Tour de haut de poitrine", 38, 210],
  underBust: ["Tour de dessous de poitrine", 34, 205],
  neck: ["Tour de cou", 22, 65],
  wrist: ["Tour de poignet", 8, 38],
  shoulder: ["Carrure d’épaule à épaule", 20, 75],
  armLength: ["Longueur de bras", 18, 95],
  crotchToKnee: ["Entrejambe au genou", 8, 76],
  knee: ["Tour de genou", 17, 90],
  ankle: ["Tour de cheville", 12, 65],
  inseam: ["Entrejambe", 15, 120],
  rise: ["Hauteur de montant", 12, 48],
  thigh: ["Tour de cuisse", 20, 125],
  biceps: ["Tour de bras", 12, 68],
  hpsToBust: ["Base du cou à la poitrine", 10, 55],
  hpsToWaistBack: ["Base du cou à la taille dos", 20, 75],
  waistToArmpit: ["Taille à l’aisselle", 6, 45],
  shoulderToElbow: ["Épaule au coude", 12, 55],
  shoulderSlope: ["Pente d’épaule", 1, 35, "°"],
  highHip: ["Tour de petites hanches", 35, 210],
  waistToHighHip: ["Taille aux petites hanches", 5, 28],
};
export function measureKeys(garment, patternId) {
  if (garment === "custom") return ["height", "chest", "waist", "hip", "hipDepth", "shoulder", "neck", "hpsToWaistBack"];
  return [
    "height",
    "waist",
    "hip",
    "hipDepth",
    ...(upperBody(garment)
      ? [
          "chest",
          "neck",
          "shoulder",
          ...(["shirt", "jacket"].includes(garment) ? ["armLength"] : []),
          ...(garment === "dress" ? ["hpsToWaistBack", "waistToArmpit", "shoulderSlope"] : []),
          ...(tailoredTop(garment) ? ["hpsToBust", "hpsToWaistBack", "waistToArmpit", "shoulderSlope", "highHip", "waistToHighHip"] : []),
          ...(garment === "jacket" ? ["biceps", "shoulderToElbow", "wrist"] : []),
          ...(["band-blouse", "overshirt"].includes(patternId)
            ? ["wrist"]
            : []),
        ]
      : garment === "trousers"
        ? ["rise", "inseam", "thigh"]
        : []),
  ];
}
export function fillMeasures(garment, profile, measured = {}, patternId) {
  return {
    ...Object.fromEntries(
      measureKeys(garment, patternId).map((k) => [k, PROFILES[profile][k]]),
    ),
    ...measured,
  };
}
export function defaultLength(garment, profile, measures, patternId) {
  if (garment === "dress") {
    if (patternId === "strappy-dress") return { femme: 98, homme: 105, enfant: 70 }[profile];
    if (patternId === "strapless-dress") return { femme: 100, homme: 108, enfant: 71 }[profile];
    const lengths = patternId === "gathered-dress"
      ? { femme: 102, homme: 110, enfant: 73 }
      : { femme: 96, homme: 103, enfant: 68 };
    return lengths[profile];
  }
  if (garment === "trousers")
    return Math.min(155, Math.max(30, (measures.rise ?? PROFILES[profile].rise) + (measures.inseam ?? PROFILES[profile].inseam)));
  if (patternId === "overshirt")
    return { femme: 72, homme: 78, enfant: 56 }[profile];
  if (patternId === "band-blouse")
    return { femme: 60, homme: 65, enfant: 47 }[profile];
  if (garment === "shirt") return { femme: 65, homme: 72, enfant: 51 }[profile];
  if (garment === "waistcoat") return { femme: 54, homme: 59, enfant: 43 }[profile];
  if (garment === "jacket") return { femme: 67, homme: 73, enfant: 51 }[profile];
  return profile === "enfant" ? 40 : 60;
}
export function controlLimits(p) {
  switch (garmentOf(p)) {
    case "dress": {
      const reference = PROFILES[p.profile];
      const scale = (p.measures.height ?? reference.height) / reference.height;
      const waistY = p.measures.hpsToWaistBack ??
        reference.hpsToWaistBack * scale;
      const underarm = waistY - (p.measures.waistToArmpit ?? reference.waistToArmpit * scale) + 1;
      const shoulderBridge = (p.measures.shoulder ?? reference.shoulder) * .19;
      return {
        length: [Math.ceil(waistY + (p.measures.hipDepth ?? reference.hipDepth) + (p.settings.hem ?? 3) + 2), 170],
        ease: p.patternId === "strapless-dress" ? [2, 8] : [4, 40],
        hipEase: [2, 40],
        flare: [0, 80],
        strapLength: [Math.max(12, Math.ceil((shoulderBridge + 1 / .46) * 10) / 10),
          Math.min(50, Math.floor((shoulderBridge + (underarm - 1) / .54) * 10) / 10)],
      };
    }
    case "waistcoat":
    case "jacket":
    case "shirt":
      return {
        length: [25, 120],
        ease: [3, 40],
        hipEase: [2, 45],
        flare: [-12, 30],
      };
    case "trousers":
      return {
        length: [Math.max(30, Math.floor((p.measures.rise ?? 26) + (p.settings.hem ?? 3) + 7) + 1), 155],
        ease: [0, 30],
        hipEase: [2, 45],
        flare: [-16, 30],
      };
    default:
      return {
        length: [Math.floor(p.measures.hipDepth + 10), 105],
        ease: [0, 16],
        hipEase: [0, 20],
        flare: [-6, 40],
      };
  }
}
export const POSITIONS = {
  front: "Devant",
  back: "Dos",
  left: "Côté gauche",
  right: "Côté droit",
};
export function defaultButtons(garment, profile) {
  const shirt = garment === "shirt",
    child = profile === "enfant";
  return {
    position: "front",
    orientation: "vertical",
    count: shirt ? (child ? 4 : 5) : 3,
    spacing: shirt ? (child ? 6 : 8) : 4,
    start: 2,
    offset: 0,
    mode: shirt ? "opening" : "decorative",
    diameter: 1.2,
    holeDirection: "vertical",
  };
}
export const defaultZip = (profile) => ({
  position: "front",
  length: profile === "enfant" ? 10 : 15,
  visible: true,
});
export function switchFit(old, type, length, measures) {
  const g = garmentOf(old);
  if (g === "custom") return old.settings;
  const next = { ...old.settings, length };
  const currentFit = modelFit(old.patternId, g, old.profile);
  const targetFit = modelFit(old.patternId, g, type);
  for (const field of ["ease", "hipEase", ...(old.patternId === "strappy-dress" ? ["strapWidth"] : [])]) {
    if (old.settings[field] === currentFit[field])
      next[field] = targetFit[field];
  }
  for (const [key, factory] of [
    ["buttonConfig", (p) => defaultButtons(g, p)],
    ["zipConfig", defaultZip],
  ]) {
    if (old.settings[key]) {
      const prev = factory(old.profile),
        target = factory(type);
      next[key] = Object.fromEntries(
        Object.entries(old.settings[key]).map(([k, v]) => [
          k,
          prev[k] === v ? target[k] : v,
        ]),
      );
    }
  }
  if (old.patternId === "strappy-dress" && next.strapLength != null) {
    const [min, max] = controlLimits({ ...old, profile: type, measures, settings: next }).strapLength;
    next.strapLength = Math.max(min, Math.min(max, next.strapLength));
  }
  return next;
}

export const measurementGroups = [
  { name: "Buste et épaules", fields: ["height", "chest", "upperBust", "underBust", "neck", "shoulder", "shoulderSlope", "hpsToBust", "hpsToWaistBack", "waistToArmpit"] },
  { name: "Bras et poignets", fields: ["biceps", "armLength", "shoulderToElbow", "wrist"] },
  { name: "Bassin et jambes", fields: ["waist", "highHip", "hip", "waistToHighHip", "hipDepth", "rise", "thigh", "inseam", "crotchToKnee", "knee", "ankle"] },
];

// Keep an intentional hem adjustment when the person's leg measurements change.
export function withMeasurements(project, measures) {
  if (project.patternId === "strappy-dress" && project.settings.strapLength != null) {
    const [min, max] = controlLimits({ ...project, measures }).strapLength;
    const strapLength = Math.max(min, Math.min(max, project.settings.strapLength));
    return { ...project, measures, settings: { ...project.settings, strapLength } };
  }
  if (garmentOf(project) !== "trousers") return { ...project, measures };
  const standard = (m) => defaultLength("trousers", project.profile, m);
  const difference = standard(measures) - standard(project.measures);
  if (!difference) return { ...project, measures };
  const length = Math.max(30, Math.min(155, (project.settings.length ?? standard(project.measures)) + difference));
  return { ...project, measures, settings: { ...project.settings, length } };
}
