// Derived from the CC0 Blender Studio Human Base Meshes bundle v1.4.1:
// https://www.blender.org/download/demo-files/#assets
// GEO-body_female_realistic / GEO-body_male_realistic, base cage in local
// coordinates (+Z up, -Y front). These are dimensionless contour offsets,
// not absolute coordinates or sizes. Each horizontal slice was intersected
// with its triangles, the two sides averaged and its best-fit ellipse removed.
// Width samples stop inside the arms; residuals taper to zero at the sides.
// A small symmetric depth adjustment retains the elliptical tape perimeter.
//
// Rows advance by 1/4 of a landmark interval: hip -1, waist 0, underarm 1,
// base of neck 2. Source landmarks (hip, waist, underarm, neck), metres:
// female (.844, 1.053, 1.207, 1.393), male (.852, 1.050, 1.209, 1.430).
// Columns are sagittal offsets in thousandths of section half-depth at
// angles 0°, 15°, ... 90° from centre front, then from centre back.
const sections = {
  femme: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [-168, -172, -103, 9, 73, 37, 0, 246, 61, -8, -11, 48, 43, 0],
    [-117, -119, -79, 8, 66, 31, 0, 180, 53, -33, -28, 47, 37, 0],
    [-23, -36, -55, 1, 38, 12, 0, 86, 50, -4, -37, -21, 1, 0],
    [-42, -4, -26, -13, 14, 11, 0, 90, 45, 13, -28, -43, -14, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [-13, 6, 1, -35, -40, -13, 0, 131, 49, -12, -33, -40, -14, 0],
    [-53, -21, -25, -33, -35, -33, 0, 212, 104, 24, -46, -101, -50, 0],
    [-371, -277, -107, 37, 118, 52, 0, 310, 222, 122, 8, -73, -32, 0],
    [-421, -268, -111, 25, 94, 40, 0, 349, 259, 142, 20, -90, -50, 0],
    [-162, -101, -40, -18, -15, 11, 0, 280, 190, 80, -33, -149, -59, 0],
    [-62, -62, -66, -68, -1, 46, 0, 238, 174, 47, -36, -135, -57, 0],
    [23, 15, -31, -58, 4, 19, 0, 56, 19, -10, -3, -12, -12, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  homme: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [-85, -114, -99, -16, 47, 34, 0, 177, 6, -38, -4, 98, 54, 0],
    [-38, -76, -82, -29, 26, 22, 0, 170, 22, -43, -16, 52, 33, 0],
    [49, 11, -48, -57, -32, -9, 0, 125, 70, -5, -46, -51, -16, 0],
    [17, 11, -36, -29, -8, -6, 0, 76, 43, 16, -30, -49, -17, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [-25, -11, -9, -25, -29, -11, 0, 147, 66, 0, -38, -59, -22, 0],
    [-52, -20, -21, -50, -79, -45, 0, 260, 128, 22, -50, -103, -49, 0],
    [-73, -44, -14, -36, -97, -68, 0, 287, 151, 38, -57, -114, -59, 0],
    [-273, -133, -36, 23, -97, -84, 0, 360, 229, 92, -23, -104, -54, 0],
    [-289, -191, -101, -19, 29, 28, 0, 390, 275, 113, -31, -126, -52, 0],
    [-268, -201, -119, -39, 73, 49, 0, 359, 219, 96, 2, -114, -49, 0],
    [-23, -32, -55, -5, 42, 16, 0, 58, -3, -29, -4, 35, 20, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
};

function tangent(before, after) {
  return before * after > 0 ? 2 * before * after / (before + after) : 0;
}

function cubic(before, lo, hi, after, t) {
  const change = hi - lo;
  return lo + t * t * (3 - 2 * t) * change + t * (1 - t) *
    ((1 - t) * tangent(lo - before, change) - t * tangent(change, after - hi));
}

export function adultTorsoRelief(d, sinTheta, cosTheta, y, halfDepth) {
  const rows = sections[d.profile];
  const neckBase = .9 * d.top;
  if (!rows || y <= -1.25 * d.hipDepth || y >= neckBase || y === 0) return 0;
  const underarm = Math.min(d.waistToArmpit, neckBase - 1);
  const level = y < 0 ? y / d.hipDepth : y <= underarm ? y / underarm
    : 1 + (y - underarm) / (neckBase - underarm);
  const r = (level + 1.25) * 4;
  const i = Math.min(rows.length - 2, Math.floor(r));
  const a = Math.atan2(Math.abs(sinTheta), Math.abs(cosTheta)) * 12 / Math.PI;
  const k = Math.min(5, Math.floor(a)), col = cosTheta < 0 ? 7 : 0;
  function sample(row) {
    return cubic(row[col + Math.max(0, k - 1)], row[col + k], row[col + k + 1],
      row[col + Math.min(6, k + 2)], a - k);
  }
  return halfDepth * .001 * cubic(sample(rows[Math.max(i - 1, 0)]), sample(rows[i]),
    sample(rows[i + 1]), sample(rows[Math.min(i + 2, rows.length - 1)]), r - i);
}
