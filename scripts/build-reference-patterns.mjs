// Optional maintenance tool. Requires Node 22.12+ and a separate npm installation:
// npm install --prefix /tmp/lisiere-freesewing @freesewing/{simon,simone,charlie,models,plugin-theme,config,plugin-transform}@4.10.2
// node scripts/build-reference-patterns.mjs /tmp/lisiere-freesewing
import { Wahid } from "@freesewing/wahid";
import { Jaeger } from "@freesewing/jaeger";
import { tailoringLabels, tailoringShape } from "./tailoring-draft.mjs";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dependencyDirectory = process.argv[2];
if (!dependencyDirectory)
  throw new Error("Indiquer le répertoire des dépendances FreeSewing.");
const require = createRequire(
  join(resolve(dependencyDirectory), "package.json"),
);
const load = (name) =>
  import(pathToFileURL(require.resolve("@freesewing/" + name)).href);
const [{ Simon }, { Simone }, { Charlie }, models, { plugin: theme }] =
  await Promise.all(
    ["simon", "simone", "charlie", "models", "plugin-theme"].map(load),
  );
const output = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../public/vendor-patterns",
);
const version = "4.10.2";
const designer = "Joost De Cock";
const licenseText = await readFile(join(output, "LICENSE.txt"), "utf8");
const refs = [
  {
    id: "simon",
    Design: Simon,
    name: "Simon",
    garment: "shirt",
    model: "cisMaleAdult38",
    profile: "homme",
    options: { boxPleat: true, hemStyle: "baseball" },
    description:
      "Chemise boutonnée à col à pointes. Le pli creux sous l’empiècement, les pans arrondis et les manches longues à patte et poignet caractérisent cette version.",
  },
  {
    id: "simone",
    Design: Simone,
    name: "Simone",
    garment: "shirt",
    model: "cisFemaleAdult34",
    profile: "femme",
    options: {
      sleeveStyle: "short",
      backDarts: "always",
      hemStyle: "straight",
    },
    description:
      "Chemisier ajusté à la poitrine, avec des pinces latérales devant et des pinces de taille au dos. Cette version associe un col à pointes, des manches courtes et un bas droit.",
  },
  {
    id: "charlie",
    Design: Charlie,
    name: "Charlie",
    garment: "trousers",
    model: "cisMaleAdult38",
    profile: "homme",
    options: {},
    description:
      "Chino à ceinture rapportée, braguette, poches avant obliques et poches dos passepoilées. Le patron comprend les fonds et parementures de poche ainsi que les passants.",
  },
  {
    id: "wahid",
    Design: Wahid,
    name: "Wahid",
    garment: "waistcoat",
    model: "cisMaleAdult38",
    profile: "homme",
    options: {},
    description:
      "Gilet doublé à encolure en V et six boutons. Les devants se prolongent en pointe. Les poches passepoilées, les pinces et les parementures sont tracées séparément.",
  },
  {
    id: "jaeger",
    Design: Jaeger,
    name: "Jaeger",
    garment: "jacket",
    model: "cisMaleAdult38",
    profile: "homme",
    options: {},
    description:
      "Veste sport à revers crantés, deux boutons et fente milieu dos. Ses poches basses plaquées, sa poche poitrine, son plastron de toile et ses manches en deux parties figurent sur le patron. Pour coudre la version de l’atelier, suivre la liste de coupe de son dossier A4 : deux devants et deux dos en miroir, une seule poche poitrine à gauche.",
  },
];

