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

// Convert a length on the flat bodice into its vertical station on the body.
// Below the waist the fabric hangs freely. Retain the inverse for picking a
// point on the worn garment and returning to the same point on the pattern.
export function bodiceHeights(d, waistDepth = d.top * .9) {
  const top = d.top * .9, under = clamp(d.waistToArmpit ?? top * .45, .5, top - .5);
  const neckY = d.neckBase ?? top, underY = clamp(d.underarmY ?? under, .5, neckY - .5);
  function project(y, a, b, c, e) {
    if (y < 0) return y;
    if (y <= a) return y * c / a;
    if (y <= b) return c + (y-a) * (e-c) / (b-a);
    return e + y-b;
  }
  // The waist mark on the paper can differ from the HPS-to-waist tape
  // (notably for a shaped waistcoat). Register it on the mannequin's waist.
  return {
    yAtDepth(depth) {
      if (depth >= waistDepth) return waistDepth - depth;
      return project(top * (1-depth/waistDepth), under, top, underY, neckY);
    },
    depthAtY(y) {
      if (y <= 0) return waistDepth - y;
      return waistDepth * (1-project(y, underY, neckY, under, top)/top);
    },
  };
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

// A gabarit can be cut in several materials. A handed trouser template
// inherits a saved assignment from its original paired template.
export function piecePalette(pal, pieceId, fallbackZone, material = "fabric") {
  const [source] = pieceId.split(":");
  return pal.pieces?.[material + "/" + pieceId] ?? pal.pieces?.[material + "/" + source]
    ?? (material === "fabric" ? pal.zones?.[fallbackZone] : pal.layers?.[material]) ?? pal;
}

// A diagonal seam can cross a grid triangle. Clip both cloth panels along
// exactly the same interpolated edge, keeping the sewn surface and its UVs.
export function splitAlongSeam(geometry, signedDistance, preserveMountEdges = false) {
  const attributes = Object.entries(geometry.attributes);
  const distance = Array.from({ length: geometry.getAttribute("position").count }, (_, i) => signedDistance(i));
  const triangles = geometry.index.array;
  return [-1, 1].map(side => {
    const out = new THREE.BufferGeometry();
    const columns = Object.fromEntries(attributes.map(([name]) => [name, []]));
    const indices = [], vertices = new Map(), cutEdges = [];
    function vertex(a, b = a) {
      if (distance[a] === 0) b = a;
      else if (distance[b] === 0) a = b;
      if (a > b) [a,b] = [b,a];
      const key = a + ":" + b;
      if (vertices.has(key)) return vertices.get(key);
      const t = a === b ? 0 : distance[a] / (distance[a] - distance[b]);
      const id = vertices.size;
      vertices.set(key, id);
      if (preserveMountEdges && a !== b) {
        const pos = geometry.attributes.position;
        cutEdges.push({vertex: id, t, start: new THREE.Vector3().fromBufferAttribute(pos, a),
          end: new THREE.Vector3().fromBufferAttribute(pos, b)});
      }
      for (const [name, attr] of attributes) {
        const dest = columns[name];
        for (let c = 0; c < attr.itemSize; c++) {
          const from = attr.array[a * attr.itemSize + c];
          dest.push(from + t * (attr.array[b * attr.itemSize + c] - from));
        }
      }
      return id;
    }
    for (let i = 0; i < triangles.length; i += 3) {
      const poly = [];
      for (let j = 0; j < 3; j++) {
        const a = triangles[i + j], b = triangles[i + (j + 1) % 3];
        if (side * distance[a] >= 0) poly.push(vertex(a));
        if (distance[a] * distance[b] < 0) poly.push(vertex(a, b));
      }
      for (let j = 2; j < poly.length; j++) indices.push(poly[0], poly[j-1], poly[j]);
    }
    for (const [name, attr] of attributes)
      out.setAttribute(name, new THREE.Float32BufferAttribute(columns[name], attr.itemSize));
    out.setIndex(indices);
    if (cutEdges.length) out.userData.mountEdges = cutEdges;
    return out;
  });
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
