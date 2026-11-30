import { shapeSurfaces, paperDrag } from "./shape-retouch.js";
import { makeCustomGarment } from "./custom-surface.js";
import { sewnPatch } from "./garment-scene-pocket.js";
import { makeDress } from "./garment-scene-dress.js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { defaultLength } from "./catalog.js";
import { motif, selectedFabric } from "./fabrics.js";
import { drapeGeometryKey, fabricProject, pieceFabricProject } from "./fabric-zones.js";
import { metricFabricUV, motifTexture, canvasMotif, paintTextileFace } from "./scene-textile.js";

import {
  TAU,
  Y,
  point,
  clamp,
  smooth,
  cm,
  ellipse,
  formNeck,
  piecePalette,
  splitAlongSeam,
  mesh,
  surfaceMesh,
  tube,
  sample,
} from "./garment-scene-geometry.js";
import {
  makeShirt,
  makeTrousers,
  makeFasteners,
  pickedButtonPoint,
  waistbandOpenings,
  waistbandPanels,
} from "./garment-scene.js";

function dimensions(project = {}) {
  const profile = project.profile || "femme";
  const m = project.measures || {},
    s = project.settings || {};
  const presets = {
    femme: [168, 72, 96, 20],
    homme: [178, 84, 100, 22],
    enfant: [128, 59, 69, 14],
  };
  const defaults = presets[profile] || presets.femme;
  const garment = ["shirt", "trousers", "waistcoat", "jacket", "dress", "custom"].includes(
    project.garment,
  )
    ? project.garment
    : "skirt";
  const [chest, neck, shoulder, armLength, inseam, rise, thigh] = [
    ["chest", 92, 100, 65],
    ["neck", 36, 40, 29],
    ["shoulder", 38, 44, 30],
    ["armLength", 59, 63, 43],
    ["inseam", 77, 81, 58],
    ["rise", 26, 28, 21],
    ["thigh", 56, 60, 39],
  ].map(([k, f, h, e]) =>
    Math.max(
      1,
      cm(m[k], profile === "enfant" ? e : profile === "homme" ? h : f),
    ),
  );
  const height = clamp(cm(m.height, defaults[0]), 60, 230);
  const waist = clamp(cm(m.waist, defaults[1]), 34, 200);
  const hip = clamp(cm(m.hip, defaults[2]), 36, 220);
  const hipDepth = clamp(cm(m.hipDepth, defaults[3]), 7, 42);
  const fallbackLength = defaultLength(
    garment,
    profile,
    { rise, inseam },
    project.patternId,
  );
  const length = clamp(cm(s.length, fallbackLength), 15, 180);
  const torso = { enfant: 32, femme: 39.5, homme: 47 }[profile];
  const top = m.hpsToWaistBack != null ? m.hpsToWaistBack / 0.9 : garment === "dress"
    ? torso * height / defaults[0] / .9 : height * (profile === "enfant" ? 0.255 : 0.273);
  const upperBody = ["shirt", "waistcoat", "jacket", "dress", "custom"].includes(garment);
  const floor = upperBody
    ? Math.min(-height * 0.38, top * 0.88 - Math.max(armLength, length) - 12)
    : -Math.max(
        height * 0.48,
        length + height * (garment === "trousers" ? 0.045 : 0.12),
      );
  const beltHeight = upperBody || s.waistband === false ? 0 : 3;
  return {
    profile,
    garment,
    upperBody,
    patternId: project.patternId ?? (garment === "dress" ? "a-line-dress" : undefined),
    chest,
    neck,
    shoulder,
    shoulderSlope: m.shoulderSlope ?? (garment === "dress" ? 13 : undefined),
    waistToArmpit: m.waistToArmpit ?? (garment === "dress"
      ? { enfant: 14, femme: 17, homme: 21 }[profile] * height / defaults[0] : undefined),
    armLength,
    inseam,
    rise,
    thigh,
    waist,
    hip,
    height,
    hipDepth,
    length: Math.max(9, length - beltHeight),
    beltHeight,
    top,
    floor,
    s,
  };
}

// An irregular but periodic weave avoids visible texture seams at the centre back.
function weave(kind = "canvas") {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const ctx = tile.getContext("2d");
  const pixels = ctx.createImageData(128, 128);
  let seed = 349;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const warp = x % 4 === 0 ? -17 : x % 4 === 1 ? 8 : 0;
      const weft = y % 3 === 0 ? -8 : 3;
      const diagonal =
        (x + (kind === "wool" && (x >> 3) % 2 ? -y : y) + 128) % 8;
      const twill =
        kind === "denim"
          ? diagonal < 3
            ? -46
            : 3
          : kind === "twill"
            ? diagonal < 3
              ? -24
              : 3
            : kind === "wool"
              ? diagonal < 3
                ? -17
                : 1
              : 0;
      const v = clamp(
        244 + (kind === "satin" ? .22 * warp + .32 * weft : warp + weft + twill) + 6 * (seed / 4294967296 - 0.5),
        152,
        255,
      );
      const i = (y * 128 + x) * 4;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const t = new THREE.CanvasTexture(tile);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(12, 7);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shadowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 63);
  grad.addColorStop(0, "rgba(47,39,29,.29)");
  grad.addColorStop(0.38, "rgba(57,50,38,.13)");
  grad.addColorStop(1, "rgba(57,50,38,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function garmentColor(s) {
  const choice = s.color ?? s.fabricColor ?? s.colour;
  if (typeof choice === "string" && /^#?[0-9a-f]{6}$/i.test(choice)) {
    return choice[0] === "#" ? choice : "#" + choice;
  }
  return "#a86049";
}

function palette(clothTexture, settings) {
  const mat = (color, options = {}) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.84,
      side: THREE.DoubleSide,
      ...options,
    });
  const color = new THREE.Color(garmentColor(settings));
  return {
    body: mat("#d8cbb2", { map: clothTexture }),
    linenSeam: mat("#aa9b7f"),
    linenHighlight: mat("#ede2cb"),
    wood: mat("#855738", { roughness: 0.47 }),
    darkWood: mat("#543e31", { roughness: 0.43 }),
    brass: mat("#ad8552", { metalness: 0.37, roughness: 0.43 }),
    darkMetal: mat("#494641", { metalness: 0.48, roughness: 0.42 }),
    fabric: mat(color, {
      map: clothTexture,
      userData: { reversibleCloth: true },
    }),
    seam: mat(color.clone().multiplyScalar(0.61)),
    thread: mat(color.clone().lerp(new THREE.Color("#e6b090"), 0.25)),
    belt: mat(color.clone().multiplyScalar(0.91), {
      map: clothTexture,
      userData: { reversibleCloth: true },
    }),
    pocket: mat(color.clone().multiplyScalar(1.035), {
      map: clothTexture,
      userData: { reversibleCloth: true },
    }),
    button: mat("#734d38", { roughness: 0.42 }),
    topstitch: mat("#c38f4d"),
    lining: mat(color, {
      roughness: 0.45,
      userData: { reversibleCloth: true },
    }),
    lapel: mat(color, {
      map: clothTexture,
      userData: { reversibleCloth: true },
    }),
    indicator: new THREE.MeshBasicMaterial({
      color: "#f7d7aa",
      depthTest: false,
      transparent: true,
      opacity: 0.93,
    }),
  };
}

function lathe(parent, levels, material) {
  return mesh(
    parent,
    new THREE.LatheGeometry(
      levels.map(([r, y]) => new THREE.Vector2(r, y)),
      48,
    ),
    material,
  );
}

