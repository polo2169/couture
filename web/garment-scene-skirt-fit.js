import { MathUtils } from "three";
import { cm, ellipse, smooth, TAU } from "./garment-scene-geometry.js";
import { mannequinTapeContour } from "./mannequin-fit.js";

// A skirt spans both buttocks. Its back hangs from the fullest part of the
// seat, whereas fitting every vertex directly against the skin pulls fabric
// into the cleft and back underneath each buttock.
function radiusAt(contour, dx, dz) {
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i], b = contour[(i + 1) % contour.length];
    const ex = b.x - a.x, ez = b.z - a.z, cross = dx * ez - dz * ex;
    if (Math.abs(cross) < 1e-8) continue;
    const t = (a.x * dz - a.z * dx) / cross;
    const r = (a.x * ez - a.z * ex) / cross;
    if (t >= -1e-7 && t <= 1 + 1e-7 && r > 0) return r;
  }
  return 0;
}

export function mountSkirt(d, draft, geometry) {
  const seamDepth = d.beltHeight;
  const hipDepth = draft?.hipY ?? Math.max(3, d.hipDepth - seamDepth);
  const bodyHip = -geometry.userData.measurementLevels.hip;
  const sectors = 72;
  const finishedWaist = draft?.finishedWaist ?? d.waist + cm(d.s.ease, 4);
  const finishedHip = draft?.finishedHip ?? d.hip + cm(d.s.hipEase, 4);
  const directions = Array.from({length: sectors}, (_, i) =>
    [Math.sin(i * TAU / sectors), Math.cos(i * TAU / sectors)]);
  const rings = [];
  // Use the tape hulls of the fitted body. The last rows include the lower
  // seat on figures whose maximum back projection is below the hip tape.
  for (let depth = 0; depth <= Math.ceil(bodyHip * 1.35) + 2; depth += 2) {
    const contour = mannequinTapeContour(geometry, -depth);
    const radii = directions.map(([dx, dz], i) => {
      const skin = radiusAt(contour, dx, dz);
      return depth >= bodyHip * .70 ? Math.max(skin, rings.at(-1)?.radii[i] ?? skin) : skin;
    });
    const perimeter = radii.reduce((sum, r, i) => {
      const j = (i + 1) % sectors;
      return sum + Math.hypot(r * directions[i][0] - radii[j] * directions[j][0],
        r * directions[i][1] - radii[j] * directions[j][1]);
    }, 0);
    rings.push({radii, perimeter});
  }
  const [wx, wz] = ellipse(finishedWaist, 1.4), [hx, hz] = ellipse(finishedHip, 1.48);
  return point => {
    const panelDepth = -point.y;
    point.y -= seamDepth;
    const row = MathUtils.clamp(-point.y / 2, 0, rings.length - 1);
    const lo = Math.floor(row), hi = Math.min(lo + 1, rings.length - 1);
    const hip = smooth(panelDepth / hipDepth);
    const rx = MathUtils.lerp(wx, hx, hip), rz = MathUtils.lerp(wz, hz, hip);
    const x = point.x, z = point.z + .3 * hip, r = Math.hypot(x, z);
    if (r < 1e-5) return point;
    const dx = x / r, dz = z / r;
    const sector = MathUtils.euclideanModulo(Math.atan2(dx, dz) * sectors / TAU, sectors);
    const i = Math.floor(sector), j = (i + 1) % sectors;
    const from = MathUtils.lerp(rings[lo].radii[i], rings[lo].radii[j], sector - i);
    const to = MathUtils.lerp(rings[hi].radii[i], rings[hi].radii[j], sector - i);
    const bodyRadius = MathUtils.lerp(from, to, row - lo);
    const perimeter = MathUtils.lerp(rings[lo].perimeter, rings[hi].perimeter, row - lo);
    const ease = Math.max(.40, (MathUtils.lerp(finishedWaist, finishedHip, hip) - perimeter) / TAU);
    const neutralRadius = 1 / Math.hypot(dx / rx, dz / rz);
    // Transfer the ease, flare and folds from the sewn panel to its support.
    // The hem retains the cut of the pattern after it has cleared the seat.
    const worn = bodyRadius + ease + (r - neutralRadius);
    return point.set(worn * dx, point.y, worn * dz);
  };
}
