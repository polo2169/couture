// Correspondence between a sewn surface and its original flat seam, in cm.
// Keep these coordinates independent of the UVs used to orient a fabric print.
import { BufferAttribute, MathUtils } from "three";

const { lerp, clamp } = MathUtils;

export function paperSheet(draft, id) {
  const piece = draft?.pieces?.find(p => p.id === id);
  const seam = piece?.editSeam ?? piece?.seam;
  if (!seam?.length) return null;
  const xs = seam.map(p => p[0]), ys = seam.map(p => p[1]);
  const [left, top, right, bottom] = piece.editBounds ??
    [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const slices = [new Map(), new Map()];
  // At an extremum both ends of a slice may be the same vertex.
  function span(value, axis) {
    const cached = slices[axis].get(value);
    if (cached) return cached;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < seam.length; i++) {
      const a = seam[i], b = seam[(i + 1) % seam.length];
      if (value < Math.min(a[axis], b[axis]) - 1e-7 || value > Math.max(a[axis], b[axis]) + 1e-7) continue;
      const delta = b[axis] - a[axis];
      if (Math.abs(delta) < 1e-8) {
        lo = Math.min(lo, a[1-axis], b[1-axis]);
        hi = Math.max(hi, a[1-axis], b[1-axis]);
      } else {
        const hit = lerp(a[1-axis], b[1-axis], clamp((value - a[axis]) / delta, 0, 1));
        lo = Math.min(lo, hit);
        hi = Math.max(hi, hit);
      }
    }
    const pair = lo <= hi ? [lo, hi] : axis === 0 ? [top, bottom] : [left, right];
    slices[axis].set(value, pair);
    return pair;
  }
  function row(fraction, depth) {
    const y = clamp(depth, top, bottom);
    const [lo, hi] = span(y, 1);
    return [lerp(lo, hi, clamp(fraction, 0, 1)), y];
  }
  function column(fraction, height) {
    const x = lerp(left, right, clamp(fraction, 0, 1));
    const [lo, hi] = span(x, 0);
    return [x, lerp(lo, hi, clamp(height, 0, 1))];
  }
  function onRow(x, depth) {
    const y = clamp(depth, top, bottom);
    const [lo, hi] = span(y, 1);
    return [clamp(x, lo, hi), y];
  }
  return {left, top, right, bottom, row, column, onRow};
}

export function bindPaper(mesh, id, sheet, mapping) {
  mesh.userData.patternPiece = id;
  if (sheet) {
    const uv = mesh.geometry.getAttribute("uv");
    const xy = new Float32Array(2 * uv.count);
    for (let i = 0; i < uv.count; i++) {
      const pos = mapping(uv.getX(i), uv.getY(i), sheet, i);
      xy[2*i] = pos[0];
      xy[2*i+1] = pos[1];
    }
    mesh.geometry.setAttribute("patternXY", new BufferAttribute(xy, 2));
  }
  return mesh;
}
