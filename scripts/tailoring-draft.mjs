// Convert the metric paths from the upstream FreeSewing designs to Lisière panels.
import { Wahid } from "@freesewing/wahid";
import { Jaeger } from "@freesewing/jaeger";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const tailoringLabels = {
  front: "Devant",
  back: "Dos",
  side: "Petit côté",
  frontFacing: "Parementure devant",
  frontLining: "Doublure devant",
  pocketWelt: "Passepoil de poche",
  pocketBag: "Fond de poche",
  pocketFacing: "Parementure de poche",
  pocketInterfacing: "Renfort de poche",
  chestPiece: "Plastron de toile",
  collarStand: "Pied de col",
  collar: "Dessus de col",
  underCollar: "Dessous de col",
  pocket: "Poche plaquée",
  pocketLining: "Doublure de poche",
  chestPocketWelt: "Barrette de poche poitrine",
  chestPocketBag: "Fond de poche poitrine",
  topsleeve: "Dessus de manche",
  undersleeve: "Dessous de manche",
  innerPocketBag: "Fond de poche intérieure",
  innerPocketWelt: "Passepoil de poche intérieure",
};
const markingLabels = {
  dart: "Pince",
  flb: "Limite de parementure",
  fold: "Pli",
  roll: "Roulé de col",
  breakLine: "Cassure du revers",
  pocket: "Ouverture de poche",
  frontPocket: "Pose de poche plaquée",
  chestPocket: "Ouverture de poche poitrine",
  innerPocket: "Ouverture de poche intérieure",
  cutline: "Ligne d’ouverture",
  ventHint: "Fente de manche",
  hem: "Pli d’ourlet",
  chestPiece: "Pose du plastron",
};
const materialNames = {
  fabric: "tissu principal",
  lining: "doublure",
  interfacing: "entoilage",
  canvas: "toile tailleur",
  specialty: "feutre de dessous de col",
};
const cm = (mm) => Math.round(mm * 100) / 1000;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// Adaptive subdivision bounds the deviation of the stitch/cut lines to 0.25 mm.
function appendCubic(out, a, b, c, d, depth = 0) {
  const len = dist(a, d);
  const deviation = (p) =>
    len < 0.0001
      ? dist(a, p)
      : Math.abs((d.x - a.x) * (p.y - a.y) - (d.y - a.y) * (p.x - a.x)) / len;
  if (
    depth >= 14 ||
    (Math.max(deviation(b), deviation(c)) < 0.25 &&
      dist(a, b) + dist(b, c) + dist(c, d) - len < 0.5)
  ) {
    out.push(d);
    return;
  }
  const ab = mid(a, b),
    bc = mid(b, c),
    cd = mid(c, d),
    e = mid(ab, bc),
    f = mid(bc, cd),
    g = mid(e, f);
  appendCubic(out, a, ab, e, g, depth + 1);
  appendCubic(out, g, f, cd, d, depth + 1);
}
function polylines(operations) {
  const lines = [];
  let line;
  for (const op of operations) {
    if (op.type === "move") {
      line = [op.to];
      lines.push(line);
    } else if (op.type === "curve")
      appendCubic(line, line.at(-1), op.cp1, op.cp2, op.to);
    else if (op.type === "line") line.push(op.to);
    else if (op.type === "close") line.push(line[0]);
    else if (op.type !== "noop") throw Error("Commande de tracé inconnue");
  }
  return lines.map((path) =>
    path.filter((p, i) => i === 0 || dist(p, path[i - 1]) > 0.001),
  );
}
function outline(ops) {
  const [line] = polylines(ops);
  if (dist(line[0], line.at(-1)) < 0.001) line.pop();
  return line;
}
function panel(ns, part, cut) {
  const id = ns.split(".")[1],
    paths = part.paths;
  let operations = paths.sa?.ops ?? paths.seam.ops;
  if (id === "underCollar" && paths.sa1 && paths.sa2) {
    // FreeSewing gives the two notched end allowances separately; keep the other edges raw.
    const seam = paths.seam.ops;
    operations = [
      ...seam.slice(0, 3),
      ...paths.sa1.ops.slice(1),
      ...seam.slice(5, 7),
      ...paths.sa2.ops.slice(1),
    ];
  }
  if (ns === "jaeger.chestPiece") operations = paths.seam.ops;
  const edge = outline(operations),
    seam = outline(paths.seam.ops);
  const angle = ((90 - (cut.grain ?? 90)) * Math.PI) / 180;
  const rotate = (p) => [
    cm(p.x * Math.cos(angle) + p.y * Math.sin(angle)),
    cm(-p.x * Math.sin(angle) + p.y * Math.cos(angle)),
  ];
  const marks = [];
  for (let [key, label] of Object.entries(markingLabels)) {
    if (ns === "jaeger.front" && key === "innerPocket") continue;
    if (ns === "jaeger.front" && key === "chestPocket")
      label = "Poche poitrine · gauche porté";
    if (ns === "jaeger.frontFacing" && key === "innerPocket")
      label = "Poche intérieure · gauche porté";
    const path = paths[key];
    if (!path || (path.hidden && key !== "dart")) continue;
    for (const line of polylines(path.ops)) {
      if (line.length > 1)
        marks.push({
          type: key === "dart" ? "dart" : "construction",
          label,
          points: line.map(rotate),
        });
    }
  }
  if ((ns === "jaeger.back" || ns === "jaeger.side") && part.points.ventStart) {
    marks.push({
      type: "notch",
      label: "Arrêt de fente",
      points: [rotate(part.points.ventStart)],
    });
  }
  for (const [key, s] of Object.entries(part.snippets)) {
    if (ns === "jaeger.front" && key.startsWith("innerPocket")) continue;
    // The sleeve-block crown belongs to the topsleeve, outside Jaeger's undersleeve.
    if (ns === "jaeger.undersleeve" && key === "top-notch") continue;
    // The opposite front uses the same anchor for the buttonhole.
    if (
      s.def === "buttonhole" &&
      Object.values(part.snippets).some(
        (other) =>
          other.def === "button" && dist(other.anchor, s.anchor) < 0.001,
      )
    )
      continue;
    const label = {
      button: "Bouton / boutonnière en vis-à-vis",
      buttonhole: "Boutonnière",
      notch: "Cran",
      bnotch: "Cran dos",
    }[s.def];
    if (label)
      marks.push({
        type: s.def === "bnotch" ? "notch" : s.def,
        label,
        points: [rotate(s.anchor)],
      });
  }
  const points = edge.map(rotate);
  let grain = paths.__macro_grainline_grainline_line?.ops
    .filter((o) => o.to)
    .map((o) => rotate(o.to));
  if (!grain || grain.length < 2) {
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cross = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if ((a[0] <= x && b[0] > x) || (b[0] <= x && a[0] > x))
        cross.push(a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]));
    }
    cross.sort((a, b) => a - b);
    let top = Math.min(...ys),
      bot = Math.max(...ys),
      best = 0;
    for (let i = 1; i < cross.length; i += 2)
      if (cross[i] - cross[i - 1] > best) {
        top = cross[i - 1];
        bot = cross[i];
        best = bot - top;
      }
    grain = [
      [x, top * 0.65 + bot * 0.35],
      [x, top * 0.35 + bot * 0.65],
    ];
  }
  let quantities = cut.materials;
  // Jaeger inherits a back-on-fold cutlist from Brian, but its own shaped
  // centre-back seam and vent require two mirrored backs (also in the lining).
  if (ns === "jaeger.back")
    quantities = { fabric: [{ cut: 2 }], lining: [{ cut: 2 }] };
  if (ns === "jaeger.front")
    quantities = { ...quantities, canvas: [{ cut: 2 }] };
  // These bags already contain both halves and fold on their marked lines.
  if (ns === "jaeger.chestPocketBag" || ns === "jaeger.innerPocketBag")
    quantities = { lining: [{ cut: 1 }] };
  if (ns === "jaeger.chestPocketWelt") quantities = { fabric: [{ cut: 1 }] };
  const materialCuts = [];
  for (const [material, records] of Object.entries(quantities))
    for (const record of records) {
      if (record.onFold)
        throw Error("Une pièce au pli nécessite un axe de pli explicite");
      materialCuts.push({
        material,
        quantity: record.cut,
        ...(material === "canvas" ? { bias: 45, net: true } : {}),
        pair: record.cut === 2 && !record.identical,
      });
    }
  const primary = materialCuts[0];
  const cuttingGroups = new Map();
  for (const { material, quantity, pair } of materialCuts) {
    const how = pair
      ? quantity + " en miroir"
      : quantity + " sur une seule épaisseur";
    if (!cuttingGroups.has(how)) cuttingGroups.set(how, []);
    cuttingGroups
      .get(how)
      .push(
        material === "canvas"
          ? "toile à 45°, sans marge"
          : materialNames[material],
      );
  }
  const cutInstruction = Array.from(
    cuttingGroups,
    ([how, materials]) =>
      how +
      (materials.length > 1 ? " par matière" : "") +
      " · " +
      materials.join(" et "),
  ).join(" / ");
  return {
    id,
    name: tailoringLabels[id],
    points,
    seam: seam.map(rotate),
    marks,
    grain: [grain[0], grain.at(-1)],
    quantity: primary.quantity,
    pair: primary.pair,
    fold: false,
    materialCuts,
    cutInstruction,
  };
}