function modelBody(d) {
  const { waist, hip, hipDepth, top, height, profile } = d;
  const [wx, wz] = ellipse(waist, 1.4),
    [hx, hz] = ellipse(hip, 1.48);
  const [cx, cz] = ellipse(d.chest, profile === "homme" ? 1.62 : 1.46);
  const shoulder = d.shoulder / 2;
  const neck = d.neck / TAU;
  // Each row gives height, half width, half depth and the centre on the sagittal axis.
  const rows = [
    [-hipDepth - 7, hx * 0.93, hz * 0.94, -0.15],
    [-hipDepth, hx, hz, -0.35],
    [-hipDepth * 0.55, (wx + hx) / 2, (wz + hz) * 0.51, -0.25],
    [0, wx, wz, 0],
    [top * 0.13, wx * 1.025, wz * 1.025, -0.1],
    [top * 0.31, (wx + cx) * 0.51, (wz + cz) * 0.52, -0.05],
    [top * 0.48, cx * 0.98, cz * 0.995, 0.24],
    [top * 0.58, cx, cz, 0.15],
    [top * 0.68, cx * 0.975, cz * 0.91, -0.35],
    [top * 0.755, shoulder, cz * 0.8, -0.55],
    [top * 0.79, shoulder * 0.994, cz * 0.73, -0.55],
    [top * 0.825, shoulder * 0.9, cz * 0.64, -0.62],
    [top * 0.865, shoulder * 0.61, cz * 0.55, -0.58],
    [top * 0.9, neck * 1.18, neck * 0.96, -0.48],
    [top, neck, neck * 0.89, -0.48],
  ];
  // Carry the measured underarm and shoulder levels onto the dress form.
  if (d.shoulderSlope != null || d.waistToArmpit != null) {
    const neckBase = top * 0.9;
    const shoulderLevel = d.shoulderSlope == null ? top * 0.79 : clamp(
      neckBase - (shoulder - neck * 1.18) * Math.tan(d.shoulderSlope * Math.PI / 180),
      top * 0.55, neckBase - 0.5);
    const underarm = clamp(d.waistToArmpit ?? top * 0.58, 2, shoulderLevel - 1);
    for (const row of rows) {
      const level = row[0] / top;
      if (level <= 0 || level >= 0.9) continue;
      if (level <= 0.58) row[0] = underarm * level / 0.58;
      else if (level <= 0.79) row[0] = underarm + (shoulderLevel - underarm) * (level - 0.58) / 0.21;
      else row[0] = shoulderLevel + (neckBase - shoulderLevel) * (level - 0.79) / 0.11;
    }
  }
  const interpolate = (y, i, j) => {
    const lo = rows[i],
      hi = rows[i + 1],
      dt = hi[0] - lo[0];
    const t = clamp((y - lo[0]) / dt, 0, 1);
    const prev = rows[Math.max(0, i - 1)],
      next = rows[Math.min(rows.length - 1, i + 2)];
    const m0 = ((hi[j] - prev[j]) / (hi[0] - prev[0])) * dt;
    const m1 = ((next[j] - lo[j]) / (next[0] - lo[0])) * dt;
    return (
      (2 * t * t * t - 3 * t * t + 1) * lo[j] +
      (t * t * t - 2 * t * t + t) * m0 +
      (-2 * t * t * t + 3 * t * t) * hi[j] +
      (t * t * t - t * t) * m1
    );
  };
  function coords(theta, y, offset = 0) {
    let i = 0;
    while (i < rows.length - 2 && rows[i + 1][0] < y) i++;
    const sx = Math.sin(theta),
      sz = Math.cos(theta);
    const bump =
      profile !== "femme"
        ? 0
        : 2.25 *
          Math.exp(-((y / top - 0.51) ** 2) / 0.016) *
          Math.exp(-((Math.abs(sx) - 0.48) ** 2) / 0.09) *
          Math.max(0, sz);
    return point(
      (interpolate(y, i, 1) + offset) * sx,
      y,
      (interpolate(y, i, 2) + offset) * sz + interpolate(y, i, 3) + bump,
    );
  }
  return { coords, bottom: rows[0][0], neck };
}

function makeTailorsForm(parent, d, pal, bodiceOnly = false) {
  const { coords: bodyCoords, bottom: hipEnd, neck } = modelBody(d),
    { top, floor } = d;
  // The skirt encloses the lower form. Omit this hidden part of the display mesh
  // so a compressed preview fold never exposes linen through an opaque garment.
  const shirt = d.upperBody;
  const tailored = d.garment === "jacket" || d.garment === "waistcoat";
  const dress = d.garment === "dress";
  const underarm = d.waistToArmpit ?? top * .45;
  const bottom = bodiceOnly || d.garment === "custom" ? hipEnd : dress ? Math.max(1, underarm - 3) : tailored
    ? top * 0.98
    : shirt
      ? top * 0.89 - d.neck * 0.22
      : -0.3;
  const coords = (a, y, lift = 0) =>
    d.garment === "custom" ? bodyCoords(a, y, lift)
    : dress ? bodyCoords(a, y, lift - 2.2 * smooth((underarm + 6 - y) / 8)) : tailored
      ? formNeck(d, a, y, lift)
      : shirt && y < top * 0.98
        ? bodyCoords(a, top * 0.98, lift).setY(y)
        : bodyCoords(a, y, lift);
  mesh(
    parent,
    surfaceMesh(
      (u, v) => coords(u * TAU, THREE.MathUtils.lerp(bottom, top, v)),
      72,
      48,
    ),
    pal.body,
  );
  // Join lines of the linen cover, just above its surface.
  for (const angle of [
    0,
    Math.PI,
    -0.68,
    0.68,
    Math.PI - 0.72,
    Math.PI + 0.72,
  ]) {
    const max = angle === 0 || angle === Math.PI ? top : top * 0.86;
    if (max <= bottom + 1) continue;
    const line = sample(42, (t) => {
      const y = THREE.MathUtils.lerp(bottom + 1, max, t);
      const a =
        Math.abs(Math.sin(angle)) > 0.3
          ? angle + 0.1 * Math.sin(Math.PI * t) * Math.sign(Math.sin(angle))
          : angle;
      return coords(a, y, 0.065);
    });
    tube(parent, line, 0.078, pal.linenSeam, 48);
  }
  for (const y of [top - 0.5, top * 0.915]) {
    if (y < bottom) continue;
    tube(
      parent,
      sample(68, (t) => coords(t * TAU, y, 0.035)),
      0.083,
      pal.linenSeam,
      70,
    );
  }
  // Turned wood collar and finial, with a brass ferrule.
  const crown = new THREE.Group();
  crown.position.z = -0.48;
  parent.add(crown);
  lathe(
    crown,
    [
      [0, top - 0.15],
      [neck * 0.98, top - 0.15],
      [neck * 1.045, top + 0.15],
      [neck * 1.03, top + 0.63],
      [neck * 0.96, top + 1.0],
      [neck * 0.67, top + 1.52],
      [neck * 0.44, top + 1.7],
      [0, top + 1.7],
    ],
    pal.wood,
  ).scale.z = 0.9;
  lathe(
    crown,
    [
      [0, top + 1.62],
      [1.8, top + 1.62],
      [1.8, top + 1.98],
      [1.3, top + 2.15],
      [0, top + 2.15],
    ],
    pal.brass,
  );
  lathe(
    crown,
    [
      [0, top + 2.12],
      [1.13, top + 2.12],
      [1.02, top + 2.6],
      [1.65, top + 3.05],
      [1.72, top + 3.65],
      [1.45, top + 4.25],
      [0.86, top + 4.65],
      [0, top + 4.8],
    ],
    pal.darkWood,
  );
  const stemTop = bodiceOnly || d.garment === "custom" ? hipEnd + 1 : d.upperBody
    ? Math.min(-1, top * 0.9 - d.length + 2)
    : d.garment === "trousers"
      ? floor + 7
      : Math.min(-d.hipDepth - 4, -d.length + 6);
  lathe(
    parent,
    [
      [0, floor + 2],
      [2.5, floor + 2],
      [2.5, floor + 6],
      [1.8, floor + 7],
      [1.58, Math.min(floor + 13, stemTop)],
      [1.58, stemTop],
      [0, stemTop],
    ],
    pal.darkMetal,
  );
  if (d.garment === "trousers") {
    const hem = -d.length;
    const legX = ellipse(d.thigh + 6, 0.87)[0] + 2;
    tube(
      parent,
      [
        point(0, floor + 5, 0),
        point(legX * 0.28, floor + 6.5, 0),
        point(legX * 0.9, hem - 2, 0),
        point(legX, hem + 1, 0),
        point(legX, hem + 4, 0),
      ],
      1.03,
      pal.darkMetal,
      18,
      8,
    );
  } else
    lathe(
      parent,
      [
        [1.58, floor + 18],
        [1.85, floor + 18],
        [1.85, floor + 19.3],
        [1.58, floor + 19.3],
      ],
      pal.brass,
    );
  lathe(
    parent,
    [
      [0, floor + 1],
      [2.1, floor + 1],
      [2.9, floor + 2.4],
      [2.75, floor + 5.2],
      [3.25, floor + 5.7],
      [3.25, floor + 6.7],
      [2.5, floor + 7.1],
      [1.9, floor + 8.5],
      [0, floor + 8.5],
    ],
    pal.darkWood,
  );
  const leg = Math.max(12, d.height * 0.095);
  for (let i = 0; i < 3; i++) {
    const ang = Math.PI * 0.24 + (i * TAU) / 3;
    const foot = (t) =>
      point(
        Math.sin(ang) * leg * t,
        floor + 0.8 + 4.8 * (1 - t) ** 1.8,
        Math.cos(ang) * leg * t,
      );
    tube(parent, sample(8, foot), 0.92, pal.darkMetal, 16, 8);
    const pad = mesh(
      parent,
      new THREE.SphereGeometry(1.27, 12, 8),
      pal.darkMetal,
    );
    pad.position.copy(foot(1));
    pad.scale.set(1.3, 0.55, 1.3);
  }
}

// Length of the ellipse from centre front to an angle, in pattern centimetres.
// Simpson's rule is sufficient for the front quadrant of these body sections.
function frontArc(a, rx, rz) {
  const speed = (t) => Math.hypot(rx * Math.cos(t), rz * Math.sin(t));
  return (a * (rx + 4 * speed(a / 2) + speed(a))) / 6;
}

function angleAtArc(x, rx, rz) {
  let a = x / rx;
  for (let i = 0; i < 2; i++)
    a -=
      (frontArc(a, rx, rz) - x) /
      Math.hypot(rx * Math.cos(a), rz * Math.sin(a));
  return a;
}

