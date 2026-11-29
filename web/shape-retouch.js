// Coordinates always refer to the unmodified stitching line in centimetres.
// Keeping the paper chart on the mesh lets picking and deformation use the
// same triangle, including curved armholes, mirrored legs and cloth folds.
import * as THREE from "three";

const vector = () => new THREE.Vector3();
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const overlay = (id) => /pocket|patch|welt|facing|button|loops/i.test(id);
const eq = (a, b) =>
  Math.abs(a.u - b.u) < 0.00015 && Math.abs(a.v - b.v) < 0.00015;
export function seamBounds(piece) {
  if (piece.editBounds) return piece.editBounds;
  const seam = piece.editSeam ?? piece.seam;
  const xs = seam.map((p) => p[0]),
    ys = seam.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function shapeWeight(distance, radius) {
  if (!(radius > 0) || distance >= radius) return 0;
  return (1 - (distance / radius) ** 2) ** 2;
}

function registration(obj, piece) {
  const g = obj.geometry,
    pos = g.attributes.position;
  const bounds = seamBounds(piece);
  const [x, y, right, bottom] = bounds,
    width = right - x,
    height = bottom - y;
  if (!(width > 0.001 && height > 0.001)) return null;
  const attr =
    g.attributes.patternUV ?? g.attributes.patternXY ?? g.attributes.uv;
  if (!attr) return null;
  const xy = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const a = attr.getX(i),
      b = attr.getY(i);
    if (attr === g.attributes.patternXY) {
      xy[2 * i] = a;
      xy[2 * i + 1] = b;
    } else {
      xy[2 * i] = x + a * width;
      xy[2 * i + 1] = y + (attr === g.attributes.uv ? 1 - b : b) * height;
    }
  }
  return {
    obj,
    piece,
    bounds,
    width,
    height,
    xy,
    pos,
    original: pos.array.slice(),
    idx: g.index?.array,
  };
}

// A paper centimetre follows the local weave directions on the worn garment.
// Close to the side of a body panel, extra width also increases the volume.
function frames(r) {
  if (r.tx) return;
  const { pos, original, xy, idx } = r,
    count = pos.count,
    m = idx?.length ?? count;
  const tx = new Float32Array(count * 3),
    ty = new Float32Array(count * 3),
    weights = new Float32Array(count);
  const body = /(^|[-])(front|back|sleeve|skirt)([-:]|$)/.test(r.piece.id);
  for (let j = 0; j < m; j += 3) {
    const a = idx ? idx[j] : j,
      b = idx ? idx[j + 1] : j + 1,
      c = idx ? idx[j + 2] : j + 2;
    const x1 = xy[b * 2] - xy[a * 2],
      x2 = xy[c * 2] - xy[a * 2],
      y1 = xy[b * 2 + 1] - xy[a * 2 + 1],
      y2 = xy[c * 2 + 1] - xy[a * 2 + 1];
    const det = x1 * y2 - x2 * y1,
      area = Math.abs(det);
    if (area < 0.000001) continue;
    for (const i of [a, b, c]) {
      weights[i] += area;
      for (let k = 0; k < 3; k++) {
        const ab = original[3 * b + k] - original[3 * a + k],
          ac = original[3 * c + k] - original[3 * a + k];
        tx[i * 3 + k] += (area * (ab * y2 - ac * y1)) / det;
        ty[i * 3 + k] += (area * (ac * x1 - ab * x2)) / det;
      }
    }
  }
  const dir = vector(),
    n = vector(),
    norm = r.obj.geometry.attributes.normal;
  for (let i = 0; i < count; i++) {
    for (const t of [tx, ty]) {
      dir
        .fromArray(t, 3 * i)
        .multiplyScalar(1 / (weights[i] || 1))
        .clampLength(0, 1.6);
      if (body && t === tx && norm) {
        n.fromBufferAttribute(norm, i);
        if (n.x * original[i * 3] + n.z * original[i * 3 + 2] < 0) n.negate();
        const u = (2 * (xy[i * 2] - r.bounds[0])) / r.width - 1;
        dir.addScaledVector(n, 0.58 * Math.sign(u) * u * u);
      }
      dir.toArray(t, 3 * i);
    }
  }
  r.tx = tx;
  r.ty = ty;
}