const partLabels = {
  ...tailoringLabels,
  back: "Dos",
  collar: "Col et dessous de col",
  collarAndUndercollar: "Col et dessous de col",
  collarStand: "Pied de col",
  cuff: "Poignet",
  frontRight: "Devant droit",
  frontLeft: "Devant gauche",
  sleeve: "Manche",
  sleevePlacketOverlap: "Dessus de patte de manche",
  sleevePlacketUnderlap: "Sous-patte de manche",
  yoke: "Empiècement dos",
  front: "Devant",
  waistband: "Ceinture",
  frontPocketBag: "Fond de poche devant",
  frontPocketFacing: "Parementure de poche devant",
  backPocketBag: "Fond de poche dos",
  backPocketFacing: "Parementure de poche dos",
  backPocketInterfacing: "Renfort de poche dos",
  backPocketWelt: "Passepoil de poche dos",
  flyFacing: "Parementure de braguette",
  flyExtension: "Sous-pont de braguette",
  beltLoops: "Passants de ceinture",
};
const annotations = {
  flbFacingSide: "Côté parementure",
  flbLiningSide: "Côté doublure",
  collarstand: "Pied de col",
  undercollar: "Dessous de col",
  foldAlongThisLine: "Plier sur cette ligne",
  canvas: "toile tailleur",
  specialty: "feutre de dessous de col",
  cut: "Couper",
  cutOnFoldAndGrainline: "Au pli / droit-fil",
  fabric: "tissu principal",
  from: "dans",
  grainline: "Droit-fil",
  interfacing: "entoilage",
  lining: "doublure",
  mirrored: "en miroir",
  onFold: "au pli",
  supportFreeSewingBecomeAPatron: "Soutenez FreeSewing",
  theBlackOutsideOfThisBoxShouldMeasure: "Le bord extérieur noir doit mesurer",
  theWhiteInsideOfThisBoxShouldMeasure: "Le bord intérieur blanc doit mesurer",
  chestLine: "Ligne de poitrine",
  cutUndercollarSmaller: "Recouper le dessous de col légèrement plus petit",
  flatFelledSeamAllowance: "Marge de couture rabattue",
  matchHere: "Aligner ici",
  waistLine: "Ligne de taille",
  backPocketBagFacing: "Parementure de poche dos",
  centerBack: "Milieu dos",
  centerFront: "Milieu devant",
  leftSide: "Côté gauche",
  rightSide: "Côté droit",
  jseamStitchLine: "Surpiqûre de braguette",
  rightLegSeamline: "Couture de la jambe droite",
  rightLegSeamAllowance: "Marge de la jambe droite",
};
const xml = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const round = (v) => Math.round(v * 100) / 100;
const cm = (mm) => round(mm / 10);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const horizontal = (a, b) => Math.abs(a.x - b.x);
const vertical = (a, b) => Math.abs(a.y - b.y);
const visible = (path) =>
  !path.hidden && path.attributes.get("class") !== "hidden";
function inFrench(svg, ref) {
  const labels =
    ref.garment === "jacket" || ref.garment === "waistcoat"
      ? tailoringLabels
      : partLabels;
  return svg
    .replace('xml:lang="en"', 'xml:lang="fr"')
    .replace(/(<tspan\b[^>]*>)([^<>]*)(<\/tspan>)/g, (_, open, line, close) => {
      let text = line.replace(
        /(?:plugin-annotations|simon|charlie|jaeger|wahid):([a-zA-Z]+)/g,
        (original, key) => annotations[key] || original,
      );
      const clean = text.trim();
      if (labels[clean] || annotations[clean])
        text = text.replace(clean, labels[clean] || annotations[clean]);
      if (line.includes("plugin-annotations:cut,"))
        text = text.replace(/,/g, " ").trimEnd();
      return open + text + close;
    })
    .replace(
      /(<svg\b[^>]*>)/,
      "$1\n<title>" +
        ref.name +
        " · FreeSewing</title><metadata>" +
        xml(licenseText) +
        "</metadata>",
    );
}