function defaultDrape(d, draft) {
  const { waist, hip, hipDepth, length, s } = d;
  const fw = draft?.finishedWaist ?? waist + cm(s.ease, 4);
  const fh = draft?.finishedHip ?? hip + cm(s.hipEase, 4);
  const [wx, wz] = ellipse(fw, 1.4);
  const [hx, hz] = ellipse(fh, 1.48);
  const [hemX, hemZ] = ellipse(
    draft?.hemCircumference ?? fh + cm(s.flare, 4),
    1.48,
  );
  const basinHeight = draft?.hipY ?? Math.max(3, hipDepth - d.beltHeight);
  const front = draft?.panels?.find((p) => p.id === "front");
  const marks = front?.marks.find((m) => m.type === "pleat")?.points;
  const fold = marks
    ? {
        edge: marks[0][0],
        depth: Math.abs(marks[1][0] - marks[0][0]),
        intake: marks[2][0] - marks[0][0],
      }
    : !draft && s.pleats
      ? {
          edge: fw * 0.06,
          depth: Math.min(5, fw * 0.055) / 2,
          intake: Math.min(5, fw * 0.055),
        }
      : null;
  let lastT, row;
  function section(t) {
    if (t === lastT) return row;
    lastT = t;
    const depth = length * t;
    const hf = smooth(depth / basinHeight);
    const below = clamp(
      (depth - basinHeight) / Math.max(4, length - basinHeight),
      0,
      1,
    );
    const rx = THREE.MathUtils.lerp(wx, hx, hf) + (hemX - hx) * below;
    const rz = THREE.MathUtils.lerp(wz, hz, hf) + (hemZ - hz) * below;
    row = { depth, hf, below, rx, rz };
    if (fold) {
      // Pressed ridge at A (A meets C). The fold opens towards the side seam.
      // Rise progressively below the waist seam and keep the waistband smooth.
      const release = smooth(depth / 3);
      row.lift = fold.depth * (0.3 + 0.22 * t) * release;
      row.dropWidth = fold.depth * (0.12 + 0.16 * t);
      row.edgeAngle = angleAtArc(fold.edge, rx, rz);
      row.dropAngle = angleAtArc(fold.edge + row.dropWidth, rx, rz);
    }
    return row;
  }
  function at(a, t) {
    const { depth, hf, below, rx, rz, lift, dropWidth } = section(t);
    if (s.slit) {
      const slitHeight =
        draft?.slitHeight ?? Math.min(18, Math.max(5, length * 0.25));
      const open = smooth(
        (depth - length + slitHeight) / Math.max(1, slitHeight),
      );
      const back = Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI));
      a += Math.sign(back || 1) * 0.055 * open * Math.exp(-Math.abs(back) * 6);
    }
    const wave =
      0.56 * Math.sin(9 * a + 0.8 * Math.sin(3 * a) + t * 0.3) +
      0.29 * Math.cos(13 * a - 0.72 + t * 0.8) +
      0.16 * Math.sin(5 * a + 0.9);
    let radius = (0.2 * hf + 1.18 * below) * wave;
    const angle = Math.acos(clamp(Math.cos(a), -1, 1));
    if (fold && angle < Math.PI / 2) {
      const gap = frontArc(angle, rx, rz) - fold.edge;
      if (gap <= 0) radius += lift * smooth(1 + gap / fold.depth);
      else if (gap < dropWidth) radius += lift * (1 - 1.18 * (gap / dropWidth));
      else radius -= lift * 0.18 * (1 - smooth((gap - dropWidth) / fold.depth));
    }
    return point(
      (rx + radius) * Math.sin(a),
      -depth +
        below * below * (0.35 * Math.cos(5 * a - 0.2) + 0.2 * Math.sin(7 * a)),
      (rz + radius) * Math.cos(a) - 0.3 * hf,
    );
  }
  function meshAngle(a, t) {
    if (!fold) return a;
    const signed = Math.atan2(Math.sin(a), Math.cos(a));
    const u = Math.abs(signed) / (Math.PI / 2);
    if (u >= 1) return a;
    // Six of the 25 front-quarter columns reach the ridge and three span its side wall.
    // Keep the same topology on the unaffected back panels and vent.
    const { edgeAngle, dropAngle } = section(t);
    const column = u * 25;
    let mapped;
    if (column <= 6) mapped = (edgeAngle * column) / 6;
    else if (column <= 9)
      mapped = THREE.MathUtils.lerp(edgeAngle, dropAngle, (column - 6) / 3);
    else
      mapped = THREE.MathUtils.lerp(dropAngle, Math.PI / 2, (column - 9) / 16);
    return a - signed + Math.sign(signed) * mapped;
  }
  return { at, meshAngle, fold };
}

// A small UV grid projects topstitching and hardware back onto the simulated cloth.
function drapedSurface(data, fallback) {
  if (!data?.uvs?.length || !data?.positions?.length || !data?.indices?.length)
    return fallback;
  const cols = 32,
    rows = 20,
    buckets = new Map();
  const uu = data.uvs,
    pos = data.positions,
    indices = data.indices;
  for (let k = 0; k < indices.length; k += 3) {
    const ids = [indices[k], indices[k + 1], indices[k + 2]];
    const u = ids.map((i) => uu[2 * i]),
      v = ids.map((i) => uu[2 * i + 1]);
    if (Math.max(...u) - Math.min(...u) > 0.5)
      for (let j = 0; j < 3; j++) if (u[j] < 0.5) u[j]++;
    const det = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2]);
    if (Math.abs(det) < 1e-9) continue;
    const tri = { ids, u, v, det };
    for (
      let y = clamp(Math.floor(Math.min(...v) * rows), 0, rows - 1);
      y <= clamp(Math.floor(Math.max(...v) * rows), 0, rows - 1);
      y++
    ) {
      for (
        let x = Math.floor(Math.min(...u) * cols);
        x <= Math.floor(Math.max(...u) * cols);
        x++
      ) {
        const key = y * cols + (((x % cols) + cols) % cols);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(tri);
      }
    }
  }
  return (a, t) => {
    const u0 = (((a / TAU) % 1) + 1) % 1,
      v0 = clamp(t, 0, 1);
    const list = buckets.get(
      Math.min(rows - 1, Math.floor(v0 * rows)) * cols + Math.floor(u0 * cols),
    );
    for (const tri of list || []) {
      const { ids, u, v, det } = tri;
      const u1 = u0 + 0.5 < Math.min(...u) ? u0 + 1 : u0;
      const p =
        ((v[1] - v[2]) * (u1 - u[2]) + (u[2] - u[1]) * (v0 - v[2])) / det;
      const q =
          ((v[2] - v[0]) * (u1 - u[2]) + (u[0] - u[2]) * (v0 - v[2])) / det,
        r = 1 - p - q;
      if (Math.min(p, q, r) < -1e-4) continue;
      return point(
        ...[0, 1, 2].map(
          (axis) =>
            p * pos[3 * ids[0] + axis] +
            q * pos[3 * ids[1] + axis] +
            r * pos[3 * ids[2] + axis],
        ),
      );
    }
    return fallback(a, t);
  };
}

