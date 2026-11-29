import * as THREE from "three";

export const TAU = Math.PI * 2;
export const Y = new THREE.Vector3(0, 1, 0);
export const point = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = THREE.MathUtils.clamp;
export const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const cm = (v, fallback) =>
  Number.isFinite(Number(v)) && v !== "" ? Number(v) : fallback;

export function formNeck(d, angle, y, lift = 0) {
  const radius = d.neck / TAU;
  return point(
    (radius + lift) * Math.sin(angle),
    y,
    (radius * 0.9 + lift) * Math.cos(angle) - 0.48,
  );
}

export function ellipse(circumference, ratio) {
  const h = ((ratio - 1) / (ratio + 1)) ** 2;
  const rz =
    circumference /
    (Math.PI * (ratio + 1) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))));
  return [ratio * rz, rz];
}

export function mesh(parent, geometry, material) {
  const obj = new THREE.Mesh(geometry, material);
  parent.add(obj);
  return obj;
}

export function surfaceMesh(fn, across, up) {
  const positions = [],
    uv = [],
    indexes = [];
  const stride = across + 1;
  for (let r = 0; r <= up; r++) {
    for (let c = 0; c <= across; c++) {
      const p = fn(c / across, r / up);
      positions.push(p.x, p.y, p.z);
      uv.push(c / across, r / up);
      if (r < up && c < across) {
        const a = r * stride + c;
        indexes.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.userData.fabricGrid = { across, up };
  g.setIndex(indexes);
  g.computeVertexNormals();
  // Close the smooth shading across the duplicated UV seam.
  const normals = g.getAttribute("normal");
  for (let r = 0; r <= up; r++) {
    const a = r * stride,
      b = a + across;
    // Open panel edges (armholes, collar, pockets) have distinct tangents.
    if (
      Math.abs(positions[3 * a] - positions[3 * b]) +
        Math.abs(positions[3 * a + 1] - positions[3 * b + 1]) +
        Math.abs(positions[3 * a + 2] - positions[3 * b + 2]) >
      0.00001
    )
      continue;
    const n = point(
      normals.getX(a) + normals.getX(b),
      normals.getY(a) + normals.getY(b),
      normals.getZ(a) + normals.getZ(b),
    ).normalize();
    normals.setXYZ(a, n.x, n.y, n.z);
    normals.setXYZ(b, n.x, n.y, n.z);
  }
  return g;
}

export function tube(
  parent,
  pts,
  radius,
  material,
  segments = pts.length * 2,
  sides = 5,
) {
  const curve = new THREE.CatmullRomCurve3(pts);
  return mesh(
    parent,
    new THREE.TubeGeometry(curve, Math.max(4, segments), radius, sides, false),
    material,
  );
}

export function sample(count, fn) {
  return Array.from({ length: count + 1 }, (_, i) => fn(i / count));
}