function setEdits(r, handles) {
  const { xy, pos, original, piece } = r,
    array = pos.array;
  array.set(original);
  if (handles.length) frames(r);
  for (const h of handles) {
    const cx = r.bounds[0] + h.u * r.width,
      cy = r.bounds[1] + h.v * r.height;
    for (let i = 0; i < pos.count; i++) {
      const x = xy[2 * i],
        y = xy[2 * i + 1],
        f = shapeWeight(Math.hypot(x - cx, y - cy), h.radius);
      if (!f) continue;
      const dx =
        h.dx * (piece.fold ? Math.min(1, Math.abs(x) / (0.2 * h.radius)) : 1);
      for (let k = 0; k < 3; k++)
        array[3 * i + k] += f * (r.tx[3 * i + k] * dx + r.ty[3 * i + k] * h.dy);
    }
  }
}

function changedGeometry(obj) {
  const g = obj.geometry;
  g.attributes.position.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
}

function wp(obj, attribute, idx, out) {
  return out.fromBufferAttribute(attribute, idx).applyMatrix4(obj.matrixWorld);
}

function location(r, a, b, c, weights) {
  const p = vector(),
    tmp = vector(),
    tx = vector(),
    ty = vector();
  frames(r);
  for (const [k, i] of [a, b, c].entries()) {
    p.addScaledVector(wp(r.obj, r.pos, i, tmp), weights[k]);
    tx.addScaledVector(tmp.fromArray(r.tx, 3 * i), weights[k]);
    ty.addScaledVector(tmp.fromArray(r.ty, 3 * i), weights[k]);
  }
  const linear = new THREE.Matrix3().setFromMatrix4(r.obj.matrixWorld);
  return { p, tx: tx.applyMatrix3(linear), ty: ty.applyMatrix3(linear), r };
}

// Sewn stitching and hardware follow their nearest cloth sample. Cache this
// binding on first use; it stays valid while dragging and across undo/redo.
function bindFollowers(group, regs) {
  const cells = new Map(),
    size = 1.8,
    reach = 1.8,
    refs = [];
  const key = (x, y, z) => x + "," + y + "," + z;
  const v = vector(),
    transform = new THREE.Matrix3(),
    cloth = new Map(regs.map((r) => [r.obj, r]));
  for (const r of regs) {
    const used = r.idx
      ? new Set(r.idx)
      : Array.from({ length: r.pos.count }, (_, i) => i);
    for (const i of used) {
      v.fromArray(r.original, i * 3).applyMatrix4(r.obj.matrixWorld);
      const k = key(
        Math.floor(v.x / size),
        Math.floor(v.y / size),
        Math.floor(v.z / size),
      );
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push({ r, i, x: v.x, y: v.y, z: v.z });
    }
  }
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    const reg = cloth.get(obj),
      g = obj.geometry,
      pos = g.attributes.position;
    if (
      !pos ||
      (!reg &&
        g.type !== "TubeGeometry" &&
        !(
          obj.material?.userData?.reversibleCloth ||
          obj.parent !== group ||
          g.type === "SphereGeometry" ||
          g.type === "CylinderGeometry"
        ))
    )
      return;
    const original = reg?.original ?? pos.array.slice(),
      matches = [];
    const indices = reg?.idx
      ? new Set(reg.idx)
      : Array.from({ length: pos.count }, (_, i) => i);
    for (const i of indices) {
      v.fromArray(original, 3 * i).applyMatrix4(obj.matrixWorld);
      const ix = Math.floor(v.x / size),
        iy = Math.floor(v.y / size),
        iz = Math.floor(v.z / size);
      const support = obj.userData.shapeSupport;
      const limit = reg && !overlay(reg.piece.id) ? 1.1 : reach;
      let best = null,
        distance = limit * limit;
      for (let x = ix - 1; x <= ix + 1; x++)
        for (let y = iy - 1; y <= iy + 1; y++)
          for (let z = iz - 1; z <= iz + 1; z++) {
            const entries = cells.get(key(x, y, z));
            if (!entries) continue;
            for (const e of entries) {
              if (
                reg?.piece.id === e.r.piece.id ||
                (support && e.r.obj.uuid !== support)
              )
                continue;
              if (reg && overlay(e.r.piece.id)) continue;
              const d = (e.x - v.x) ** 2 + (e.y - v.y) ** 2 + (e.z - v.z) ** 2;
              if (d < distance) {
                distance = d;
                best = e;
              }
            }
          }
      if (best)
        matches.push([
          i,
          best,
          reg && !overlay(reg.piece.id) ? 1 - distance / (limit * limit) : 1,
        ]);
    }
    if (matches.length) {
      transform.setFromMatrix4(obj.matrixWorld).invert();
      refs.push({
        obj,
        reg,
        pos,
        original,
        matches,
        inverse: transform.clone(),
      });
    }
  });
  return refs;
}

