import { MathUtils } from "three";
import { defaultLength, MEASURES, PROFILES } from "./catalog.js";
import { clamp, cm, ellipse, point, smooth, TAU } from "./garment-scene-geometry.js";
import { adultTorsoRelief } from "./mannequin-sections.js";
import { armLandmarks } from "./mannequin-pose.js";

const { lerp } = MathUtils;

// Vertical projections of the reference tapes on the anatomical base at the
// catalogue stature: HPS to waist down the back, HPS to bust down the front,
// and waist to axilla along the side. The three paths have different slopes.
const tapeToVertical = {
  femme: {back: .877, front: .731, side: 1.00},
  homme: {back: .838, front: .858, side: .833},
  enfant: {back: .885, front: .864, side: .899},
};

export function dimensions(project = {}) {
  const profile = Object.hasOwn(PROFILES, project.profile) ? project.profile : "femme";
  const reference = PROFILES[profile], input = project.measures ?? {}, s = project.settings ?? {};
  const measured = (key, fallback = reference[key]) => {
    const [, min, max] = MEASURES[key];
    const raw = input[key];
    const value = raw == null || String(raw).trim() === "" ? fallback : Number(raw);
    return clamp(Number.isFinite(value) ? value : fallback, min, max);
  };
  const height = measured("height"), scale = height / reference.height;
  const vertical = key => measured(key, reference[key] * scale);
  const waist = measured("waist"), hip = measured("hip"), chest = measured("chest");
  const hipDepth = vertical("hipDepth"), inseam = vertical("inseam"), rise = vertical("rise");
  const thigh = measured("thigh"), armLength = vertical("armLength");
  const hpsToWaistBack = vertical("hpsToWaistBack"), child = profile === "enfant";
  const garment = ["shirt", "trousers", "waistcoat", "jacket", "dress", "custom"].includes(project.garment)
    ? project.garment : "skirt";
  const upperBody = ["shirt", "waistcoat", "jacket", "dress", "custom"].includes(garment);
  const beltHeight = upperBody || s.waistband === false ? 0 : 3;
  const length = clamp(cm(s.length, defaultLength(garment, profile, {rise, inseam}, project.patternId)), 15, 180);
  const highHipFraction = (reference.highHip - reference.waist) / (reference.hip - reference.waist);
  const d = {
    profile, garment, upperBody, patternId: project.patternId ?? (garment === "dress" ? "a-line-dress" : undefined),
    height, waist, hip, hipDepth, chest, inseam, rise, thigh, armLength, hpsToWaistBack,
    neckBase: hpsToWaistBack * tapeToVertical[profile].back,
    neck: measured("neck"), shoulder: measured("shoulder"), shoulderSlope: measured("shoulderSlope"),
    biceps: measured("biceps"), wrist: measured("wrist"),
    shoulderToElbow: measured("shoulderToElbow", armLength * reference.shoulderToElbow / reference.armLength),
    waistToArmpit: vertical("waistToArmpit"), underarmY: vertical("waistToArmpit") * tapeToVertical[profile].side,
    hpsToBust: vertical("hpsToBust"),
    waistToHighHip: measured("waistToHighHip", hipDepth * reference.waistToHighHip / reference.hipDepth),
    highHip: measured("highHip", lerp(waist, hip, highHipFraction)),
    upperBust: measured("upperBust", chest * (child ? .98 : profile === "homme" ? 1 : .945)),
    underBust: measured("underBust", chest * (child ? .95 : profile === "homme" ? .92 : .86)),
    crotchToKnee: measured("crotchToKnee", inseam * .53),
    knee: measured("knee", thigh * (child ? .72 : .67)),
    ankle: measured("ankle", thigh * (child ? .455 : .395)),
    top: hpsToWaistBack / .9, length: Math.max(9, length - beltHeight), beltHeight, s,
  };
  // Older projects can combine independently valid tape entries whose sum
  // exceeds the stature. Keep the sole and crown ordered for those projects.
  const crown = mannequinLegLevels(d).floor + height;
  d.neckBase = Math.min(d.neckBase, crown - height * .13);
  return d;
}

// The entered inseam ends at the malleolus. Seated rise includes the distance
// between the standing fork and the seat under the gluteal fold.
export function mannequinLegLevels(d) {
  const ankleHeight = d.height * .031;
  const rise = Math.max(d.hipDepth + .025 * d.height, d.rise - .018 * d.height);
  const available = Math.min(1, d.height * .71 / (rise + d.inseam + ankleHeight));
  const crotch = -rise * available;
  const ankle = crotch - d.inseam * available, floor = ankle - ankleHeight * available;
  return {floor, ankle, knee: crotch - clamp(d.crotchToKnee, .5, d.inseam - .5) * available, crotch};
}