function makeSkirt(parent, d, pal, settled, draft) {
  const preview = defaultDrape(d, draft);
  const at = drapedSurface(settled, preview.at);
  const lift = (a, t, amount = 0.08) =>
    at(a, t).add(point(Math.sin(a) * amount, 0, Math.cos(a) * amount));
  const { s, length } = d;
  let g;
  if (settled?.positions?.length && settled?.indices?.length) {
    g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(settled.positions, 3),
    );
    if (settled.uvs?.length)
      g.setAttribute("uv", new THREE.Float32BufferAttribute(settled.uvs, 2));
    if (settled.materialUVs?.length === g.getAttribute("position").count * 2)
      g.setAttribute("uv1", new THREE.Float32BufferAttribute(settled.materialUVs, 2));
    g.setIndex(settled.indices);
    g.computeVertexNormals();
  } else {
    const start = s.slit ? Math.PI + 0.00001 : 0;
    const span = s.slit ? TAU - 0.00002 : TAU;
    const angles = [];
    g = surfaceMesh(
      (u, v) => {
        const a = preview.meshAngle(start + u * span, 1 - v);
        angles.push((a - start) / span);
        return at(a, 1 - v);
      },
      100,
      38,
    );
    const uv = g.getAttribute("uv");
    angles.forEach((u, i) => uv.setX(i, u));
  }
  const skirtPanels = [], cutSeam = [];
  const hasPanelFabric = Object.keys(pal.pieces ?? {}).some(id => /^fabric\/(front|back)(-upper|-lower)?$/.test(id));
  if (draft?.pieces || hasPanelFabric || pal.zones?.front || pal.zones?.back) {
    // In the Blender result each sewn quarter has its own vertices and its
    // first row starts again at the waist. This remains true after pleating,
    // even when the two side seams sit forward of the geometric side.
    const coords = g.getAttribute("uv");
    const positions = g.getAttribute("position");
    const rear = settled?.uvs?.length ? new Uint8Array(positions.count) : null;
    if (rear) {
      let quadrant = 0;
      for (let i = 0; i < rear.length; i++) {
        if (i && coords.getY(i) < coords.getY(i - 1) - .5) quadrant++;
        rear[i] = quadrant === 1 || quadrant === 2;
      }
    }
    const border = [[], []], ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      // All three settled vertices belong to the same quarter. In the
      // immediate preview the side vertex itself is shared with the front;
      // classify the triangle by the angular midpoint of its edges.
      const a = ix[i], b = ix[i+1], c = ix[i+2];
      const back = rear ? rear[a] : coords
        ? Math.cos(TAU * (coords.getX(a) + coords.getX(b) + coords.getX(c)) / 3 + (s.slit ? Math.PI : 0)) < 0
        : positions.getZ(a) + positions.getZ(b) + positions.getZ(c) < 0;
      border[back ? 1 : 0].push(ix[i], ix[i+1], ix[i+2]);
    }
    metricFabricUV(g, draft?.finishedHip ?? d.hip, length);
    const other = g.clone();
    for (const [index, part] of [g, other].entries()) {
      part.setIndex(border[index]);
      const id = index ? "back" : "front";
      // In the settled mesh Blender preserved the flat cutting coordinates.
      // In the immediate preview unwrap each sewn quarter along its paper row.
      const outline = draft?.panels?.find(p => p.id === id)?.seam;
      if (outline) {
        const flat = part.getAttribute("uv1");
        const xy = new Float32Array(positions.count * 2);
        for (let i = 0; i < positions.count; i++) {
          if (settled?.materialUVs?.length) {
            xy[2*i] = Math.abs(flat.getX(i));
            xy[2*i+1] = -flat.getY(i);
            continue;
          }
          const depth = length * (rear ? coords.getY(i) : 1-coords.getY(i));
          const a = TAU*coords.getX(i) + (!rear && s.slit ? Math.PI : 0) - (index ? Math.PI : 0);
          const fraction = clamp(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) / (Math.PI*.5), 0, 1);
          let width = 0;
          for (let j=1; j<outline.length; j++) {
            const [xa,ya] = outline[j-1], [xb,yb] = outline[j];
            if (depth < Math.min(ya,yb)-.0001 || depth > Math.max(ya,yb)+.0001) continue;
            width = Math.max(width, ya === yb ? Math.max(xa,xb) : xa+(xb-xa)*(depth-ya)/(yb-ya));
          }
          xy[2*i] = fraction*width;
          xy[2*i+1] = depth;
        }
        part.setAttribute("patternXY", new THREE.BufferAttribute(xy,2));
      }
      const addPanel = (geo, pid) => {
        const sheet = mesh(parent, geo, piecePalette(pal, pid, id).fabric);
        sheet.userData.patternPiece = pid;
        skirtPanels.push(sheet);
      };
      const cut = s.cut;
      const pieces = draft?.pieces;
      if (cut?.panel === id && (!pieces || pieces.some(p => p.id === id + "-upper"))) {
        const uv = part.getAttribute("uv"), flat = part.getAttribute("uv1");
        const lower = pieces?.find(p => p.id === id + "-lower");
        const edge = (lower?.editSeam ?? lower?.seam)?.[1];
        const paper = part.getAttribute("patternXY");
        const distanceToCut = (x,y) => y-cut.centerY-x*(cut.sideY-cut.centerY)/edge[0];
        const [above, below] = splitAlongSeam(part, i => {
          if (paper && edge) return distanceToCut(paper.getX(i),paper.getY(i));
          if (settled?.materialUVs?.length && edge)
            return distanceToCut(Math.abs(flat.getX(i)),-flat.getY(i));
          const a = uv.getX(i) * TAU + (!rear && s.slit ? Math.PI : 0);
          const y = length * (rear ? uv.getY(i) : 1 - uv.getY(i));
          return y - THREE.MathUtils.lerp(cut.centerY, cut.sideY, Math.abs(Math.sin(a)));
        });
        if (paper && edge) {
          const xy = above.attributes.patternXY, p = above.attributes.position;
          for (let i=0; i<xy.count; i++) {
            const x = xy.getX(i);
            if (Math.abs(distanceToCut(x,xy.getY(i)))>.0001) continue;
            const location = point(p.getX(i),p.getY(i),p.getZ(i));
            const angle = Math.atan2(location.x,location.z);
            location.add(point(.12*Math.sin(angle),0,.12*Math.cos(angle)));
            cutSeam.push({at:Math.sign(location.x)*x, location});
          }
        }
        part.dispose();
        addPanel(above, id + "-upper");
        addPanel(below, id + "-lower");
      } else addPanel(part, id);
    }
  } else skirtPanels.push(mesh(parent, g, pal.fabric));
  for (const panel of skirtPanels) panel.userData.zone = "skirt";
  const cmx = (value) => Math.max(0.015, value / length);
  for (const a of [-Math.PI / 2, Math.PI / 2, Math.PI]) {
    const end =
      s.slit && a === Math.PI
        ? 1 -
          (draft?.slitHeight ?? Math.min(18, Math.max(5, length * 0.25))) /
            length
        : 1;
    tube(
      parent,
      sample(38, (t) => lift(a, t * end)),
      0.065,
      pal.seam,
      42,
    );
  }
  const front = draft?.panels?.find((p) => p.id === "front");
  const back = draft?.panels?.find((p) => p.id === "back");
  function panelPoint(panel, x, y, sign = 1, offset = 0.095) {
    const side = panel.seam.slice(1, -1);
    const segment = side.findIndex((p, i) => i > 0 && p[1] >= y);
    const lo = segment < 1 ? side.at(-1) : side[segment - 1],
      hi = segment < 1 ? lo : side[segment];
    let width = THREE.MathUtils.lerp(
      lo[0],
      hi[0],
      lo[1] === hi[1] ? 0 : clamp((y - lo[1]) / (hi[1] - lo[1]), 0, 1),
    );
    if (panel.id === "front" && preview.fold) {
      x -= clamp(x - preview.fold.edge, 0, preview.fold.intake);
      width -= preview.fold.intake;
    }
    const axis = panel.id === "back" ? Math.PI : 0;
    return lift(
      axis + sign * Math.PI * 0.5 * clamp(x / width, 0, 1),
      clamp(y / length, 0, 1),
      offset,
    );
  }
  for (const panel of [front, back]) {
    if (!panel) continue;
    const dart = panel.marks.find((m) => m.type === "dart");
    if (!dart) continue;
    for (const sign of [-1, 1]) {
      const [open, tip] = dart.points;
      tube(
        parent,
        sample(12, (t) =>
          panelPoint(
            panel,
            THREE.MathUtils.lerp(open[0], tip[0], t),
            tip[1] * t,
            sign,
          ),
        ),
        0.06,
        pal.seam,
        18,
      );
    }
  }
  if (!draft) {
    for (const a of [-0.6, 0.6])
      tube(
        parent,
        sample(12, (t) => lift(a, (t * d.hipDepth * 0.47) / length, 0.07)),
        0.058,
        pal.seam,
        18,
      );
  }
  for (const t of [
    0.998,
    1 - clamp((cm(s.hem, 3) * 0.8) / length, 0.012, 0.13),
  ]) {
    tube(
      parent,
      sample(106, (u) =>
        lift(s.slit ? Math.PI + 0.00001 + u * (TAU - 0.00002) : u * TAU, t),
      ),
      0.073,
      t > 0.99 ? pal.seam : pal.thread,
      112,
    );
  }
  const beltHeight = d.beltHeight;
  const openings = waistbandOpenings(d, draft);
  const beltAt = (a, v) =>
    lift(a, 0, 0.12 + 0.1 * Math.sin(v * Math.PI)).add(
      point(0, v * beltHeight, 0),
    );
  const waistband = piecePalette(pal, "waistband", "waistband");
  if (s.waistband !== false) {
    waistbandPanels(parent, draft, pal, beltAt, 4);
    for (const a of openings)
      tube(
        parent,
        sample(4, (v) => beltAt(a, v)),
        0.083,
        waistband.seam,
        5,
      );
    for (const v of [0.04, 0.96])
      tube(
        parent,
        sample(90, (u) => beltAt(u * TAU, v)),
        0.084,
        waistband.thread,
        94,
      );
    // Close the fabric lip so the waistband reads correctly from above.
    waistbandPanels(parent, draft, pal, (a, v) => beltAt(a, 1).add(
      point(-.48 * v * Math.sin(a), -.08 * v, -.48 * v * Math.cos(a))), 1);
  }
  if (s.pocket && front && draft?.patchPocket?.outline?.length) {
    for (const sign of [-1, 1])
      sewnPatch(parent, draft.patchPocket.outline,
        (x, y, offset) => panelPoint(front, x, y, sign, offset), piecePalette(pal, "pocket", "pockets"));
  } else if (s.pocket) {
    const patch = piecePalette(pal, "pocket", "pockets");
    const marked = front?.marks.find(
      (m) => m.type === "pocket-position",
    )?.points;
    for (const sign of [-1, 1]) {
      const patchPoint = (u, v) => {
        if (marked) {
          const x = THREE.MathUtils.lerp(
            marked[0][0],
            marked[2][0],
            sign === 1 ? u : 1 - u,
          );
          const y = THREE.MathUtils.lerp(marked[2][1], marked[0][1], v);
          return panelPoint(front, x, y, sign, 0.27);
        }
        const a = sign * 0.87 + (u - 0.5) * 0.8;
        return lift(a, 0.12 + clamp(14 / length, 0.15, 0.36) * (1 - v), 0.27);
      };
      const p = mesh(parent, surfaceMesh(patchPoint, 16, 12), patch.pocket);
      p.userData.zone = "hip";
      p.userData.patternPiece = "pocket";
      tube(
        parent,
        sample(20, (u) => patchPoint(u, 1)),
        0.13,
        patch.thread,
        23,
      );
      for (const edge of [
        (u) => patchPoint(0, u),
        (u) => patchPoint(1, u),
        (u) => patchPoint(u, 0),
      ])
        tube(parent, sample(16, edge), 0.08, patch.seam, 18);
    }
  }
  if (s.fly && !s.zipConfig && !s.buttonConfig && !draft?.fasteners?.zip) {
    tube(
      parent,
      sample(24, (t) => lift(0.09, cmx(15 * t), 0.12)),
      0.12,
      pal.seam,
      25,
    );
    tube(
      parent,
      sample(22, (t) =>
        lift(0.09 + 0.13 * Math.sin(t * Math.PI * 0.9), cmx(15 * t), 0.12),
      ),
      0.095,
      pal.thread,
      25,
    );
  }
  if (s.buttons && !s.buttonConfig && !draft?.fasteners?.buttons) {
    const band = s.waistband !== false;
    const closure = (openings[0] ?? Math.PI) + 0.07;
    const angles = band ? [closure] : [-0.48, 0.48];
    for (const a of angles) {
      const mark = front?.marks.find((m) => m.type === "button")?.points[0];
      const loc = band
        ? beltAt(a, 0.5).add(point(Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25))
        : mark
          ? panelPoint(front, mark[0], mark[1], Math.sign(a), 0.28)
          : lift(a, cmx(3.5), 0.28);
      const b = mesh(
        parent,
        new THREE.CylinderGeometry(0.78, 0.78, 0.29, 20),
        pal.button,
      );
      b.position.copy(loc);
      b.quaternion.setFromUnitVectors(Y, point(Math.sin(a), 0, Math.cos(a)));
      const stitch = tube(
        parent,
        [point(-0.19, 0, 0), point(0.19, 0, 0)],
        0.057,
        pal.thread,
        4,
        5,
      );
      stitch.position
        .copy(loc)
        .add(point(0.2 * Math.sin(a), 0, 0.2 * Math.cos(a)));
      stitch.rotation.y = a;
    }
  }
  if (s.loops && s.waistband !== false) {
    for (const a of Array.from(
      { length: 5 },
      (_, i) => ((i + 0.5) * TAU) / 5 + (openings[0] ?? Math.PI),
    )) {
      mesh(
        parent,
        surfaceMesh(
          (u, v) => {
            const ph = a + (u - 0.5) * 0.065;
            return beltAt(ph, v).add(
              point(
                Math.sin(ph) * 0.32,
                0.15 * (2 * v - 1),
                Math.cos(ph) * 0.32,
              ),
            );
          },
          4,
          6,
        ),
        piecePalette(pal, "loops", "waistband").fabric,
      ).userData.patternPiece = "loops";
    }
  }
  if (s.slit) {
    const start =
      1 -
      (draft?.slitHeight ?? Math.min(18, Math.max(5, length * 0.25))) / length;
    for (const side of [-1, 1]) {
      tube(
        parent,
        sample(18, (t) =>
          lift(Math.PI + side * 0.002, start + (1 - start) * t, 0.09),
        ),
        0.1,
        pal.seam,
        21,
      );
      tube(
        parent,
        sample(18, (t) =>
          lift(Math.PI + side * 0.03, start + (1 - start) * t, 0.12),
        ),
        0.065,
        pal.thread,
        21,
      );
    }
  }
  const cut = s.cut;
  if (
    cut &&
    Number.isFinite(Number(cut.centerY)) &&
    Number.isFinite(Number(cut.sideY))
  ) {
    const axis = cut.panel === "back" ? Math.PI : 0;
    cutSeam.sort((a,b)=>a.at-b.at);
    const stitches=cutSeam.filter((item,index)=>!index || item.location.distanceToSquared(cutSeam[index-1].location)>.00001);
    tube(
      parent,
      stitches.length>1 ? stitches.map(p=>p.location) : sample(60, (u) => {
        const angle = (u - 0.5) * Math.PI;
        const depth = THREE.MathUtils.lerp(
          Number(cut.centerY),
          Number(cut.sideY),
          Math.abs(Math.sin(angle)),
        );
        return lift(axis + angle, clamp(depth / length, 0, 1), 0.16);
      }),
      0.13,
      pal.seam,
      68,
    );
  }
  return { at: lift, panels: skirtPanels };
}

