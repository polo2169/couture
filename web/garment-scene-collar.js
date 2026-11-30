import { MathUtils } from "three";
import { TAU, clamp, mesh, piecePalette, sample, surfaceMesh, tube } from "./garment-scene-geometry.js";

const { lerp } = MathUtils;

// Measure the fall from the fold to the outer edge on the dressed shoulder.
// A fixed vertical depth would put the outer edge many cm too far out on a
// nearly horizontal shoulder, even though its pattern width stays constant.
export function fallDepth(atDepth, angle, join, fold, length) {
  let lo = join, hi = join + 2 * length;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (atDepth(angle, mid).distanceTo(fold) < length) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// Fit each cross-section over the base instead of cutting a chord through the
// shoulder. The taut underside and rounded first turn give the roll its edge.
export function collarFall(atDepth, neckline, a, endAngle, depth, fold, t, loft) {
  const angle = lerp(a, endAngle, t);
  const join = neckline(angle);
  const p = atDepth(angle, join + t * (depth - neckline(endAngle)));
  const heel = atDepth(a, neckline(a));
  const roll = Math.sin(Math.PI * t) * (1 - t);
  const endClearance = t * .12;
  p.addScaledVector(fold.clone().sub(heel), (1 - t) ** 1.8);
  const rim = endClearance + loft * roll;
  p.x += Math.sin(angle) * rim;
  p.z += Math.cos(angle) * rim;
  p.y += .10 * t + loft * .32 * roll;
  return p;
}

export function shirtCollar(parent, pal, bind, draft, atDepth, neckline, standHeight, band, loose) {
  const standPal = piecePalette(pal, "stand", "collar");
  const bandPiece = draft?.pieces?.find(p => p.id === "stand");
  const leafPiece = draft?.pieces?.find(p => p.id === "collar");
  const leafSeam = leafPiece?.editSeam ?? leafPiece?.seam;
  const standSeam = bandPiece?.editSeam ?? bandPiece?.seam;
  const h = standSeam ? Math.max(...standSeam.map(p => p[1])) : standHeight;
  const leafHeight = leafSeam?.at(-1)?.[1] ?? draft?.style?.collarHeight ?? h * 1.65;
  const tipDrop = leafSeam ? Math.max(0, -Math.min(...leafSeam.map(p => p[1]))) : 1;
  const halfNeck = standSeam ? Math.max(...standSeam.map(p => p[0])) : atDepth(0, neckline(0)).z * Math.PI;
  const radius = Math.max(3, halfNeck / Math.PI);
  const leafJoin = leafSeam?.at(-2)?.[0] ?? halfNeck - .8;
  const tipWidth = leafSeam ? Math.max(...leafSeam.map(p => p[0])) : leafJoin + 1.5;
  // The rounded ends on a band collar curl up away from the centre-front slit.
  const opening = band ? .28 : .12;
  function bandAngle(u, v) {
    const corner = clamp((v - .34) / .66, 0, 1);
    const gap = (opening + (band ? 1.1 * (1 - Math.sqrt(1 - corner ** 2)) : 0)) / radius;
    return lerp(gap, TAU - gap, u);
  }
  function stand(a, v) {
    const p = atDepth(a, neckline(a));
    const front = Math.max(0, Math.cos(a));
    const lean = .13 - .20 * v + .07 * Math.sin(Math.PI * v);
    p.x += Math.sin(a) * lean;
    p.z += Math.cos(a) * lean;
    p.y += h * v * (1 - .065 * front ** 2);
    return p;
  }
  const bandAt = (u, v) => stand(bandAngle(u,v), v);
  bind(mesh(parent, surfaceMesh(bandAt, 96, 8), standPal.belt), "stand",
    (u, v, paper) => paper.column(Math.abs(2 * u - 1), 1 - v));
  const stitch = (path, material, radius, steps) =>
    tube(parent, sample(steps, path), radius, material, steps + 1);
  stitch(u => bandAt(u, .94), standPal.thread, .037, 96);
  for (const u of [0, 1]) stitch(v => bandAt(u,v), standPal.seam, .045, 12);
  if (band) return;

  const leafPal = piecePalette(pal, "collar", "collar");
  const roots = new Map();
  function root(u) {
    if (roots.has(u)) return roots.get(u);
    const gap = (.8 + opening) / radius;
    const a = lerp(gap, TAU - gap, u);
    const signed = a < Math.PI ? a : a - TAU;
    const toFront = Math.max(0, 1 - (Math.abs(signed) - gap) / 1.42);
    const endAngle = a + Math.sign(signed) * (loose ? .13 : .20) * toFront ** 2;
    const fold = stand(a, .97);
    fold.x += .12 * Math.sin(a);
    fold.z += .12 * Math.cos(a);
    const pointLength = Math.hypot(leafHeight + tipDrop, tipWidth - leafJoin);
    const fall = lerp(leafHeight, pointLength, toFront ** 3);
    const depth = fallDepth(atDepth, endAngle, neckline(endAngle), fold, fall);
    const tip = collarFall(atDepth, neckline, a, endAngle, depth, fold, 1, .54);
    const data = {a, endAngle, fold, depth, tip, toFront};
    roots.set(u,data);
    return data;
  }
  const leafAt = (u, t) => {
    const {a, endAngle, fold, depth, tip, toFront} = root(u);
    const p = collarFall(atDepth, neckline, a, endAngle, depth, fold, t, .54);
    // The pressed short edge runs straight to the point. Let that fold fade
    // into the softer turn round the neck, keeping the face above the shirt.
    const straight = toFront ** 3;
    p.x = lerp(p.x, lerp(fold.x, tip.x, t), straight);
    p.y = lerp(p.y, lerp(fold.y, tip.y, t), straight);
    p.z += .22 * straight * Math.sin(Math.PI * t);
    return p;
  };
  bind(mesh(parent, surfaceMesh((u,v) => leafAt(u, 1 - v), 96, 15), leafPal.pocket), "collar",
    (u, v, paper) => {
      const towardsTip = Math.abs(2 * u - 1);
      const y = lerp(-tipDrop * towardsTip, leafHeight, v);
      return paper.onRow(lerp(tipWidth, leafJoin, v) * towardsTip, y);
    });
  stitch(u => leafAt(u, 1), leafPal.seam, .055, 96);
  for (const u of [0, 1]) stitch(t => leafAt(u, t), leafPal.seam, .052, 18);
}
