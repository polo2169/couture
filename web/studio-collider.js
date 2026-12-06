import { Triangle, Vector3 } from "three";

// A static distance field in centimetres. The narrow band is sampled against
// the fitted triangles themselves, including the axilla and the shoulder crest.
// A falling panel can therefore rest on any upward-facing part of the skin.
export function avatarCollider(geometry, clearance = .48) {
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const cell = Math.max(.60, (bounds.max.y - bounds.min.y) / 132);
  const origin = bounds.min.clone().addScalar(-3 * cell);
  const nx = Math.ceil((bounds.max.x - origin.x) / cell) + 4;
  const ny = Math.ceil((bounds.max.y - origin.y) / cell) + 4;
  const nz = Math.ceil((bounds.max.z - origin.z) / cell) + 4;
  const stride = nx * ny, size = stride * nz;
  const field = new Float32Array(size).fill(Infinity);
  const sign = new Int8Array(size);
  const position = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
  const indices = geometry.getIndex();
  const tri = new Triangle(), probe = new Vector3(), closest = new Vector3(), outward = new Vector3();
  const bary = new Vector3(), na = new Vector3(), nb = new Vector3(), nc = new Vector3();
  const band = 1.5 * cell, maxSquared = band * band;

  for (let i = 0; i < (indices?.count ?? position.count); i += 3) {
    const a = indices ? indices.getX(i) : i;
    const b = indices ? indices.getX(i + 1) : i + 1;
    const c = indices ? indices.getX(i + 2) : i + 2;
    tri.a.fromBufferAttribute(position, a);
    tri.b.fromBufferAttribute(position, b);
    tri.c.fromBufferAttribute(position, c);
    if (tri.getArea() < .000001) continue;
    na.fromBufferAttribute(normals, a); nb.fromBufferAttribute(normals, b); nc.fromBufferAttribute(normals, c);
    const x0 = Math.ceil((Math.min(tri.a.x, tri.b.x, tri.c.x) - band - origin.x) / cell);
    const x1 = Math.floor((Math.max(tri.a.x, tri.b.x, tri.c.x) + band - origin.x) / cell);
    const y0 = Math.ceil((Math.min(tri.a.y, tri.b.y, tri.c.y) - band - origin.y) / cell);
    const y1 = Math.floor((Math.max(tri.a.y, tri.b.y, tri.c.y) + band - origin.y) / cell);
    const z0 = Math.ceil((Math.min(tri.a.z, tri.b.z, tri.c.z) - band - origin.z) / cell);
    const z1 = Math.floor((Math.max(tri.a.z, tri.b.z, tri.c.z) + band - origin.z) / cell);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const index = x + nx*y + stride*z;
      probe.set(origin.x + x*cell, origin.y + y*cell, origin.z + z*cell);
      tri.closestPointToPoint(probe, closest);
      const squared = probe.distanceToSquared(closest);
      if (squared >= field[index] || squared > maxSquared) continue;
      tri.getBarycoord(closest, bary);
      outward.copy(na).multiplyScalar(bary.x).addScaledVector(nb, bary.y).addScaledVector(nc, bary.z);
      field[index] = squared;
      sign[index] = probe.sub(closest).dot(outward) < 0 ? -1 : 1;
    }
  }

  for (let i = 0; i < size; i++) field[i] = Math.sqrt(field[i]);
  // Extend the narrow band into the interior for deeply displaced stitches.
  // Normal garment contact stays within the exact triangle samples.
  for (const dir of [1,-1]) {
    const end = dir === 1 ? size : -1;
    for (let i = dir === 1 ? 0 : size-1; i !== end; i += dir) {
      if (field[i] <= band) continue;
      const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / stride);
      let nearest = i;
      if ((dir === 1 ? x > 0 : x+1 < nx) && field[i-dir] < field[nearest]) nearest = i-dir;
      if ((dir === 1 ? y > 0 : y+1 < ny) && field[i-dir*nx] < field[nearest]) nearest = i-dir*nx;
      if ((dir === 1 ? z > 0 : z+1 < nz) && field[i-dir*stride] < field[nearest]) nearest = i-dir*stride;
      if (field[nearest] + cell < field[i]) {
        field[i] = field[nearest] + cell;
        sign[i] = sign[nearest];
      }
    }
  }
  for (let i = 0; i < size; i++) field[i] *= sign[i];

  const gradient = new Vector3(), pathPoint = new Vector3();
  function sample(p) {
    const gx = (p.x-origin.x)/cell, gy = (p.y-origin.y)/cell, gz = (p.z-origin.z)/cell;
    const x = Math.floor(gx), y = Math.floor(gy), z = Math.floor(gz);
    if (x < 0 || y < 0 || z < 0 || x+1 >= nx || y+1 >= ny || z+1 >= nz) return Infinity;
    const u = gx-x, v = gy-y, w = gz-z, i = x+nx*y+stride*z;
    const a = field[i], b = field[i+1], c = field[i+nx], d = field[i+nx+1];
    const e = field[i+stride], f = field[i+stride+1], g = field[i+stride+nx], h = field[i+stride+nx+1];
    const ab = a+(b-a)*u, cd = c+(d-c)*u, ef = e+(f-e)*u, gh = g+(h-g)*u;
    const bottom = ab+(cd-ab)*v, top = ef+(gh-ef)*v;
    gradient.set(((b-a)*(1-v)+(d-c)*v)*(1-w)+((f-e)*(1-v)+(h-g)*v)*w,
      (cd-ab)*(1-w)+(gh-ef)*w, top-bottom).divideScalar(cell);
    return bottom + (top-bottom)*w;
  }
  return (point, previous) => {
    let distance = sample(point);
    if (previous && point.distanceToSquared(previous) > (3*cell)**2 && distance > clearance) {
      const subdivisions = Math.min(20, Math.ceil(point.distanceTo(previous)/(1.5*cell)));
      for (let s = 1; s < subdivisions; s++) {
        pathPoint.lerpVectors(previous, point, s/subdivisions);
        const along = sample(pathPoint);
        if (along >= 0) continue;
        point.copy(pathPoint);
        distance = along;
        break;
      }
    }
    for (let pass = 0; pass < 3 && distance < clearance-.005; pass++) {
      if (gradient.lengthSq() < .01) {
        if (previous) gradient.subVectors(previous, point);
        if (gradient.lengthSq() < .01) gradient.set(0,1,0);
      }
      point.addScaledVector(gradient.normalize(), clearance - distance);
      distance = sample(point);
    }
    return point;
  };
}