function release(group) {
  group.traverse((object) => object.geometry?.dispose());
  group.clear();
}

// The same 3D meshes can be viewed on browsers that disable WebGL. This path
// is event-driven: a stationary model does not spend time repainting triangles.
function createCanvasRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  const normalMatrix = new THREE.Matrix3();
  const mv = new THREE.Matrix4();
  const n = point(0, 0, 0),
    pos = point(0, 0, 0),
    col = new THREE.Color();
  const light = point(-0.45, 0.75, 0.8).normalize(),
    sun = point(0.72, 0.3, -0.44).normalize();
  let w = 1,
    h = 1;
  return {
    domElement: canvas,
    setPixelRatio() {},
    setSize(width, height) {
      w = width;
      h = height;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    },
    render(scene, cam) {
      scene.updateMatrixWorld(true);
      cam.updateMatrixWorld(true);
      ctx.clearRect(0, 0, w, h);
      const polys = [];
      scene.traverse((obj) => {
        if (!obj.isMesh || !obj.visible || !obj.parent?.visible) return;
        if (obj.userData.shadow) {
          const center = pos
            .setFromMatrixPosition(obj.matrixWorld)
            .project(cam);
          const x = ((center.x + 1) * w) / 2,
            y = ((1 - center.y) * h) / 2,
            rx = 0.205 * h * cam.zoom,
            ry = 0.021 * h * cam.zoom;
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(rx, Math.max(1, ry));
          const grad = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
          grad.addColorStop(0, "rgba(55,43,28,.23)");
          grad.addColorStop(0.45, "rgba(55,43,28,.11)");
          grad.addColorStop(1, "rgba(55,43,28,0)");
          ctx.fillStyle = grad;
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
          return;
        }
        const geometry = obj.geometry,
          index = geometry.index,
          vert = geometry.getAttribute("position"),
          normals = geometry.getAttribute("normal");
        if (!vert || !normals) return;
        normalMatrix.getNormalMatrix(obj.matrixWorld);
        mv.multiplyMatrices(
          cam.projectionMatrix,
          cam.matrixWorldInverse,
        ).multiply(obj.matrixWorld);
        const texture = canvasMotif(ctx, obj);
        const vs = new Float32Array(vert.count * 4),
          base = col.copy(obj.material.color).convertLinearToSRGB();
        const red = base.r * 255,
          green = base.g * 255,
          blue = base.b * 255;
        for (let i = 0; i < vert.count; i++) {
          pos.fromBufferAttribute(vert, i).applyMatrix4(mv);
          n.fromBufferAttribute(normals, i)
            .applyMatrix3(normalMatrix)
            .normalize();
          const off = i * 4;
          vs[off] = ((pos.x + 1) * w) / 2;
          vs[off + 1] = ((1 - pos.y) * h) / 2;
          vs[off + 2] = pos.z;
          vs[off + 3] = obj.material.isMeshBasicMaterial
            ? 1
            : 0.67 +
              0.34 * Math.max(0, n.dot(light)) +
              0.115 * Math.max(0, n.dot(sun));
        }
        for (let i = 0; i < (index?.count ?? vert.count); i += 3) {
          const a = (index ? index.getX(i) : i) * 4,
            b = (index ? index.getX(i + 1) : i + 1) * 4,
            c = (index ? index.getX(i + 2) : i + 2) * 4;
          let x1 = vs[a],
            y1 = vs[a + 1],
            x2 = vs[b],
            y2 = vs[b + 1],
            x3 = vs[c],
            y3 = vs[c + 1];
          const area = (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
          // A raised shirttail or an open sleeve exposes the reverse of the
          // same cloth. Keep those triangles, as the WebGL material does.
          if (
            Math.abs(area) < 0.03 ||
            (area > 0 && !obj.material.userData.reversibleCloth)
          )
            continue;
          const shade =
            ((vs[a + 3] + vs[b + 3] + vs[c + 3]) / 3) * (area > 0 ? 0.92 : 1);
          const z = (vs[a + 2] + vs[b + 2] + vs[c + 2]) / 3;
          const cx = (x1 + x2 + x3) / 3,
            cy = (y1 + y2 + y3) / 3;
          const grow = (x, y) => {
            const m = Math.hypot(x - cx, y - cy);
            return m
              ? [((x - cx) * 0.38) / m + x, ((y - cy) * 0.38) / m + y]
              : [x, y];
          };
          [x1, y1] = grow(x1, y1);
          [x2, y2] = grow(x2, y2);
          [x3, y3] = grow(x3, y3);
          const face = [
            z,
            x1,
            y1,
            x2,
            y2,
            x3,
            y3,
            `rgb(${(red * shade) | 0},${(green * shade) | 0},${(blue * shade) | 0})`,
          ];
          if (texture) face.push(texture, a / 2, b / 2, c / 2, shade);
          polys.push(face);
        }
      });
      polys.sort((a, b) => b[0] - a[0]);
      for (const p of polys) {
        ctx.fillStyle = p[7];
        ctx.beginPath();
        ctx.moveTo(p[1], p[2]);
        ctx.lineTo(p[3], p[4]);
        ctx.lineTo(p[5], p[6]);
        ctx.closePath();
        if (!p[8] || !paintTextileFace(ctx, p)) ctx.fill();
      }
    },
    dispose() {},
  };
}

