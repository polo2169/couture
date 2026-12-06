import { MathUtils, Vector3 } from "three";

const { clamp, lerp, smoothstep } = MathUtils;

// Horizontal sections of a pair of sewn quarters. Above the fork the two
// halves meet at centre front and centre back. The inner end of each oval
// passes through the centre line at the fork, then opens into a separate leg.
// This keeps the seat continuous around the hip and underneath the pockets.
export function trouserPelvis(d, fitting, forkY, draftWidth, waistEase, hipEase) {
  const lower = Math.floor(forkY - d.thigh * .44);
  const upper = Math.ceil(d.beltHeight + d.height * .025);
  const rows = [];
  const hipMargin = Math.max(.4, hipEase / (2 * Math.PI));
  const waistMargin = Math.max(.15, waistEase / (2 * Math.PI));
  function insideEdge(y, outer, legLimit) {
    const above = y - forkY;
    if (above <= 0) return Math.min(-above * .17, legLimit);
    const t = clamp(above / (d.height * .105), 0, 1);
    return -outer * lerp(t, smoothstep(t, 0, 1), .85);
  }
  for (let y = lower; y <= upper; y++) {
    const points = [];
    // The leg chart resolves the inside thigh. The trunk chart still
    // contains the continuous skin surface immediately above the saddle.
    for (const chart of [fitting.trunk, fitting.rightLeg]) {
      const row = chart?.get(y);
      if (!row) continue;
      for (let i = 0; i < row.skin.length; i++) {
        const radius = row.skin[i];
        if (!radius) continue;
        const angle = 2 * Math.PI * i / row.skin.length;
        points.push([Math.abs(row.x + radius * Math.sin(angle)), row.z + radius * Math.cos(angle)]);
      }
    }
    if (!points.length) return null;
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    const hip = smoothstep(-y, d.beltHeight, d.hipDepth);
    const ease = lerp(waistMargin, hipMargin, hip);
    const clearance = d.height * lerp(.0015, .0035, hip);
    const outer = Math.max(draftWidth(y), Math.max(...xs) + clearance + ease);
    const innerLimit = Math.max(0, Math.min(...xs) - clearance - ease);
    const inner = insideEdge(y, outer, innerLimit);
    const mid = (Math.max(...zs) + Math.min(...zs)) * .5;
    const center = (outer + inner) * .5, radius = (outer - inner) * .5;
    let front = 0, back = 0;
    for (const [x, z] of points) {
      const section = Math.sqrt(Math.max(.02, 1 - ((x - center) / radius) ** 2));
      front = Math.max(front, (z - mid) / section);
      back = Math.max(back, (mid - z) / section);
    }
    rows.push({outer, innerLimit, mid, front: front + clearance + ease, back: back + clearance + ease});
  }

  // Woven cloth spans small changes between slices. A short weighted average
  // removes one-row creases at the waist, and supports a longer fall from the
  // fullest part of the seat onto the back of the thigh.
  function average(i, key, span) {
    let sum = 0, weights = 0;
    for (let j = -span; j <= span; j++) {
      const w = span + 1 - Math.abs(j);
      sum += w * rows[clamp(i + j, 0, rows.length - 1)][key];
      weights += w;
    }
    return sum / weights;
  }
  const span = Math.max(2, Math.round(d.height * .029));
  const sections = rows.map((row, i) => {
    const rear = average(i, "back", span);
    return {
      outer: average(i, "outer", 3), innerLimit: row.innerLimit,
      mid: average(i, "mid", span), front: average(i, "front", span),
      back: Math.max(rear, average(Math.min(i + 2, rows.length - 1), "back", span) - .18),
    };
  });

  // The waistband follows the local waist section, including the hollow
  // at the small of the back. Its top edge is sampled at its own height.
  const waists = new Map();
  function waistRadius(y, angle) {
    if (!waists.has(y)) {
      const row = fitting.trunk.get(y)?.skin;
      if (!row) return 0;
      const n = row.length;
      waists.set(y, row.map((_, i) => {
        let sum = 0;
        for (let k = -4; k <= 4; k++) sum += (5 - Math.abs(k)) * row[(i + k + n) % n];
        return sum / 25;
      }));
    }
    const row = waists.get(y);
    const q = MathUtils.euclideanModulo(angle / (2 * Math.PI), 1) * row.length;
    const i = Math.floor(q);
    return lerp(row[i], row[(i + 1) % row.length], q - i);
  }

  return (side, u, y, lift, gather = 0) => {
    const v = clamp(y - lower, 0, sections.length - 1);
    const a = sections[Math.floor(v)], b = sections[Math.ceil(v)], f = v % 1;
    const outer = lerp(a.outer, b.outer, f);
    const inner = insideEdge(y, outer, lerp(a.innerLimit, b.innerLimit, f));
    const center = (outer + inner) * .5, radius = (outer - inner) * .5;
    const edge = Math.max(0, inner);
    // Sample by arc angle. The edge of the inner thigh has a vertical
    // tangent in a horizontal section, just like the outer seam.
    const start = inner >= 0 ? Math.PI : Math.acos(clamp(-center / radius, -1, 1));
    const angle = start * Math.abs(1 - 2 * u);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const x = u === 0 || u === 1 ? edge : center + radius * cos;
    const front = u < .5, sign = front ? 1 : -1;
    const depth = front ? lerp(a.front, b.front, f) : lerp(a.back, b.back, f);
    const mid = lerp(a.mid, b.mid, f);
    // Cloth hangs from the seat into the inner thigh. Support the underside
    // further back along the inseam and taper out before the side seam.
    const under = 1 - smoothstep(y - forkY, -d.height * .005, d.height * .078);
    const innerThigh = 1 - smoothstep(x - edge, 0, outer * .59);
    const saddle = -d.height * .020 * under * innerThigh * (front ? (1 - sin) ** 3 : 1);
    const fly = front ? under * innerThigh * sin * (1 - sin) * .55 : 0;
    const z = mid + saddle + sign * depth * (sin + fly);
    const nx = cos / radius, nz = sign * sin / depth;
    const normal = Math.hypot(nx, nz);
    // A sewn centre edge stays on the symmetry plane above the fork.
    const centerFade = inner >= 0 ? 1 : smoothstep(x, 0, 2);
    const offset = (lift + gather) / normal;
    const p = new Vector3(side * (x + offset * nx * centerFade), y, z + offset * nz);
    const waist = 1 - smoothstep(-y, d.beltHeight + d.height * .012, d.hipDepth * .70);
    if (waist > 0) {
      const row = Math.floor(y), angle = Math.atan2(p.x, p.z);
      const skin = lerp(waistRadius(row, angle), waistRadius(row + 1, angle), y - row);
      const r = Math.hypot(p.x, p.z);
      if (skin > 0 && r > 0) {
        const ratio = lerp(1, (skin + waistMargin + .28 + lift + gather) / r, waist);
        p.x *= ratio;
        p.z *= ratio;
      }
    }
    return p;
  };
}
