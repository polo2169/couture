// The three original blocks omit patternId in saved projects, including earlier files.
export const MODELS = [
  {
    id: "overshirt",
    garment: "shirt",
    patternId: "overshirt",
    name: "Chemise à pans arrondis",
    subtitle: "Col à pointes · épaules descendues",
    color: "#9BA8AA",
    description:
      "Une chemise ample à col rabattu. Le dos s’allonge sous l’empiècement, avec un pli central et des poignets hauts.",
    reference: {
      name: "Este · Atelier Jupe",
      url: "https://atelierjupe.com/fr/products/este-shirt-pdf-pattern",
      detail:
        "Épaules tombantes, empiècement dos avec pli et option de manche longue à poignet.",
    },
  },
  {
    id: "band-blouse",
    garment: "shirt",
    patternId: "band-blouse",
    name: "Blouse à col officier",
    subtitle: "Col droit · manches froncées",
    color: "#BB987E",
    description:
      "Un petit col droit dégage l’encolure. Les manches prennent du volume au-dessus de poignets étroits et le buste est plus court que celui de la chemise à pans.",
    reference: {
      name: "Allure · Maison Essentielle",
      url: "https://maisonessentielle.com/produit/patron-la-blouse-allure-the-allure-blouse-pattern-pdf/",
      detail:
        "Blouse à col officier, empiècement d’épaules, fronces et poignets boutonnés.",
    },
  },
  {
    id: "straight-shirt",
    garment: "shirt",
    name: "Chemise droite",
    subtitle: "Col à pointes · manche droite",
    color: "#84856A",
    description:
      "La chemise de base de l’atelier, à col sur pied et manches longues terminées par un ourlet.",
  },
  {
    id: "wide-trousers",
    garment: "trousers",
    patternId: "wide-trousers",
    name: "Pantalon large",
    subtitle: "Jambe ample · taille montée",
    color: "#8F8976",
    description:
      "La jambe conserve de l’ampleur du genou au bas. La ceinture et la fourche sont tracées aux mesures du mannequin.",
  },
  {
    id: "straight-trousers",
    garment: "trousers",
    name: "Pantalon droit",
    subtitle: "Jambe droite · taille montée",
    color: "#536676",
    description:
      "Un pantalon droit à ceinture rapportée. L’entrejambe, le montant et le tour de cuisse déterminent la coupe.",
  },
  {
    id: "straight-skirt",
    garment: "skirt",
    name: "Jupe droite",
    subtitle: "Pinces · ceinture rapportée",
    color: "#A65F48",
    description:
      "La jupe à pinces de l’atelier, avec ceinture. Les plis couchés et les finitions se règlent dans le projet.",
  },
];
export const modelById = (id) => MODELS.find((model) => model.id === id);
export function modelOf(project) {
  return MODELS.find(
    (model) =>
      model.garment === (project?.garment || "skirt") &&
      model.patternId === (project?.patternId || undefined),
  );
}

export function modelFit(patternId, garment, profile) {
  const child = profile === "enfant";
  if (patternId === "overshirt")
    return { ease: child ? 18 : 24, hipEase: child ? 12 : 16, hem: 1 };
  if (patternId === "band-blouse")
    return { ease: child ? 12 : 16, hipEase: child ? 8 : 10, hem: 1 };
  return {
    ease: garment === "shirt" ? (child ? 8 : 12) : 4,
    hipEase: patternId === "wide-trousers" ? 10 : garment === "skirt" ? 4 : 6,
    hem: garment === "shirt" ? 2 : 3,
  };
}