export function createScene(
  container,
  { onSelect, onEdit, onViewChange, onCutPoint, onButtonPoint, onShapePick, onShapeDrag } = {},
) {
  const scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(-75, 75, 75, -75, 0.1, 1700);
  let canvas = document.createElement("canvas"),
    renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });
    renderer.setClearColor(0, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
  } catch {
    canvas = document.createElement("canvas");
    renderer = createCanvasRenderer(canvas);
  }
  canvas.style.cssText =
    "display:block;width:100%;height:100%;touch-action:none;outline:none;";
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "Mannequin et jupe en trois dimensions. Glisser pour tourner. Utiliser les flèches pour changer de vue.",
  );
  canvas.setAttribute("role", "img");
  container.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  scene.add(new THREE.HemisphereLight(0xfff9eb, 0x9a8476, 1.55));
  const keyLight = new THREE.DirectionalLight(0xfff0d9, 2.48);
  keyLight.position.set(-80, 125, 110);
  scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0xffe4cd, 1.18);
  rim.position.set(60, 65, -115);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffeee2, 0.33);
  fill.position.set(75, 18, 40);
  scene.add(fill);

  const cloth = weave(),
    shadowMap = shadowTexture();
  const fabrics = new Map([["canvas", cloth]]);
  const groundMaterial = new THREE.MeshBasicMaterial({
    map: shadowMap,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const ground = mesh(scene, new THREE.PlaneGeometry(1, 1), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.userData.shadow = true;
  ground.renderOrder = -2;
  const form = new THREE.Group(),
    garment = new THREE.Group(),
    guide = new THREE.Group();
  scene.add(form, garment, guide);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = false;
  controls.enableZoom = true;
  controls.minZoom = 0.58;
  controls.maxZoom = 2.7;
  controls.rotateSpeed = 0.66;
  controls.minPolarAngle = Math.PI * 0.23;
  controls.maxPolarAngle = Math.PI * 0.71;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  let data = {},
    d,
    pal,
    fabric,
    pattern = null,
    settledMesh = null,
    liningView = false,
    signature = "",
    geometryKey = "",
    formKey = "",
    mode = "orbit",
    selection = "",
    drag = null,
    w = 1,
    h = 1;
  const prints = new Map();
  const zonePalettes = new Map();
  let frame = 0,
    disposed = false,
    frustum = 140,
    previousHeight = 0;
  const mouse = new THREE.Vector2(),
    ray = new THREE.Raycaster();
  let currentView = "iso",
    buttonPlace = "front",
    buttonPress = null;
  let shapeMap = null, shapePoint = null, shapePress = null, preferredShape = null, preferredPoint = null, marker = null;
  let cutPanel = "front",
    cutDepths = [],
    cutPress = null,
    cutSide = 1;
  const fixedAngles = {
    front: 0,
    back: Math.PI,
    left: Math.PI / 2,
    right: -Math.PI / 2,
    iso: 0.34,
  };

  function frameNow() {
    frame = 0;
    if (disposed || w < 2 || h < 2) return;
    renderer.render(scene, camera);
    onViewChange?.();
    container.dispatchEvent(new Event("atelier:viewchange"));
  }
  function paint() {
    if (!disposed && !frame) frame = requestAnimationFrame(frameNow);
  }
  controls.addEventListener("change", paint);

  function bodiceOnly() {
    return liningView && ["strapless-dress", "strappy-dress"].includes(d?.patternId);
  }
  function framingCenter() {
    return bodiceOnly() ? d.top * .43 : ((d.frameTop ?? d.top) + d.floor + 3) * .5;
  }
  function resize() {
    w = container.clientWidth;
    h = container.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setSize(w, h, false);
    const ar = w / h;
    const maxCirc = d
      ? Math.max(
          d.waist + cm(d.s.ease, 4),
          d.hip + cm(d.s.hipEase, 4) + Math.max(0, cm(d.s.flare, 4)),
        )
      : 100;
    const shirtWidth = d?.upperBody
      ? d.shoulder + (["waistcoat", "dress"].includes(d.garment) ? 12 : 0.85 * d.armLength + 12)
      : 0;
    const unit = Math.max(
      bodiceOnly() ? d.top * 1.5 : frustum,
      Math.max(shirtWidth, maxCirc * 0.45 + 8) / ar,
    );
    camera.left = (-unit * ar) / 2;
    camera.right = (unit * ar) / 2;
    camera.top = unit / 2;
    camera.bottom = -unit / 2;
    camera.updateProjectionMatrix();
    paint();
  }
  function chooseView(v = "iso") {
    currentView = v in fixedAngles ? v : "iso";
    const a = fixedAngles[currentView],
      y = framingCenter();
    controls.target.set(0, y, 0);
    camera.position.set(
      Math.sin(a) * 280,
      y + (v === "iso" ? 16 : 4),
      Math.cos(a) * 280,
    );
    camera.lookAt(controls.target);
    camera.updateMatrixWorld(true);
    controls.update();
    paint();
  }
  function anchorDepth(key) {
    if (key === "waist") return fabric.chestLevel ?? 0;
    if (key === "hip")
      return (
        fabric.hipLevel ??
        clamp((pattern?.hipY ?? d.hipDepth - d.beltHeight) / d.length, 0, 1)
      );
    return 0.988;
  }
  function rebuildGuide() {
    release(guide);
    marker = null;
    if (mode === "shape") {
      const location = shapeMap?.locate(shapePoint,camera,preferredShape);
      if (location) {
        marker = mesh(guide, new THREE.SphereGeometry(.85,14,10), pal.indicator);
        marker.position.copy(location.p);
        marker.renderOrder = 3;
      }
      return;
    }
    if (!fabric || liningView) return;
    if (mode === "cut" && cutDepths.length) {
      const axis = cutPanel === "back" ? Math.PI : 0;
      cutDepths.forEach((depth, index) => {
        const angle = index ? axis + cutSide * Math.PI * 0.5 : axis;
        const marker = mesh(
          guide,
          new THREE.SphereGeometry(0.73, 14, 9),
          pal.indicator,
        );
        marker.position.copy(fabric.at(angle, depth / d.length, 0.23));
        marker.renderOrder = 2;
      });
      if (cutDepths.length === 2) {
        const line = tube(
          guide,
          sample(36, (u) => {
            const angle = cutSide * Math.PI * 0.5 * u;
            const depth = THREE.MathUtils.lerp(
              cutDepths[0],
              cutDepths[1],
              Math.abs(Math.sin(angle)),
            );
            return fabric.at(axis + angle, depth / d.length, 0.19);
          }),
          0.11,
          pal.indicator,
          42,
        );
        line.renderOrder = 2;
      }
      return;
    }
    if (mode !== "edit" || !selection) return;
    const t = anchorDepth(selection);
    const rings =
      selection === "length" && fabric.hems ? fabric.hems : [fabric.at];
    for (const ring of rings) {
      for (let i = 0; i < 29; i++) {
        const a = (TAU * i) / 29,
          b = a + (TAU * 0.59) / 29;
        const m = tube(
          guide,
          sample(4, (f) => ring(THREE.MathUtils.lerp(a, b, f), t, 0.25)),
          0.11,
          pal.indicator,
          4,
        );
        m.renderOrder = 1;
      }
    }
  }
  function rebuildGarment(settled = settledMesh) {
    release(garment);
    const zones = {}, pieces = {}, layers = {};
    for (const [key, palette] of zonePalettes) {
      if (key.endsWith("/")) layers[key.slice(0, -1)] = palette;
      else if (key.includes("/")) pieces[key] = palette;
      else zones[key] = palette;
    }
    const swatches = { ...pal, zones, pieces, layers, liningView };
    if (d.garment === "custom") fabric = makeCustomGarment(garment, d, swatches, pattern, modelBody(d));
    else if (d.garment === "dress") fabric = makeDress(garment, d, swatches, pattern, modelBody(d));
    else if (d.upperBody) fabric = makeShirt(garment, d, swatches, pattern);
    else if (d.garment === "trousers")
      fabric = makeTrousers(garment, d, swatches, pattern);
    else fabric = makeSkirt(garment, d, swatches, settled, pattern);
    if (!fabric.tailored && !["dress","custom"].includes(d.garment)) makeFasteners(garment, d, swatches, fabric, pattern);
    if (prints.size) garment.traverse(obj => {
      if (obj.isMesh && obj.material.map?.channel === 1)
        metricFabricUV(obj.geometry, pattern?.finishedHip ?? d.hip, d.length);
    });
    shapeMap = shapeSurfaces(garment,pattern);
    shapeMap.apply(d.s.shapeEdits, mode === "shape" ? shapePoint : null);
    rebuildGuide();
    paint();
  }
  function setShapePoint(value) {
    if (!value || preferredPoint?.pieceId !== value.pieceId ||
        Math.hypot(value.u-preferredPoint.u,value.v-preferredPoint.v) > .001) {
      preferredShape = null;
      preferredPoint = null;
    }
    shapePoint = value;
    if (mode !== "shape") return;
    shapeMap?.apply(d.s.shapeEdits,shapePoint);
    rebuildGuide();
    paint();
  }
  function updateFabrics(project) {
    const zones = project.settings?.fabricZones ?? {};
    const assignments = new Map([[null, project]]);
    for (const key of Object.keys(zones))
      assignments.set(key, fabricProject(project, key));
    const layers = new Set(Object.keys(project.settings?.materialFabrics ?? {}));
    if (["waistcoat", "jacket"].includes(d.garment) || ["strappy-dress", "strapless-dress"].includes(d.patternId))
      layers.add("lining");
    if (d.garment === "jacket") layers.add("specialty");
    for (const material of layers)
      assignments.set(material + "/", pieceFabricProject(project, "", material));
    for (const key of Object.keys(project.settings?.pieceFabrics ?? {})) {
      const [material, id] = key.split("/");
      assignments.set(key, pieceFabricProject(project, id, material));
    }
    const used = new Set();
    const materials = ["fabric", "belt", "pocket", "lapel", "thread", "seam", "lining"];
    for (const [zone, local] of zonePalettes) {
      if (assignments.has(zone)) continue;
      materials.forEach(key => local[key].dispose());
      zonePalettes.delete(zone);
    }
    for (const [zone, piece] of assignments) {
      const choice = selectedFabric(piece);
      const colour = garmentColor(piece.settings ?? {});
      const kind = choice.kind;
      const printed = motif(kind);
      let local = zone ? zonePalettes.get(zone) : pal;
      if (!local) {
        local = { ...pal };
        materials.forEach(key => { local[key] = pal[key].clone(); });
        zonePalettes.set(zone, local);
      }
      let map;
      if (printed) {
        const key = JSON.stringify([kind, kind === "photo" ? choice.sampleId : colour, choice.widthCm, choice.angle]);
        used.add(key);
        if (!prints.has(key)) {
          const texture = motifTexture(choice, colour, paint);
          texture.repeat.set(1 / choice.widthCm, 1 / choice.widthCm);
          texture.rotation = THREE.MathUtils.degToRad(choice.angle);
          prints.set(key, texture);
        }
        map = prints.get(key);
      } else {
        if (!fabrics.has(kind)) fabrics.set(kind, weave(kind));
        map = fabrics.get(kind);
      }
      const c = new THREE.Color(kind === "photo" ? choice.averageColor || colour : colour);
      if (!printed && kind !== "canvas" && kind !== "satin") {
        const brightness = Math.max(c.r, c.g, c.b);
        c.multiplyScalar(1 + (kind === "denim" ? .7 : .46) * (1 - brightness));
      }
      for (const name of ["fabric", "belt", "pocket", "lapel", ...(zone?.startsWith("lining/") ? ["lining"] : [])]) {
        local[name].roughness = kind === "satin" ? .32 : .84;
        if (local[name].map === map) continue;
        local[name].map = map;
        local[name].needsUpdate = true;
      }
      local.seam.color.copy(c).multiplyScalar(.61);
      local.thread.color.copy(c).lerp(new THREE.Color("#e6b090"), .25);
      if (zone?.startsWith("lining/")) local.lining.color.set(printed ? 0xffffff : c);
      else local.lining.color.set(printed ? colour : c).multiplyScalar(.58);
      local.fabric.color.set(printed ? 0xffffff : c);
      local.belt.color.copy(local.fabric.color).multiplyScalar(.91);
      local.pocket.color.copy(local.fabric.color).multiplyScalar(printed ? .98 : kind === "canvas" ? 1.035 : 1.105);
      local.lapel.color.copy(local.fabric.color).multiplyScalar(printed ? 1 : 1.12);
    }
    for (const [key, texture] of prints) {
      if (used.has(key)) continue;
      texture.dispose();
      prints.delete(key);
    }
  }
  function update(next = {}) {
    const key = JSON.stringify([
      next.garment,
      next.patternId,
      next.profile,
      next.measures,
      next.settings,
    ]);
    if (signature === key) return;
    signature = key;
    data = next;
    const geometry = drapeGeometryKey(next);
    if (geometry !== geometryKey || !d) {
      d = dimensions(next);
      pattern = null;
      settledMesh = null;
      geometryKey = geometry;
    } else d.s = next.settings ?? {};
    canvas.setAttribute(
      "aria-label",
      "Mannequin en trois dimensions, " +
        {
          skirt: "jupe",
          dress: "robe",
          custom: "patron libre",
          shirt: "chemise",
          trousers: "pantalon",
          waistcoat: "gilet",
          jacket: "veste de costume",
        }[d.garment] +
        ". Glisser pour tourner. Utiliser les flèches pour changer de vue.",
    );
    if (d.garment !== "skirt" && mode === "cut") setMode("orbit");
    if (!pal) pal = palette(cloth, d.s);
    updateFabrics(next);
    const nextForm = JSON.stringify([
      d.profile,
      d.garment,
      bodiceOnly(),
      d.chest,
      d.neck,
      d.shoulder,
      d.shoulderSlope,
      d.waistToArmpit,
      d.top,
      d.rise,
      d.thigh,
      d.height,
      d.waist,
      d.hip,
      d.hipDepth,
      d.floor,
      d.length,
    ]);
    if (formKey !== nextForm) {
      release(form);
      makeTailorsForm(form, d, pal, bodiceOnly());
      formKey = nextForm;
    }
    rebuildGarment();
    ground.position.set(1, d.floor + 0.025, 0);
    ground.scale.set(d.height * 0.53, d.height * 0.32, 1);
    frustum = (d.top + 5 - d.floor) * 1.115;
    if (!previousHeight) chooseView("iso");
    else {
      const newY = framingCenter(),
        dy = newY - controls.target.y;
      controls.target.y = newY;
      camera.position.y += dy;
      controls.update();
    }
    previousHeight = d.height;
    resize();
  }
  function setDrape(data) {
    const next = data?.mesh ?? data;
    if (!d || d.garment !== "skirt" || next === settledMesh) return;
    settledMesh = next;
    rebuildGarment();
  }
  function setPattern(draft) {
    if (
      !d ||
      (draft && (draft.garment ?? "skirt") !== d.garment) ||
      (draft && d.garment !== "custom" && (draft.patternId ?? null) !== (d.patternId ?? null)) ||
      draft === pattern ||
      (draft?.revision && draft.revision === pattern?.revision)
    )
      return;
    pattern = draft;
    if (draft && d.garment === "custom") {
      rebuildGarment();
      const box = new THREE.Box3().setFromObject(garment);
      d.frameTop = Math.max(d.top,box.max.y);
      d.floor = Math.min(-d.hipDepth-28,box.min.y-4);
      release(form);
      makeTailorsForm(form,d,pal);
      ground.position.y=d.floor+.025;
      frustum=(d.frameTop+5-d.floor)*1.115;
      const shift=framingCenter()-controls.target.y;
      controls.target.y+=shift;
      camera.position.y+=shift;
      controls.update();
      resize();
      return;
    }
    const previousLength = d.length;
    const previousFloor = d.floor;
    // Use the sewn panel length and waistband from the pattern. A taller
    // waistband changes the origin of all trouser pocket and yoke placements.
    if (
      draft &&
      (d.garment === "trousers" ||
        d.garment === "waistcoat" ||
        d.garment === "jacket")
    ) {
      d.beltHeight = cm(
        draft.waistbandHeight ?? draft.style?.waistbandHeight,
        d.beltHeight,
      );
      d.length = cm(draft.bodyLength ?? draft.length, d.length);
    } else if (!draft) d = dimensions(data);
    // The post must still meet a short waistcoat, and the cuffs of a long
    // jacket must fit in frame after the actual traced length arrives.
    if (d.upperBody && Math.abs(previousLength - d.length) > 0.01) {
      d.floor = Math.min(
        -d.height * 0.38,
        d.top * 0.88 - Math.max(d.armLength, d.length) - 12,
      );
      release(form);
      makeTailorsForm(form, d, pal, bodiceOnly());
      formKey = "";
      if (d.floor !== previousFloor) {
        ground.position.y = d.floor + 0.025;
        frustum = (d.top + 5 - d.floor) * 1.115;
        const shift = (d.floor - previousFloor) / 2;
        controls.target.y += shift;
        camera.position.y += shift;
        controls.update();
        resize();
      }
    }
    rebuildGarment();
  }
  function setMode(value, panel) {
    const next =
      value === "shape" ||
      value === "edit" ||
      value === "place-button" ||
      (value === "cut" && d?.garment === "skirt")
        ? value
        : "orbit";
    const panelName = panel ?? (currentView === "back" ? "back" : "front");
    if (next !== mode || (next === "cut" && panelName !== cutPanel)) {
      cutDepths = [];
      cutPress = null;
      drag = null;
    }
    buttonPlace = ["front", "back", "left", "right"].includes(panel)
      ? panel
      : "front";
    buttonPress = null;
    mode = next;
    if (next !== "shape") { shapePress = null; preferredShape = null; }
    shapeMap?.apply(d?.s.shapeEdits, next === "shape" ? shapePoint : null);
    cutPanel = panelName === "back" ? "back" : "front";
    controls.enableRotate = mode === "orbit" || mode === "place-button" || mode === "shape";
    canvas.style.cursor = mode === "orbit" ? "grab" : "crosshair";
    rebuildGuide();
    paint();
  }
  function cast(e) {
    const b = canvas.getBoundingClientRect();
    mouse.set(
      ((e.clientX - b.left) / b.width) * 2 - 1,
      (-(e.clientY - b.top) / b.height) * 2 + 1,
    );
    ray.setFromCamera(mouse, camera);
    garment.updateMatrixWorld(true);
  }
  function hit(e) {
    cast(e);
    const object = ray.intersectObjects(garment.children, false)[0];
    if (!object) return null;
    const depth = (fabric.top ?? 0) - object.point.y;
    if (d.upperBody) {
      if (depth < d.length * 0.48) return "waist";
      return depth < d.length * 0.79 ? "hip" : "length";
    }
    if (
      object.object.userData.zone === "waist" ||
      depth < Math.min(6, d.length * 0.12)
    )
      return "waist";
    return depth > Math.max(d.hipDepth + 1, d.length * 0.58) ? "length" : "hip";
  }
  function pointerDown(e) {
    if (mode === "shape") {
      if (!e.isPrimary || e.button !== 0 || !shapeMap) return;
      cast(e);
      const screen = marker?.position.clone().project(camera);
      const onHandle = screen && Math.hypot((mouse.x-screen.x)*w/2,(mouse.y-screen.y)*h/2)<12;
      const loc = onHandle ? shapeMap.locate(shapePoint,camera,preferredShape) : shapeMap.pick(ray);
      if (!loc) return;
      if (!onHandle) {
        const blocker = ray.intersectObject(form,true)[0];
        if (blocker && blocker.distance + .12 < ray.ray.origin.distanceTo(loc.p)) return;
      }
      e.stopImmediatePropagation();
      const {pieceId,u,v} = onHandle ? shapePoint : loc;
      shapePress = {id:e.pointerId,x:e.clientX,y:e.clientY,loc,pieceId,u,v};
      if (onShapePick?.({pieceId,u,v}) === false) {shapePress = null; return;}
      preferredShape = loc.p.clone();
      preferredPoint = {pieceId,u,v};
      canvas.setPointerCapture?.(e.pointerId);
      return;
    }
    if (mode === "place-button") {
      buttonPress =
        e.isPrimary && e.button === 0
          ? { id: e.pointerId, x: e.clientX, y: e.clientY }
          : null;
      return;
    }
    if (mode === "cut") {
      if (!e.isPrimary || e.button !== 0) {
        cutPress = null;
        return;
      }
      cutPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    if (mode !== "edit") return;
    if (!e.isPrimary) {
      drag = null;
      return;
    }
    const key = hit(e);
    if (!key) return;
    selection = key;
    onSelect?.(key);
    rebuildGuide();
    paint();
    drag = { id: e.pointerId, key, x: e.clientX, y: e.clientY, total: 0 };
    canvas.setPointerCapture?.(e.pointerId);
  }
  function shapeDelta(e,phase) {
    const press = shapePress;
    if (press?.id !== e.pointerId) return false;
    const x=e.clientX-press.x, y=e.clientY-press.y;
    if (Math.hypot(x,y)>2) press.moved=true;
    if (press.moved || phase === "cancel") {
      onShapeDrag?.({pieceId:press.pieceId,u:press.u,v:press.v, ...paperDrag(press.loc,camera,w,h,x,y),phase});
    }
    if (phase !== "preview") shapePress = null;
    return true;
  }
  function pointerMove(e) {
    if (shapeDelta(e,"preview")) return;
    if (
      buttonPress?.id === e.pointerId &&
      Math.hypot(e.clientX - buttonPress.x, e.clientY - buttonPress.y) > 6
    )
      buttonPress = null;
    if (!drag || e.pointerId !== drag.id) return;
    const pixels =
      drag.key === "length" ? e.clientY - drag.y : e.clientX - drag.x;
    const factor =
      (camera.top - camera.bottom) / (Math.max(1, h) * camera.zoom);
    const total =
      Math.round(pixels * factor * (drag.key === "length" ? 1 : 2) * 2) / 2;
    if (total !== drag.total) {
      const delta = total - drag.total;
      drag.total = total;
      onEdit?.(drag.key, delta);
    }
  }
  function pointerUp(e) {
    if (shapeDelta(e,"commit")) return;
    if (mode === "place-button" && buttonPress?.id === e.pointerId) {
      const press = buttonPress;
      buttonPress = null;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) return;
      cast(e);
      const hit = ray.intersectObjects(fabric.panels, false)[0];
      if (hit?.uv) {
        const result = pickedButtonPoint(
          fabric,
          d,
          pattern,
          buttonPlace,
          hit,
          settledMesh,
        );
        if (result) onButtonPoint?.(result);
      }
      return;
    }
    if (drag?.id === e.pointerId) drag = null;
    if (mode !== "cut" || cutPress?.id !== e.pointerId) return;
    const press = cutPress;
    cutPress = null;
    if (
      Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7 ||
      cutDepths.length === 2
    )
      return;
    cast(e);
    const surfaceHit = ray.intersectObjects(fabric.panels, false)[0];
    if (!surfaceHit) return;
    // Recover the unrolled panel height even after gravity has shortened the drape.
    const v = surfaceHit.uv?.y;
    const depth =
      v == null
        ? -surfaceHit.point.y
        : (settledMesh?.uvs?.length ? v : 1 - v) * d.length;
    const value = Math.round(clamp(depth, 0, d.length) * 10) / 10;
    if (cutDepths.length)
      cutSide =
        Math.sign(surfaceHit.point.x || 1) * (cutPanel === "back" ? -1 : 1);
    cutDepths.push(value);
    rebuildGuide();
    paint();
    onCutPoint?.(value);
  }
  function pointerCancel(e) {
    if (shapeDelta(e,"cancel")) return;
    if (buttonPress?.id === e.pointerId) buttonPress = null;
    if (drag?.id === e.pointerId) drag = null;
    if (cutPress?.id === e.pointerId) cutPress = null;
  }
  function keyboard(e) {
    if (
      ![
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "+",
        "-",
        "Home",
      ].includes(e.key)
    )
      return;
    e.preventDefault();
    if (e.key === "Home") return reset();
    if (e.key === "+" || e.key === "ArrowUp") return zoom(1.1);
    if (e.key === "-" || e.key === "ArrowDown") return zoom(1 / 1.1);
    const offset = camera.position
      .clone()
      .sub(controls.target)
      .applyAxisAngle(Y, e.key === "ArrowLeft" ? 0.16 : -0.16);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    paint();
  }
  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    camera.zoom = clamp(
      camera.zoom * factor,
      controls.minZoom,
      controls.maxZoom,
    );
    camera.updateProjectionMatrix();
    paint();
  }
  function reset() {
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    chooseView("iso");
    resize();
  }
  function getAnchors() {
    if (!fabric || !d || !w || !h) return {};
    camera.updateMatrixWorld(true);
    const result = {};
    for (const name of ["waist", "hip", "hem"]) {
      const t = anchorDepth(name);
      let right = -Infinity,
        yy = 0;
      for (let i = 0; i < 50; i++) {
        const p = fabric.at((TAU * i) / 50, t).project(camera);
        if (p.x > right) {
          right = p.x;
          yy = p.y;
        }
      }
      result[name] = { x: (1 + right) * w * 0.5, y: (1 - yy) * h * 0.5 };
    }
    return result;
  }
  canvas.addEventListener("pointerdown", pointerDown, true);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("keydown", keyboard);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  update({});
  setMode("orbit");
  return {
    update,
    setDrape,
    captureDrapes(meshes) {
      const previous = settledMesh;
      try {
        return meshes.map(mesh => {
          setDrape(mesh);
          renderer.render(scene, camera);
          return canvas.toDataURL("image/png");
        });
      } finally {
        setDrape(previous);
        paint();
      }
    },
    setPattern,
    setShapePoint,
    setMode,
    setView: chooseView,
    setLiningView(visible) {
      if (liningView === !!visible) return;
      const wasBodice = bodiceOnly();
      liningView = !!visible;
      if (wasBodice !== bodiceOnly()) {
        release(form);
        makeTailorsForm(form, d, pal, bodiceOnly());
        formKey = "";
        const dy = framingCenter() - controls.target.y;
        controls.target.y += dy;
        camera.position.y += dy;
        controls.update();
        resize();
      }
      rebuildGarment();
    },
    zoom,
    reset,
    getAnchors,
    setSelection(key) {
      selection = key === "hem" ? "length" : key;
      rebuildGuide();
      paint();
    },
    setGuides(visible) {
      guide.visible = !!visible;
      paint();
    },
    dispose() {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      canvas.removeEventListener("pointerdown", pointerDown, true);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("keydown", keyboard);
      release(form);
      release(garment);
      release(guide);
      Object.values(pal).forEach((m) => m.dispose());
      ground.geometry.dispose();
      groundMaterial.dispose();
      for (const local of zonePalettes.values())
        for (const key of ["fabric", "belt", "pocket", "lapel", "thread", "seam", "lining"]) local[key].dispose();
      prints.forEach(texture => texture.dispose());
      fabrics.forEach((texture) => texture.dispose());
      shadowMap.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