export function shapeSurfaces(group, draft) {
  const pieces = new Map((draft?.pieces ?? []).map((p) => [p.id, p])),
    regs = [],
    byObject = new Map();
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    const id = obj.userData.patternPiece;
    if (!obj.isMesh || !id) return;
    const piece = pieces.get(id) ?? pieces.get(id.split(":")[0]);
    if (!piece) return;
    const r = registration(obj, piece);
    if (r) {
      regs.push(r);
      byObject.set(obj, r);
    }
  });
  let lastKey = "",
    followers = null;
  const objects = regs.map((r) => r.obj);
  function apply(settings, preview) {
    const key = JSON.stringify([settings, preview]);
    if (key === lastKey) return;
    lastKey = key;
    const changed = new Set(),
      dirty = new Set();
    for (const r of regs) {
      const piece = r.piece;
      let handles = settings?.[piece.id] ?? [];
      if (preview?.pieceId === piece.id) {
        handles = [
          ...handles.filter((h, i) =>
            preview.index >= 0 ? i !== preview.index : !eq(h, preview),
          ),
          preview,
        ];
      }
      const inherited = settings?.[piece.sourceId];
      if (piece.sourceId && inherited) {
        handles = [
          ...inherited.map((h) =>
            piece.sourceMirrored ? { ...h, u: 1 - h.u, dx: -h.dx } : h,
          ),
          ...handles,
        ];
      }
      handles = handles.filter(
        (h) =>
          Number.isFinite(h.dx) &&
          Number.isFinite(h.dy) &&
          (h.dx || h.dy) &&
          h.radius > 0,
      );
      if (handles.length) changed.add(r);
      if (handles.length || r.active) {
        setEdits(r, handles);
        dirty.add(r.obj);
      }
      r.active = !!handles.length;
    }
    if (changed.size && !followers) followers = bindFollowers(group, regs);
    // Snapshot the primary displacements first so adjoining pieces can never
    // feed one another’s corrections back through a seam.
    function snapshot(r) {
      const p = r.pos.array,
        delta = (r.worldDelta ??= new Float32Array(p.length));
      const lin = new THREE.Matrix3().setFromMatrix4(r.obj.matrixWorld),
        v = vector();
      for (let j = 0; j < p.length; j += 3) {
        v.set(
          p[j] - r.original[j],
          p[j + 1] - r.original[j + 1],
          p[j + 2] - r.original[j + 2],
        )
          .applyMatrix3(lin)
          .toArray(delta, j);
      }
    }
    changed.forEach(snapshot);
    const v = vector();
    function follow(f) {
      if (f.active && !f.reg?.active) {
        f.pos.array.set(f.original);
        dirty.add(f.obj);
      }
      f.active = false;
      for (const [i, b, w] of f.matches) {
        if (!changed.has(b.r)) continue;
        if (
          f.reg?.active &&
          !overlay(f.reg.piece.id) &&
          v.fromArray(f.reg.worldDelta, 3 * i).lengthSq() > 0.000001
        )
          continue;
        v.fromArray(b.r.worldDelta, 3 * b.i);
        if (v.lengthSq() < 0.000001) continue;
        v.applyMatrix3(f.inverse).multiplyScalar(w);
        f.pos.setXYZ(
          i,
          f.pos.getX(i) + v.x,
          f.pos.getY(i) + v.y,
          f.pos.getZ(i) + v.z,
        );
        f.active = true;
      }
      if (f.active) dirty.add(f.obj);
    }
    // Attach adjacent cloth first, then attach its stitches. A pocket can
    // therefore move with a bodice and keep both rows of topstitching.
    const secondary = [];
    for (const f of followers ?? [])
      if (f.reg) {
        follow(f);
        if (f.active) secondary.push(f.reg);
      }
    for (const r of secondary) {
      snapshot(r);
      changed.add(r);
    }
    for (const f of followers ?? []) if (!f.reg) follow(f);
    dirty.forEach(changedGeometry);
  }
  function pick(ray) {
    const hit = ray.intersectObjects(objects, false)[0];
    if (!hit?.face) return null;
    const r = byObject.get(hit.object),
      { a, b, c } = hit.face;
    const p = r.obj.worldToLocal(hit.point.clone()),
      coords = vector();
    THREE.Triangle.getBarycoord(
      p,
      ...[a, b, c].map((i) => vector().fromBufferAttribute(r.pos, i)),
      coords,
    );
    const weights = coords.toArray();
    const value = (k) =>
      [a, b, c].reduce((sum, i, j) => sum + weights[j] * r.xy[i * 2 + k], 0);
    return {
      ...location(r, a, b, c, weights),
      pieceId: r.piece.id,
      u: clamp01((value(0) - r.bounds[0]) / r.width),
      v: clamp01((value(1) - r.bounds[1]) / r.height),
    };
  }
  function locate(point, camera, preferred) {
    if (!point) return null;
    let best = null,
      score = Infinity;
    const a = vector(),
      b = vector(),
      c = vector(),
      q = vector(),
      hit = vector(),
      bary = vector(),
      triangle = new THREE.Triangle(a, b, c);
    for (const r of regs) {
      if (r.piece.id !== point.pieceId) continue;
      const { idx, xy } = r,
        end = idx?.length ?? r.pos.count;
      q.set(
        r.bounds[0] + point.u * r.width,
        r.bounds[1] + point.v * r.height,
        0,
      );
      for (let j = 0; j < end; j += 3) {
        const ia = idx ? idx[j] : j,
          ib = idx ? idx[j + 1] : j + 1,
          ic = idx ? idx[j + 2] : j + 2;
        a.set(xy[2 * ia], xy[2 * ia + 1], 0);
        b.set(xy[2 * ib], xy[2 * ib + 1], 0);
        c.set(xy[2 * ic], xy[2 * ic + 1], 0);
        if (
          Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) <
          0.000001
        )
          continue;
        triangle.closestPointToPoint(q, hit);
        const distance = hit.distanceToSquared(q);
        if (distance > score + 0.00001) continue;
        triangle.getBarycoord(hit, bary);
        const loc = location(r, ia, ib, ic, bary.toArray());
        const next =
          distance + 1e-8 * loc.p.distanceTo(preferred ?? camera.position);
        if (next < score) {
          score = next;
          best = loc;
        }
      }
    }
    return best;
  }
  return { apply, pick, locate };
}

export function paperDrag(loc, camera, width, height, screenX, screenY) {
  const base = loc.p.clone().project(camera);
  function project(dir) {
    const q = loc.p.clone().add(dir).project(camera).sub(base);
    return [q.x * width * 0.5, -q.y * height * 0.5];
  }
  const [ax, ay] = project(loc.tx),
    [bx, by] = project(loc.ty);
  // Damped least squares remains usable when the weave is edge-on to the camera.
  const aa = ax * ax + ay * ay + 0.18,
    bb = bx * bx + by * by + 0.18,
    ab = ax * bx + ay * by;
  const x = ax * screenX + ay * screenY,
    y = bx * screenX + by * screenY,
    det = aa * bb - ab * ab;
  return {
    dx: Math.round((10 * (bb * x - ab * y)) / det) / 10,
    dy: Math.round((10 * (aa * y - ab * x)) / det) / 10,
  };
}