// The high-bust tape crosses the upper chest above the breast apex, near the
// front axillary fold. The bottom of the armhole is a separate landmark.
export function upperBustHeight(underarm, shoulder) {
  return lerp(underarm, shoulder, .25);
}

export function modelBody(d) {
  const neckBase = d.neckBase, neck = d.neck / TAU;
  const shoulderLevel = armLandmarks(d).shoulder.y;
  const underarm = clamp(d.underarmY, 2, shoulderLevel - 1);
  const bustY = clamp(neckBase - d.hpsToBust * tapeToVertical[d.profile].front, 1, underarm - .6);
  const relief = {...d, top: neckBase / .9, waistToArmpit: underarm};
  const hipDepth = Math.min(d.hipDepth, -mannequinLegLevels(d).crotch - .5);
  const sections = [
    {key: "hip", y: -hipDepth, circumference: d.hip},
    {key: "highHip", y: -clamp(d.waistToHighHip, 1, hipDepth - .5), circumference: d.highHip},
    {key: "waist", y: 0, circumference: d.waist},
    // The underbust tape sits at the lower rib cage. Its height between the
    // waist and bust comes from the same anatomical base as those landmarks.
    {key: "underBust", y: bustY * (d.profile === "femme" ? 8 / 14.2 : 9.2 / 14.6), circumference: d.underBust},
    {key: "chest", y: bustY, circumference: d.chest},
    {key: "upperBust", y: upperBustHeight(underarm, shoulderLevel), circumference: d.upperBust},
  ];
  const chestRatio = d.profile === "homme" ? 1.62 : 1.46;
  const ratios = [1.48, 1.44, 1.4, chestRatio, chestRatio, chestRatio];
  const rows = sections.map(({y, circumference}, i) => {
    const [rx, rz] = ellipse(circumference, ratios[i]);
    return {y, rx, rz, cz: i < 2 ? -.35 : 0, circumference};
  });
  const upper = rows.at(-1), shoulderRoot = d.shoulder / 2 - Math.min(d.biceps / TAU * .70, d.shoulder * .07);
  // Only the cloth mounting surface uses these shoulder rows. The visible
  // mannequin is the continuous anatomical mesh.
  const row = (y, rx, rz, cz = -.48) => ({y, rx, rz, cz});
  rows.unshift(row(rows[0].y - 7, rows[0].rx * .94, rows[0].rz * .95));
  rows.push(
    row(lerp(underarm, shoulderLevel, .65), lerp(upper.rx, shoulderRoot, .66), lerp(upper.rz, neck, .30)),
    row(shoulderLevel, shoulderRoot, lerp(upper.rz, neck, .60)),
    row(lerp(shoulderLevel, neckBase, .60), lerp(shoulderRoot, neck * 1.17, .50), neck * 1.12),
    row(neckBase, neck * 1.17, neck),
    row(d.top, ...ellipse(d.neck, 1.08)),
  );
  for (const section of rows) {
    section.scale = 1;
    if (!section.circumference) continue;
    // Calibrate after adding chest and back relief. Measuring just the
    // underlying ellipse would underestimate the tape around the final form.
    let length = 0, previous = at(section, 0, 1);
    for (let k = 1; k <= 128; k++) {
      const a = k * TAU / 128, current = at(section, Math.sin(a), Math.cos(a));
      length += current.distanceTo(previous);
      previous = current;
    }
    section.scale = section.circumference / length;
  }
  function at(r, sin, cos) {
    return point(sin * r.rx * r.scale, r.y,
      r.cz + (cos * r.rz + adultTorsoRelief(relief, sin, cos, r.y, r.rz)) * r.scale);
  }
  function coords(a, y, offset = 0) {
    let i = 0;
    while (i < rows.length - 2 && rows[i + 1].y < y) i++;
    const lo = rows[i], hi = rows[i+1], t = smooth((y - lo.y) / (hi.y - lo.y));
    const sin = Math.sin(a), cos = Math.cos(a);
    const p = at(lo, sin, cos).lerp(at(hi, sin, cos), t).setY(y);
    p.x += offset * sin;
    p.z += offset * cos;
    return p;
  }
  return {coords, sections, bottom: rows[0].y, neck, neckBase, shoulderLevel, underarm};
}