function makePreview(ref, pieces) {
  const prepared = pieces
    .map(([namespace, part]) => {
      const id = namespace.split(".").at(-1);
      const seam = part.paths.seam;
      const outlines = [],
        marks = [];
      for (const [key, path] of Object.entries(part.paths)) {
        if (key === "seam" || !visible(path)) continue;
        const classes = (path.attributes.get("class") || "").split(" ");
        if (classes.includes("sa")) outlines.push(path);
        else if (
          !key.startsWith("__") &&
          ![
            "chest",
            "waist",
            "help",
            "saBase",
            "hemBase",
            "frenchBase",
            "cuffBase",
            "pocketBag",
          ].includes(key)
        )
          marks.push(path);
        else if (
          key === "__macro_grainline_grainline_line" ||
          key === "__macro_cutonfold_cutonfold_line"
        )
          marks.push(path);
      }
      const bounds = [seam, ...outlines, ...marks].map((p) => p.bbox());
      const x0 = Math.min(...bounds.map((b) => b.topLeft.x)),
        y0 = Math.min(...bounds.map((b) => b.topLeft.y));
      const x1 = Math.max(...bounds.map((b) => b.bottomRight.x)),
        y1 = Math.max(...bounds.map((b) => b.bottomRight.y));
      const hardware = Object.values(part.snippets).filter(
        (s) => s.def === "button" || s.def.startsWith("buttonhole"),
      );
      return {
        id,
        seam,
        outlines,
        marks,
        hardware,
        x0,
        y0,
        w: x1 - x0,
        h: y1 - y0,
      };
    })
    .sort((a, b) => b.h - a.h);
  const gap = 28;
  const rowLimit = Math.sqrt(
    prepared.reduce((sum, p) => sum + (p.w + gap) * (p.h + gap), 0) * 1.6,
  );
  let x = gap,
    y = gap,
    rowHeight = 0,
    width = 0;
  const groups = [];
  for (const piece of prepared) {
    const { id, seam, outlines, marks, hardware, x0, y0, w, h } = piece;
    if (x > gap && x + w + gap > rowLimit) {
      x = gap;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    const label =
      ref.garment === "jacket" || ref.garment === "waistcoat"
        ? tailoringLabels[id]
        : partLabels[id];
    if (!label) throw new Error("Pièce sans nom : " + id);
    const box = [x - 10, y - 10, w + 20, h + 20].map(round).join(" ");
    const path = (p) => xml(p.asPathstring());
    const color =
      ref.garment === "trousers"
        ? "#d5d6bd"
        : ref.id === "simone"
          ? "#dfcebd"
          : "#c7d5d6";
    const move = `translate(${round(x - x0)} ${round(y - y0)})`;
    groups.push(
      `<g data-piece="${id}" data-label="${xml(label)}" data-viewbox="${box}" transform="${move}"><title>${xml(label)}</title>`,
      `<path fill="${color}" stroke="#3c504b" stroke-width="2.4" d="${path(seam)}"/>`,
      ...outlines.map(
        (p) =>
          `<path fill="none" stroke="#6a7870" stroke-width="1.4" d="${path(p)}"/>`,
      ),
      ...marks.map(
        (p) =>
          `<path fill="none" stroke="#52655c" stroke-width="1.45" stroke-dasharray="6 3" d="${path(p)}"/>`,
      ),
      ...hardware.map((s) => {
        const x = round(s.anchor.x),
          y = round(s.anchor.y);
        if (s.def === "button")
          return `<circle cx="${x}" cy="${y}" r="3.5" fill="none" stroke="#384a40" stroke-width="1.3"/>`;
        const rotation = round(Number(s.attributes.get("data-rotate")) || 0);
        return `<path transform="translate(${x} ${y}) rotate(${rotation})" d="M 0,-4 v8" fill="none" stroke="#384a40" stroke-width="1.4"/>`;
      }),
      "</g>",
    );
    width = Math.max(width, x + w + gap);
    rowHeight = Math.max(rowHeight, h);
    x += w + gap;
  }
  const box = `0 0 ${round(width)} ${round(y + rowHeight + gap)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><title>${ref.name} · FreeSewing</title>
${groups.join("\n")}
</svg>\n`;
}

function bodyMeasures(m) {
  const mapping = {
    chest: "chest",
    waist: "waist",
    hip: "seat",
    hipDepth: "waistToSeat",
    neck: "neck",
    shoulder: "shoulderToShoulder",
    armLength: "shoulderToWrist",
    inseam: "inseam",
    rise: "crotchDepth",
    thigh: "upperLeg",
    wrist: "wrist",
    biceps: "biceps",
  };
  return Object.fromEntries(
    Object.entries(mapping).map(([key, source]) => [key, cm(m[source])]),
  );
}

function shirtData(parts, ref, m) {
  const part = (key) => parts["simon." + key];
  const f = part("frontRight").points,
    b = part("back").points,
    sleeve = part("sleeve").points;
  const cuff = part("cuff")?.points,
    collar = part("collar").points,
    stand = part("collarStand").points;
  const isShort = ref.options.sleeveStyle === "short";
  const pleat = b.boxPleatLeft
    ? horizontal(b.boxPleatLeft, b.boxPleatRight)
    : 0;
  const waistDart = part("back").paths.dart
    ? horizontal(b.dartCenterIn, b.dartCenterOut)
    : 0;
  const coords = (point) => [cm(Math.abs(point.x)), cm(point.y - f.hps.y)];
  const darts = [];
  if (f.bustDartTip)
    darts.push({
      place: "front",
      points: [f.dartTop, f.bustDartTip, f.dartBottom].map(coords),
    });
  if (waistDart)
    darts.push({
      place: "back",
      points: [coords(b.dartTop), coords(b.dartBottom)],
    });
  const sleeveLength = isShort
    ? vertical(sleeve.top, sleeve.shortSleeveHem)
    : vertical(sleeve.top, sleeve.cuffMid) +
      vertical(cuff.topLeft, cuff.bottomLeft);
  const style = {
    collar: "point",
    shoulderExtension: cm(Math.abs(f.shoulder.x) - m.shoulderToShoulder / 2),
    shoulderDrop: cm(vertical(f.hps, f.shoulder)),
    sleeveStyle: isShort ? "short" : "long",
    sleeveLength: cm(sleeveLength),
    sleeveBicep: cm(horizontal(sleeve.bicepsLeft, sleeve.bicepsRight)),
    wristOpening: cm(horizontal(sleeve.wristLeft, sleeve.wristRight)),
    cuffHeight: isShort ? 0 : cm(vertical(cuff.topLeft, cuff.bottomLeft)),
    ...(!isShort && {
      cuffCircumference: cm(distance(cuff.button1, cuff.buttonhole1)),
      cuffFinish: "pleats",
    }),
    yokeDepth: cm(vertical(b.cbYoke, b.cbHps)),
    backPleatIntake: cm(2 * pleat),
    backPleatOffset: b.boxPleatLeft ? cm(b.boxPleatLeft.x) : 0,
    neckCircumference: cm(
      2 * part("collarStand").paths.seam.split(stand.rightBottomCf)[0].length(),
    ),
    backHemDrop: cm(b.cbHem.y - f.cfHem.y),
    sideHemLift: f.bballEnd ? cm(vertical(f.bballStart, f.bballEnd)) : 0,
    standHeight: cm(vertical(stand.topMid, stand.bottomMid)),
    collarHeight: cm(vertical(collar.topMid, collar.bottomMid)),
    frontNeckDepth: cm(vertical(f.cfNeck, f.hps)),
    backNeckDepth: cm(vertical(b.cbNeck, b.hps)),
    darts,
  };
  const btns = Object.values(part("frontRight").snippets)
    .filter((s) => s.def === "button")
    .map((s) => s.anchor)
    .sort((a, b) => a.y - b.y)
    .map((p) => ({ offset: cm(p.x), depth: cm(p.y - f.hps.y) }));
  const buttons = {
    position: "front",
    orientation: "vertical",
    mode: "opening",
    points: btns,
    count: btns.length,
    start: round(btns[0].depth - style.frontNeckDepth),
    originDepth: style.frontNeckDepth,
    offset: 0,
    spacing: round(btns.at(-1).depth - btns.at(-2).depth),
    holeDirection: "vertical",
  };
  const length = cm(vertical(f.cfHem, f.hps));
  return {
    settings: {
      length,
      buttons: true,
      fly: false,
      pocket: false,
      waistband: false,
      buttonConfig: buttons,
    },
    draft: {
      style,
      waistY: cm(vertical(f.hps, f.cfWaist)),
      finishedChest: cm(2 * (Math.abs(f.armhole.x) + b.armhole.x - pleat)),
      finishedHip: cm(2 * (Math.abs(f.hips.x) + b.hips.x)),
      finishedWaist: cm(2 * (Math.abs(f.waist.x) + b.waist.x - waistDart)),
      hemCircumference: cm(2 * (Math.abs(f.hem.x) + b.hem.x)),
      armholeDepth: cm(vertical(f.hps, f.armhole)),
      hipY: cm(vertical(f.hps, f.hips)),
      fasteners: { buttons },
    },
  };
}

function trousersData(parts) {
  const front = parts["charlie.front"],
    back = parts["charlie.back"];
  const f = front.points,
    b = back.points,
    w = parts["charlie.waistband"].points;
  const band = horizontal(w.topRight, w.topLeft) / 2,
    loops = parts["charlie.beltLoops"];
  const widthAtFork = (part) => {
    const xs = part.paths.seam
      .intersectsY(part.points.fork.y + 1)
      .map((p) => p.x);
    if (xs.length < 2) throw new Error("Section de cuisse incomplète");
    return Math.max(...xs) - Math.min(...xs);
  };
  const pocketPoint = (p, origin, side) => [
    cm(horizontal(p, origin)),
    cm(p.y - side.y),
  ];
  const pocketKey = (p) => pocketPoint(p, f.styleWaistIn, f.styleWaistOut);
  const rearKey = (p) => pocketPoint(p, b.styleWaistIn, b.styleWaistOut);
  const top = f.styleWaistOut.y;
  const zip = {
    position: "front",
    visible: false,
    length: cm(vertical(f.styleWaistIn, f.flyBottom)),
  };
  const hole = {
    position: "front",
    mode: "opening",
    orientation: "horizontal",
    holeDirection: "horizontal",
    count: 1,
    originDepth: cm(-band),
    start: cm(w.button.x - band),
    offset: cm(w.cfRight.y - w.button.y),
    points: [
      {
        offset: cm(w.cfRight.y - w.button.y),
        depth: cm(w.button.x - w.topRight.x),
      },
    ],
  };
  return {
    settings: {
      length: cm(f.floorOut.y - top + band),
      waistband: true,
      loops: true,
      fly: true,
      pocket: true,
      buttons: true,
      buttonConfig: hole,
      zipConfig: zip,
    },
    draft: {
      finishedWaist: cm(distance(w.button, w.buttonhole)),
      finishedHip: cm(
        2 * (horizontal(f.cfSeat, f.seatOut) + horizontal(b.cbSeat, b.seatOut)),
      ),
      finishedThigh: cm(widthAtFork(front) + widthAtFork(back)),
      hemCircumference: cm(
        horizontal(f.floorIn, f.floorOut) + horizontal(b.floorIn, b.floorOut),
      ),
      crotchY: cm(f.fork.y - top),
      hipY: cm(f.seatY.y - top),
      kneeY: cm(f.knee.y - top),
      backRiseLift: cm(
        b.styleWaistOut.y -
          b.styleWaistIn.y -
          (f.styleWaistOut.y - f.styleWaistIn.y),
      ),
      style: {
        waistbandHeight: cm(band),
        beltLoopCount:
          1 +
          Object.keys(loops.paths).filter((key) => /^cut\d+$/.test(key)).length,
        beltLoopWidth: cm(
          horizontal(loops.points.topFold1, loops.points.topFold2),
        ),
        kneeCircumference: cm(
          horizontal(f.kneeOut, f.kneeIn) + horizontal(b.kneeOut, b.kneeIn),
        ),
        frontPocketOpening: [
          f.slantTop,
          f.slantCurveStart,
          f.slantBottomNotch,
        ].map(pocketKey),
        rearWelt: [b.pocketLeft, b.pocketRight].map(rearKey),
      },
      fasteners: { zip, buttons: hole },
    },
  };
}

const selected = process.argv.slice(3);
const previous = selected.length
  ? JSON.parse(await readFile(join(output, "index.json"), "utf8"))
  : [];
const manifest = previous.filter((entry) => !selected.includes(entry.id));
await mkdir(output, { recursive: true });
for (const ref of refs) {
  if (selected.length && !selected.includes(ref.id)) continue;
  const { id, Design, name, garment, profile, description } = ref,
    measures = models[ref.model];
  const pattern = new Design({
    measurements: measures,
    options: ref.options,
    sa: 10,
  })
    .use(theme)
    .draft();
  const native = inFrench(pattern.render(), ref).replace(/[ \t]+$/gm, "");
  const parts = pattern.parts[0],
    pieces = Object.entries(parts).filter(
      ([, part]) => !part.hidden && part.paths.seam,
    );
  const tailored = garment === "jacket" || garment === "waistcoat";
  const converted = bodyMeasures(measures);
  let settings, draft;
  if (tailored) {
    for (const key of [
      "hpsToBust",
      "hpsToWaistBack",
      "waistToArmpit",
      "shoulderToElbow",
    ])
      converted[key] = cm(measures[key]);
    Object.assign(converted, {
      highHip: cm(measures.hips),
      waistToHighHip: cm(measures.waistToHips),
      shoulderSlope: measures.shoulderSlope,
    });
    draft = tailoringShape(pattern, id, measures);
    settings = {
      length: draft.length,
      color: garment === "jacket" ? "#51596a" : "#576367",
      buttons: true,
      pocket: true,
      tailoringButtons: draft.style.buttonDepths.length,
      chestEasePercent: pattern.settings[0].options.chestEase * 100,
      backVents: draft.style.backVents,
    };
  } else {
    ({ settings, draft } =
      garment === "shirt"
        ? shirtData(parts, ref, measures)
        : trousersData(parts));
  }
  const base = "/vendor-patterns/" + id;
  const waist = cm(measures.waist),
    seat = cm(measures.seat);
  const sizeLabel =
    garment === "trousers"
      ? `Taille ${waist} · bassin ${seat} · entrejambe ${cm(measures.inseam)} cm`
      : `Poitrine ${cm(measures.chest).toLocaleString("fr-FR")} · taille ${waist} · bassin ${seat} cm`;
  const scene = {
    profile,
    garment,
    patternId: id,
    measures: converted,
    settings,
    draft: { patternId: id, garment, ...draft },
    provenance: {
      designPackage: "@freesewing/" + id + "@" + version,
      bodyModel: ref.model,
      options: ref.options,
      units: "cm",
      measurements:
        "Repères de couture du tracé à plat, hors marges. La stature du mannequin et le tombé ne sont pas fournis par FreeSewing.",
    },
  };
  const meta = {
    id,
    name,
    garment,
    designer,
    description,
    sourceUrl: "https://freesewing.eu/designs/" + id + "/",
    license: "MIT",
    licenseUrl:
      "https://codeberg.org/freesewing/freesewing/src/branch/develop/LICENSE",
    previewUrl: base + "-pieces.svg",
    fileUrl: base + ".svg",
    sceneUrl: base + ".json",
    sizeLabel,
    pieceCount: pieces.length,
  };
  await writeFile(join(output, id + ".svg"), native);
  await writeFile(join(output, id + "-pieces.svg"), makePreview(ref, pieces));
  await writeFile(
    join(output, id + ".json"),
    JSON.stringify(scene, null, 2) + "\n",
  );
  manifest.push(meta);
}
await writeFile(
  join(output, "index.json"),
  JSON.stringify(
    refs.flatMap((ref) => manifest.filter((entry) => entry.id === ref.id)),
    null,
    2,
  ) + "\n",
);
