import { MathUtils, Vector3 } from "three";

const key = (x, y, z) => ((x + 192) * 384 + y + 192) * 384 + z + 192;
// Centred quadratic B-spline weights for samples on either side of a grid node.
export const splineWeights = t => [.5 * (.5 - t) ** 2, .75 - t*t, .5 * (.5 + t) ** 2];

// Woven panels bridge small hollows. Spread the measured contacts through a
// cage around the unmounted cloth, allowing a longer fall below each contact.
// Stitching, lining and interactive guides can then sample the same smooth map.
export function fabricSupport(panels, contact, d) {
  const spacing = d.height / 60;
  const samples = new Map(), field = new Map();
  const point = new Vector3(), fitted = new Vector3();

  for (const mesh of panels) {
    const positions = mesh.geometry.attributes.position;
    const arm = mesh.userData.mannequinRegion === "arm";
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      contact(fitted.copy(point), arm).sub(point);
      const x = Math.round(point.x / spacing);
      const y = Math.round(point.y / spacing);
      const z = Math.round(point.z / spacing);
      const id = key(x, y, z);
      let sample = samples.get(id);
      if (!sample) {
        sample = {x, y, z, delta: new Float32Array(6)};
        samples.set(id, sample);
      }
      const v = sample.delta;
      v[0] = Math.max(v[0], fitted.x);
      v[1] = Math.max(v[1], -fitted.x);
      v[2] = Math.max(v[2], fitted.y);
      v[3] = Math.max(v[3], -fitted.y);
      v[4] = Math.max(v[4], fitted.z);
      v[5] = Math.max(v[5], -fitted.z);
    }
  }

  for (const {x, y, z, delta} of samples.values()) {
    const peak = Math.max(...delta);
    if (peak < .01) continue;
    for (let dx = -3; dx <= 3; dx++) for (let dy = -4; dy <= 3; dy++) {
      const inPlane = .14 * dx*dx + (dy < 0 ? .07 : .12) * dy*dy;
      for (let dz = -3; dz <= 3; dz++) {
        const decay = spacing * (inPlane + .24 * dz*dz);
        if (peak <= decay) continue;
        const id = key(x + dx, y + dy, z + dz);
        let limits = field.get(id);
        if (!limits) {
          limits = new Float32Array(6);
          field.set(id, limits);
        }
        for (let k = 0; k < 6; k++) limits[k] = Math.max(limits[k], delta[k] - decay);
      }
    }
  }
  for (const [id, v] of field) field.set(id, [v[0]-v[1], v[2]-v[3], v[4]-v[5]]);

  return p => {
    // A continuous collar stand stays seated at the base of the neck while
    // the outer shoulder can rise to clear the deltoid.
    const nape = 1 - MathUtils.smoothstep(Math.abs(p.x), d.neck * .18, d.shoulder * .37);
    const crest = MathUtils.smoothstep(p.y, d.neckBase - d.height * .11, d.neckBase - d.height * .025);
    const shoulderWeight = 1 - .72 * nape * crest;
    const cap = MathUtils.smoothstep(p.y, d.underarmY - d.height * .055, d.underarmY + d.height * .05);
    // Separate side and depth projections carry the upper arm. Its contact
    // with the ribcage must not push the entire sleeve outwards.
    const radialWeight = shoulderWeight * (1 - .52 * cap);
    const u = p.x / spacing, v = p.y / spacing, w = p.z / spacing;
    const x = Math.round(u), y = Math.round(v), z = Math.round(w);
    const wx = splineWeights(u-x), wy = splineWeights(v-y), wz = splineWeights(w-z);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
      const delta = field.get(key(x+i-1, y+j-1, z+k-1));
      if (!delta) continue;
      const weight = wx[i] * wy[j] * wz[k];
      p.x += weight * delta[0] * radialWeight;
      p.y += weight * delta[1] * shoulderWeight;
      p.z += weight * delta[2] * radialWeight;
    }
    // The base of the neck lies a little behind the centre of the ribcage.
    p.z -= d.height * .007 * nape * crest;
    return p;
  };
}
