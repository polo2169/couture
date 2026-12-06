import { MathUtils } from "three";
import { clamp, smooth } from "./garment-scene-geometry.js";

// A horizontal cut across the stitching line includes the fork extension.
// Centre back is not at x=0 along the whole length of a paper panel.
export function flatSpan(outline, depth) {
  let inner = Infinity, outer = -Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (a[1] === b[1] || depth < Math.min(a[1], b[1]) || depth > Math.max(a[1], b[1])) continue;
    const x = MathUtils.lerp(a[0], b[0], (depth - a[1]) / (b[1] - a[1]));
    inner = Math.min(inner, x);
    outer = Math.max(outer, x);
  }
  return [inner, outer];
}

function interpolate(values, f) {
  const scaled = clamp(f, 0, 1) * (values.length - 1);
  const i = Math.min(Math.floor(scaled), values.length - 2);
  return MathUtils.lerp(values[i], values[i + 1], scaled - i);
}

// Return the position along a monotone section at this distance or X coordinate.
function fraction(values, value) {
  let i = 1;
  while (i < values.length - 1 && values[i] < value) i++;
  const t = clamp((value - values[i - 1]) / Math.max(.00001, values[i] - values[i - 1]), 0, 1);
  return (i - 1 + t) / (values.length - 1);
}

export function trouserPanelProjection(panels, body, length, hipDepth) {
  if (!panels?.length) return null;
  const outlines = Object.fromEntries(panels.map(p => [p.id, p.seam]));
  const rows = new Map();
  const segments = 40;

  // Positive offsets on the flat pattern go towards the wearer's right.
  function curve(back, sign, depth, f) {
    if (depth >= body.fork) {
      const b = Math.PI * (1.5 + (back ? -f : f));
      return body.leg(-sign, b, depth / length);
    }
    const a = (back ? Math.PI : 0) + (back ? sign : -sign) * f * Math.PI / 2;
    return body.atDepth(a, depth);
  }

  function rowAt(face, depth) {
    const key = face + ":" + depth.toFixed(4);
    if (rows.has(key)) return rows.get(key);
    const back = face === "back";
    const [inner, outer] = flatSpan(outlines[face], clamp(depth, .001, length - .001));
    const arc = [0], xs = [];
    let previous = curve(back, 1, depth, 0);
    xs.push(Math.abs(previous.x));
    for (let i = 1; i <= segments; i++) {
      const next = curve(back, 1, depth, i / segments);
      arc.push(arc[i - 1] + previous.distanceTo(next));
      xs.push(Math.abs(next.x));
      previous = next;
    }
    const row = { inner, outer, arc, xs };
    rows.set(key, row);
    return row;
  }

  function byArc(row, x) {
    return fraction(row.arc, (x - row.inner) / (row.outer - row.inner) * row.arc[segments]);
  }

  // Register the vertical grain between the hip and thigh on both panels.
  // Mapping each row by arc alone makes stripes and upright pocket edges
  // zigzag where the crotch extension unfolds.
  const seatLevel = hipDepth * .80;
  const thighLevel = body.fork + Math.min(8, (length - body.fork) * .12);
  function angleAt(face, depth, row, x) {
    const f = byArc(row, x);
    if (depth <= seatLevel || depth >= thighLevel) return f;
    const top = rowAt(face, seatLevel), bottom = rowAt(face, thighLevel);
    const target = MathUtils.lerp(interpolate(top.xs, byArc(top, x)), interpolate(bottom.xs, byArc(bottom, x)), smooth((depth - seatLevel) / (thighLevel - seatLevel)));
    // Preserve side seam and centre seam registrations and their notches.
    const seamDistance = Math.min(x - row.inner, row.outer - x);
    return MathUtils.lerp(f, fraction(row.xs, target), smooth(seamDistance / 4));
  }

  const project = (face, sign, x, depth, lift = 0) => {
    const back = face === "back";
    const f = angleAt(face, depth, rowAt(face, depth), x);
    const at = curve(back, sign, depth, f);
    if (!lift) return at;
    const across = curve(back, sign, depth, Math.min(1, f + .006))
      .sub(curve(back, sign, depth, Math.max(0, f - .006)));
    const down = curve(back, sign, depth + .10, f).sub(curve(back, sign, depth - .10, f));
    const normal = across.cross(down).normalize().multiplyScalar(back ? -sign : sign);
    return at.addScaledVector(normal, lift);
  };
  // Invert the same pattern registration for the photograph or printed grain.
  // Each cut panel starts a new texture at its seam, as it does on the cloth.
  project.flatX = (face, depth, f) => {
    const row = rowAt(face, depth);
    if (depth <= seatLevel || depth >= thighLevel)
      return MathUtils.lerp(row.inner, row.outer, interpolate(row.arc, f) / row.arc[segments]);
    let lo = row.inner, hi = row.outer;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (angleAt(face, depth, row, mid) < f) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return project;
}