export function tailoringShape(pattern, design, measurements) {
  const jacket = design === "jaeger",
    parts = pattern.parts[0],
    part = (k) => parts[design + "." + k],
    f = part("front").points,
    b = part("back").points;
  const o = pattern.settings[0].options;
  const point = (p) => [cm(p.x - f.cfWaist.x), cm(p.y - f.hps.y)],
    depth = (p) => cm(p.y - f.hps.y);
  const buttonDepths = Object.entries(part("front").snippets)
    .filter(([, s]) => s.def === "button")
    .map(([, s]) => depth(s.anchor))
    .sort((a, b) => a - b);
  const end = jacket ? f.cfHem : f.hemTip;
  const style = {
    frontNeckDepth: depth(jacket ? f.lapelBreakPoint : f.closureTop),
    shoulderDrop: depth(f.shoulder),
    shoulderTip: point(f.shoulder),
    sideLength: depth(f.hem),
    backLength: cm(b.cbHem.y - b.hps.y),
    ...(!jacket ? { hemTipWidth: point(f.hemTip)[0] } : {}),
    shoulderWidth: cm(f.shoulder.x * 2),
    frontTipDrop: cm(end.y - f.hem.y),
    frontOverlap: cm(
      Math.abs((jacket ? f.lapelBreakPoint : f.closureTop).x - f.cfWaist.x),
    ),
    buttonDepths,
    backVents: jacket ? Number(o.backVent) : 0,
    ventLength: jacket && b.ventStart ? cm(b.cbHem.y - b.ventStart.y) : 0,
    waistPocket: (jacket
      ? [f.frontPocketTopLeft, f.frontPocketTopRight]
      : [f.pocketTopLeft, f.pocketTopRight]
    ).map(point),
    pocketType: jacket ? "patch" : "welt",
  };
  if (jacket) {
    const a = f.lapelBreakPoint,
      t = f.lapelTip,
      c = f.shoulderRoll;
    style.lapelWidth = cm(
      Math.abs((c.x - a.x) * (a.y - t.y) - (a.x - t.x) * (c.y - a.y)) /
        dist(a, c),
    );
    Object.assign(style, {
      lapelTip: point(f.lapelTip),
      gorgeNotch: point(f.notch),
      collarTip: point(f.notchTip),
      shoulderRoll: point(f.shoulderRoll),
      lapelBreakPoint: point(f.lapelBreakPoint),
      lapelBreakDepth: depth(a),
      notchDepth: depth(f.notch),
    });
    style.chestPocket = [f.chestPocketTopLeft, f.chestPocketTopRight].map(
      point,
    );
    style.innerPocketOpening = [f.innerPocketLeft, f.innerPocketRight].map(point);
    style.innerPocketHeight = cm(dist(f.innerPocketTop, f.innerPocketBottom));
    style.waistPocketDepth = cm(
      Math.abs(f.frontPocketBottomLeft.y - f.frontPocketTopLeft.y),
    );
    style.sleeveButtons = 4;
    style.sleeveLength = cm(measurements.shoulderToWrist);
    style.sleeveVentLength = cm(
      dist(
        part("topsleeve").points.tsWristRight,
        part("topsleeve").points.ventHelper,
      ),
    );
  }
  return {
    finishedChest: cm(measurements.chest * (1 + o.chestEase)),
    finishedWaist: cm(measurements.waist * (1 + o.waistEase)),
    finishedHip: cm(measurements.hips * (1 + o.hipsEase)),
    length: depth(end),
    armholeDepth: depth(f.armhole),
    waistY: depth(f.waist),
    hipY: depth(f.hips),
    style,
  };
}

export function nativePattern({ design, measurements, options, allowance }) {
  const Generator = design === "jaeger" ? Jaeger : Wahid;
  const pattern = new Generator({
    measurements,
    options,
    sa: allowance,
  }).draft();
  if (pattern.setStores[0].logs.error.length)
    throw Error("Mensurations incompatibles avec cette coupe");
  const parts = Object.entries(pattern.parts[0]).filter(
    ([, p]) => !p.hidden && p.paths.seam,
  );
  if (design === "jaeger") {
    // The two parts share native coordinates; the facing includes the pocket extension.
    pattern.parts[0]["jaeger.frontFacing"].paths.innerPocket =
      pattern.parts[0]["jaeger.front"].paths.innerPocket;
  }
  const pieces = parts.map(([ns, p]) =>
    panel(ns, p, pattern.setStores[0].cutlist[ns]),
  );
  return { ...tailoringShape(pattern, design, measurements), pieces };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const result = JSON.stringify(nativePattern(input), (name, value) => {
    if (typeof value === "number" && !Number.isFinite(value))
      throw Error("Les mesures ne permettent pas un tracé fini");
    return value;
  });
  process.stdout.write(result);
}
