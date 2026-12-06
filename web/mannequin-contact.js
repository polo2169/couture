import { MathUtils, Vector3 } from "three";
import { fabricSupport, splineWeights } from "./garment-support.js";

const sectors = 72;
const step = 2 * Math.PI / sectors;
const rays = Array.from({length: sectors}, (_, i) => [Math.sin(step * i), Math.cos(step * i)]);

// Intersect the actual skin and sewn panels with horizontal planes one cm apart.
// A common displacement for a panel, its seam and its buttons preserves their
// layering. A separate chart for each limb keeps a sleeve off the rib cage.
function slices(obj, visit) {
  const pos = obj.geometry.attributes.position, index = obj.geometry.index?.array;
  const points = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < (index?.length ?? pos.count); i += 3) {
    for (let k = 0; k < 3; k++)
      points[k].fromBufferAttribute(pos, index ? index[i + k] : i + k).applyMatrix4(obj.matrixWorld);
    const [a,b,c] = points;
    const lo = Math.ceil(Math.min(a.y,b.y,c.y)), hi = Math.max(a.y,b.y,c.y);
    for (let y = lo; y < hi; y++) {
      let x, z;
      for (let k = 0; k < 3; k++) {
        const p = points[k], q = points[(k+1)%3];
        if ((p.y > y) === (q.y > y)) continue;
        const t = (y - p.y) / (q.y - p.y);
        const hitX = MathUtils.lerp(p.x,q.x,t), hitZ = MathUtils.lerp(p.z,q.z,t);
        if (x === undefined) { x = hitX; z = hitZ; }
        else { visit(y, x, z, hitX, hitZ, i); break; }
      }
    }
  }
}

function addSegment(row, ax, az, bx, bz, out, choose) {
  ax -= row.x; bx -= row.x; az -= row.z; bz -= row.z;
  const start = Math.atan2(ax,az) / step;
  const span = MathUtils.euclideanModulo(Math.atan2(bx,bz) / step - start + sectors/2, sectors) - sectors/2;
  for (let i = Math.ceil(Math.min(start,start + span) - 1e-6); i <= Math.max(start,start + span) + 1e-6; i++) {
    const k = MathUtils.euclideanModulo(i,sectors), [x,z] = rays[k];
    const radius = (ax*bz - az*bx) / (x*(bz-az) - z*(bx-ax));
    if (radius > 0 && Number.isFinite(radius)) out[k] = choose(out[k], radius);
  }
}

function chart(arm, pants, y, x, fork) {
  if (arm) return x < 0 ? 'leftArm' : 'rightArm';
  if (pants && y < fork) return x < 0 ? 'leftLeg' : 'rightLeg';
  return 'trunk';
}

// A horizontal ray cannot see the crest of the shoulder. Project the top
// triangles onto a one-centimetre XZ grid so cloth can rest on that crest.
const column = (x,z) => (x + 256) * 512 + z + 256;
function shoulderHeights(meshes, d) {
  const top = d.neckBase ?? d.top * .9, grid = new Map();
  const upper = top + d.height * .018;
  const under = top - d.height * .09, inner = d.neck / (Math.PI * 2) * .90;
  const [a,b,c] = [new Vector3(),new Vector3(),new Vector3()];
  for (const obj of meshes) {
    const pos = obj.geometry.attributes.position, indices = obj.geometry.index?.array;
    for (let i = 0; i < (indices?.length ?? pos.count); i += 3) {
      a.fromBufferAttribute(pos,indices ? indices[i] : i).applyMatrix4(obj.matrixWorld);
      b.fromBufferAttribute(pos,indices ? indices[i+1] : i+1).applyMatrix4(obj.matrixWorld);
      c.fromBufferAttribute(pos,indices ? indices[i+2] : i+2).applyMatrix4(obj.matrixWorld);
      if (Math.max(a.y,b.y,c.y) < under || Math.min(a.y,b.y,c.y) > upper) continue;
      const bx = b.x-a.x, bz = b.z-a.z, cx = c.x-a.x, cz = c.z-a.z;
      const area = bx*cz - bz*cx;
      if (Math.abs(area) < 1e-6) continue;
      const x1 = Math.floor(Math.max(a.x,b.x,c.x)), z1 = Math.floor(Math.max(a.z,b.z,c.z));
      for (let x = Math.ceil(Math.min(a.x,b.x,c.x)); x <= x1; x++) {
        if (Math.abs(x) < inner) continue;
        for (let z = Math.ceil(Math.min(a.z,b.z,c.z)); z <= z1; z++) {
          const dx = x-a.x, dz = z-a.z;
          const u = (dx*cz-dz*cx)/area, v = (bx*dz-bz*dx)/area;
          if (u < -.0001 || v < -.0001 || u + v > 1.0001) continue;
          const y = a.y + u*(b.y-a.y) + v*(c.y-a.y);
          if (y < under || y > upper) continue;
          const k = column(x,z);
          grid.set(k,Math.max(grid.get(k) ?? -Infinity,y));
        }
      }
    }
  }
  return grid;
}

function verticalDepths(grid, y, ax, az, bx, bz) {
  if (ax === bx) return;
  for (let x = Math.ceil(Math.min(ax,bx)); x <= Math.max(ax,bx); x++) {
    const k = column(x,y), z = MathUtils.lerp(az,bz,(x-ax)/(bx-ax));
    const bounds = grid.get(k);
    if (bounds) { bounds[0]=Math.min(bounds[0],z); bounds[1]=Math.max(bounds[1],z); }
    else grid.set(k,[z,z]);
  }
}

export function skinSections(skin, fork, d) {
  const charts = new Map();
  const shoulderWidths = new Map(), acrossShoulders = new Map(), torsoDepths = new Map(), armDepths = new Map();
  const regions = skin.geometry.attributes.region, indices = skin.geometry.index?.array;
  skin.updateMatrixWorld(true);
  function record(key, y, segment) {
    if (!charts.has(key)) charts.set(key,new Map());
    const rows = charts.get(key);
    if (!rows.has(y)) rows.set(y, {segments:[], x:0, z:0, skin:new Float32Array(sectors)});
    rows.get(y).segments.push(segment);
  }
  slices(skin, (y,ax,az,bx,bz,i) => {
    const verts = [0,1,2].map(k => indices ? indices[i+k] : i+k);
    const arm = verts.filter(k => regions.getX(k) === 1).length >= 2;
    const x = (ax+bx)/2, segment = [ax,az,bx,bz];
    record(chart(arm,false,y,x,fork),y,segment);
    if (!arm && y < fork) record(chart(false,true,y,x,fork),y,segment);
    if (!d || y < fork-d.height*.11 || y > (d.neckBase ?? d.top * .9) + 1) return;
    verticalDepths(arm ? armDepths : torsoDepths,y,ax,az,bx,bz);
    if (y > (d.underarmY ?? d.waistToArmpit) - d.height * .025) {
      verticalDepths(acrossShoulders,y,ax,az,bx,bz);
      verticalDepths(shoulderWidths,y,az,ax,bz,bx);
    }
  });
  for (const [key,rows] of charts) for (const row of rows.values()) {
    if (key !== 'trunk') {
      let x0=Infinity, x1=-Infinity, z0=Infinity, z1=-Infinity;
      for (const [ax,az,bx,bz] of row.segments) {
        x0=Math.min(x0,ax,bx); x1=Math.max(x1,ax,bx);
        z0=Math.min(z0,az,bz); z1=Math.max(z1,az,bz);
      }
      row.x=(x0+x1)/2; row.z=(z0+z1)/2;
    }
    for (const [ax,az,bx,bz] of row.segments) addSegment(row,ax,az,bx,bz,row.skin,Math.max);
    delete row.segments;
  }
  if (d) {
    charts.set("torsoDepths", torsoDepths);
    charts.set("armDepths", armDepths);
    charts.set("shoulders", shoulderHeights([skin], d));
    charts.set("shoulderDepths", acrossShoulders);
    charts.set("shoulderWidths", shoulderWidths);
  }
  return charts;
}

export function fitClothing(garment, fabric, d, charts, fork) {
  const pants = d.garment === 'trousers', offsets = new Map();
  garment.updateMatrixWorld(true);
  const clothes = [];
  garment.traverse(obj => { if (obj.isMesh) clothes.push(obj); });
  const panels = clothes.filter(obj => obj.material.userData.reversibleCloth);
  const skinTop = charts.get("shoulders");
  const shoulderDepths = charts.get("shoulderDepths");
  const clothTop = d.upperBody && skinTop ? shoulderHeights(panels, d) : null;
  for (const obj of clothes) {
    if (!obj.material.userData.reversibleCloth) continue;
    const arm = obj.userData.mannequinRegion === 'arm';
    slices(obj,(y,ax,az,bx,bz) => {
      const key = chart(arm,pants,y,(ax+bx)/2,fork);
      const row = charts.get(key)?.get(y);
      if (!row) return;
      if (!offsets.has(row)) offsets.set(row,new Float32Array(sectors).fill(Infinity));
      addSegment(row,ax,az,bx,bz,offsets.get(row),Math.min);
    });
  }
  for (const [row,dist] of offsets) {
    for (let i = 0; i < sectors; i++)
      dist[i] = row.skin[i] ? Math.max(0, row.skin[i] + .36 - dist[i]) : 0;
  }
  function offsetAt(p, y, arm) {
    const row = charts.get(chart(arm,pants,y,p.x,fork))?.get(y);
    if (!row) return [0,0];
    const x = p.x-row.x, z = p.z-row.z, r = Math.hypot(x,z);
    if (r < .001) return [0,0];
    const a = MathUtils.euclideanModulo(Math.atan2(x,z)/step,sectors), i = Math.floor(a);
    const next = (i+1)%sectors, blend = a-i;
    const skin = MathUtils.lerp(row.skin[i], row.skin[next], blend);
    if (!skin) return [0,0];
    const dist = offsets.get(row);
    const underCloth = dist ? MathUtils.lerp(dist[i], dist[next], blend) : 0;
    // At an open edge the same ray can cross both a sleeve facing and the
    // outside of the cap. Limit how far the lining can push the outer cloth.
    const clearance = skin + .36;
    const delta = Math.max(0, clearance-r, Math.min(underCloth, clearance+.5-r)) / r;
    return [x*delta,z*delta];
  }
  function sewnOffset(p, y, arm) {
    const underarm = d.underarmY ?? d.waistToArmpit;
    if (!clothTop || y < underarm - d.height * .055) return offsetAt(p,y,arm);
    // Both sides of the sewn armhole have identical vertices. Give them one
    // displacement as the rib cage and deltoid merge into the shoulder.
    const join = MathUtils.smoothstep(y,underarm-d.height*.055,underarm-d.height*.025);
    const lateral = MathUtils.smoothstep(Math.abs(p.x),d.shoulder*.35,d.shoulder*.51);
    const weight = MathUtils.lerp(arm ? 1 : 0,lateral,join);
    if (weight === 0 || weight === 1) return offsetAt(p,y,weight === 1);
    const trunk = offsetAt(p,y,false), sleeve = offsetAt(p,y,true);
    return [MathUtils.lerp(trunk[0],sleeve[0],weight), MathUtils.lerp(trunk[1],sleeve[1],weight)];
  }
  function fitPoint(p, arm = false) {
    let up = 0;
    if (clothTop && p.y > (d.neckBase ?? d.top * .9) - d.height * .10) {
      const x = Math.floor(p.x), z = Math.floor(p.z), u = p.x-x, v = p.z-z;
      for (let dx = 0; dx <= 1; dx++) for (let dz = 0; dz <= 1; dz++) {
        const k = column(x+dx,z+dz), skin = skinTop.get(k), cloth = clothTop.get(k);
        if (skin == null || cloth == null) continue;
        const depth = cloth - p.y;
        const fade = 1 - MathUtils.smoothstep(depth, .7, d.height * .055);
        up += MathUtils.clamp(skin + .4 - cloth, 0, d.height * .015) * fade * (dx ? u : 1-u) * (dz ? v : 1-v);
      }
    }
    p.y += up;
    const y = Math.floor(p.y), t = p.y-y;
    const a = sewnOffset(p,y,arm), b = sewnOffset(p,y+1,arm);
    p.x += MathUtils.lerp(a[0],b[0],t);
    p.z += MathUtils.lerp(a[1],b[1],t);
    if (clothTop && Math.abs(p.x) > d.shoulder * .22 && p.y > (d.underarmY ?? d.waistToArmpit) - d.height * .025) {
      const x = Math.floor(p.x), u = p.x-x;
      let back = 0, front = 0, weights = 0;
      for (let dx = 0; dx <= 1; dx++) for (let dy = 0; dy <= 1; dy++) {
        const bounds = shoulderDepths.get(column(x+dx,y+dy));
        if (!bounds) continue;
        const weight = (dx ? u : 1-u) * (dy ? t : 1-t);
        back += weight * bounds[0]; front += weight * bounds[1]; weights += weight;
      }
      if (weights > .1) {
        back /= weights; front /= weights;
        const mid = (front+back)*.5;
        const cap = MathUtils.smoothstep(Math.abs(p.x),d.shoulder*.29,d.shoulder*.40);
        const depth = (front-back)*.5 + .55 + cap;
        const relative = p.z-mid;
        const blend = MathUtils.smoothstep(Math.abs(relative)/depth, .10, .48);
        p.z += Math.sign(relative) * Math.max(0, depth-Math.abs(relative)) * blend;
      }
    }
    if (clothTop && (d.garment === "shirt" || d.garment === "jacket")) {
      // The rounded cap carries a little ease around the outer deltoid. It
      // tapers before the axilla and the collar, on both sides of their seam.
      const crown = MathUtils.smoothstep(p.y,d.underarmY,d.underarmY+d.height*.06);
      const outer = MathUtils.smoothstep(Math.abs(p.x),d.shoulder*.37,d.shoulder*.55);
      p.x += Math.sign(p.x) * d.height * 0.01 * crown * outer;
    }
    return p;
  }
  const tailoredMount = clothTop && d.garment !== "custom" && panels.length > 0;
  const mount = tailoredMount ? fabricSupport(panels, fitPoint, d) : fitPoint;
  const p = new Vector3();
  // A directly shaped dress bodice already lies on the measured shoulders.
  // Keep the sewn waist continuous with the skirt as its contact fades out.
  const rest = new Vector3();
  function dressMount(transform) {
    if (!(fabric.bodiceMountY > 0)) return transform;
    return (p, arm) => {
      const weight = MathUtils.smoothstep(p.y, 0, fabric.bodiceMountY);
      if (weight === 1) return p;
      rest.copy(p);
      return transform(p, arm).lerp(rest, weight);
    };
  }
  const changed = new Set();
  function deform(transform) {
    transform = dressMount(transform);
    for (const obj of clothes) {
      const g = obj.geometry, pos = g.attributes.position;
      const inverse = obj.matrixWorld.clone().invert();
      const arm = obj.userData.mannequinRegion === 'arm';
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos,i).applyMatrix4(obj.matrixWorld);
        const x = p.x, y = p.y, z = p.z;
        transform(p, arm);
        if (p.x === x && p.y === y && p.z === z) continue;
        changed.add(g);
        p.applyMatrix4(inverse); pos.setXYZ(i,p.x,p.y,p.z);
      }
    }
  }
  deform(mount);
  const sleeves = d.garment === "shirt" || d.garment === "jacket";
  const settle = tailoredMount ? sectionClearance(panels, charts, d, false) : null;
  if (settle) deform(settle);
  const shoulder = tailoredMount ? seatedShoulder(panels, skinTop, d) : null;
  if (shoulder) deform(shoulder);
  const lateral = tailoredMount && sleeves ? sectionClearance(panels, charts, d, true) : null;
  if (lateral) deform(lateral);
  const guides = [mount, settle, shoulder, lateral].filter(Boolean).map(dressMount);
  // A diagonal seam divides a straight triangle edge. Interpolate its mounted
  // endpoints so a thin facing or side panel retains the parent orientation.
  const start = new Vector3(), end = new Vector3();
  for (const obj of clothes) {
    const edges = obj.geometry.userData.mountEdges;
    if (!edges?.length) continue;
    const pos = obj.geometry.attributes.position, inverse = obj.matrixWorld.clone().invert();
    for (const edge of edges) {
      start.copy(edge.start).applyMatrix4(obj.matrixWorld);
      end.copy(edge.end).applyMatrix4(obj.matrixWorld);
      for (const move of guides) { move(start); move(end); }
      start.lerp(end, edge.t).applyMatrix4(inverse);
      pos.setXYZ(edge.vertex, start.x, start.y, start.z);
    }
    changed.add(obj.geometry);
  }
  for (const g of changed) {
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
  }
  // Both collar cloths share a sewn grid. Follow the mounted upper leaf's
  // normals so the undercollar sits inside the roll even where it bends flat.
  for (const {underLeaf, topLeaf, side} of fabric.collarLayers ?? []) {
    const outer = topLeaf.geometry.attributes, inner = underLeaf.geometry;
    const pos = inner.attributes.position, normal = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(outer.position,i);
      normal.fromBufferAttribute(outer.normal,i);
      p.addScaledVector(normal,side*.13);
      pos.setXYZ(i,p.x,p.y,p.z);
    }
    pos.needsUpdate = true;
    inner.computeVertexNormals(); inner.computeBoundingSphere(); inner.computeBoundingBox();
  }
  // Selection rings and anchors must follow the same surface as the cloth.
  const fitted = sample => (...args) => {
    const p = sample(...args);
    for (const move of guides) move(p);
    return p;
  };
  if (fabric.at) fabric.at = fitted(fabric.at);
  if (fabric.hems) fabric.hems = fabric.hems.map(fitted);
}

// A sewn shoulder rests on the ridge between the neck and upper arm. Its
// horizontal triangles can lie several centimetres above the form even when
// the front and back faces cover the body perfectly.
function seatedShoulder(panels, skin, d) {
  function profile(grid) {
    const heights = new Map();
    for (const [k, y] of grid) {
      const x = Math.abs(Math.floor(k / 512) - 256);
      heights.set(x, Math.max(heights.get(x) ?? -Infinity, y));
    }
    return heights;
  }
  const skinTop = profile(skin);
  const cloth = shoulderHeights(panels, d);
  const clothTop = profile(cloth);
  const lift = new Map();
  const sleeve = d.garment === "shirt";
  const shoulderMargin = sleeve ? .70 : .38;
  const recovery = sleeve ? 1.18 : d.garment === "jacket" ? .32 : .72;
  for (const [k, y] of cloth) {
    const x = Math.abs(Math.floor(k/512) - 256);
    const body = skin.get(k);
    if (body == null || skinTop.get(x)-body > d.height*.016 || clothTop.get(x)-y > d.height*.025) continue;
    const clearance = body + shoulderMargin - y;
    lift.set(x, Math.max(lift.get(x) ?? -Infinity, clearance));
  }
  const tops = [], drops = [];
  const padding = d.garment === "jacket" ? .70 : .28;
  // Follow the silhouette along the width of the shoulder. Using a different
  // lift at every front/back depth would pleat the sleeve at the armhole.
  for (let x = 0; x <= Math.ceil(d.shoulder * .72); x++) {
    let top = 0, drop = 0, total = 0;
    for (let dx = -3; dx <= 3; dx++) {
      const sx = Math.abs(x + dx), body = skinTop.get(sx), cloth = clothTop.get(sx);
      if (body == null || cloth == null) continue;
      const weight = 4 - Math.abs(dx);
      top += weight * cloth;
      const crestGap = body + padding - cloth;
      const upperGap = crestGap + MathUtils.clamp((lift.get(sx) ?? crestGap) - crestGap, 0, recovery);
      drop += weight * MathUtils.clamp(upperGap, -d.height*.026, d.height*.012);
      total += weight;
    }
    tops.push(total ? top/total : d.neckBase);
    drops.push(total ? drop/total : 0);
  }
  // The neckline can cross the sloping trapezius away from the highest
  // point of the shoulder. Measure that remaining gap on the finished shell.
  const clearance = new Map();
  for (const [k, y] of cloth) {
    const body = skin.get(k);
    if (body == null) continue;
    const x = Math.abs(Math.floor(k / 512) - 256);
    if (x + 1 >= tops.length || tops[x] - y > d.height * .033) continue;
    const fromNeck = MathUtils.smoothstep(x, d.neck * .18, d.shoulder * .37);
    const crest = 1 - MathUtils.smoothstep(tops[x] - y, 0, d.height * .10);
    const mounted = y + .90 * fromNeck * crest * drops[x];
    const pad = Math.min(d.height * .014, body + .34 - mounted);
    if (pad <= 0) continue;
    const reach = Math.ceil(pad / .39);
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
      const relief = pad - .39 * Math.hypot(dx, dz);
      if (relief > 0) {
        const key = k + dx * 512 + dz;
        clearance.set(key, Math.max(clearance.get(key) ?? 0, relief));
      }
    }
  }
  return p => {
    const x = Math.abs(p.x);
    const i = Math.floor(x);
    if (i+1 >= tops.length) return p;
    const top = MathUtils.lerp(tops[i], tops[i+1], x-i);
    const crown = 1 - MathUtils.smoothstep(top-p.y, 0, d.height*.10);
    const fromNeck = MathUtils.smoothstep(x, d.neck*.18, d.shoulder*.37);
    const ix = Math.round(p.x), iz = Math.round(p.z);
    const wx = splineWeights(p.x - ix), wz = splineWeights(p.z - iz);
    let pad = 0;
    for (let dx = 0; dx < 3; dx++) for (let dz = 0; dz < 3; dz++)
      pad += (clearance.get(column(ix + dx - 1, iz + dz - 1)) ?? 0) * wx[dx] * wz[dz];
    p.y += crown * (.90 * fromNeck * MathUtils.lerp(drops[i], drops[i+1], x-i) + pad);
    return p;
  };
}

// Restore clearance wherever a smoothed front or back panel still touches the
// skin. A broad support around each contact bridges the bust and seat, while
// the two surfaces of the garment retain their order through the armhole.
function sectionClearance(panels, charts, d, lateral) {
  const shell = new Map(), spread = new Map();
  for (const obj of panels) {
    slices(obj, (y, ax, az, bx, bz) => {
      if (lateral) verticalDepths(shell, y, az, ax, bz, bx);
      else verticalDepths(shell, y, ax, az, bx, bz);
    });
  }
  const torso = charts.get(lateral ? "shoulderWidths" : "torsoDepths"), arms = charts.get("armDepths");
  const sleeves = d.garment === "jacket" || d.garment === "shirt";
  for (const [k, cloth] of shell) {
    const trunk = torso.get(k), arm = !lateral && sleeves ? arms.get(k) : null;
    if (!trunk && !arm) continue;
    const back = Math.min(trunk?.[0] ?? Infinity, arm?.[0] ?? Infinity);
    const front = Math.max(trunk?.[1] ?? -Infinity, arm?.[1] ?? -Infinity);
    const mid = (back + front) / 2;
    const maxPush = lateral ? d.height * .018 : Infinity;
    const ease = lateral ? 1.15 : .7;
    const rearGap = cloth[0] < mid ? Math.min(maxPush, cloth[0] - back + ease) : 0;
    const frontGap = cloth[1] > mid ? Math.min(maxPush, front - cloth[1] + ease) : 0;
    if (rearGap <= 0 && frontGap <= 0) continue;
    // A peak on one slice supports the surrounding cloth. A bounded slope
    // also carries the field continuously across silhouette and armhole edges.
    const slope = .34;
    const reach = Math.min(20, Math.ceil(Math.max(rearGap, frontGap) / slope));
    for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
      const decay = slope * Math.hypot(dx, dy);
      if (Math.max(rearGap, frontGap) <= decay) continue;
      const key = k + dx * 512 + dy;
      const pad = spread.get(key) ?? [0, 0];
      pad[0] = Math.max(pad[0], rearGap - decay);
      pad[1] = Math.max(pad[1], frontGap - decay);
      spread.set(key, pad);
    }
  }
  return p => {
    const across = lateral ? p.z : p.x;
    const x = Math.round(across), y = Math.round(p.y);
    const wx = splineWeights(across - x), wy = splineWeights(p.y - y);
    const front = lateral ? MathUtils.smoothstep(p.x, -d.shoulder * .35, d.shoulder * .35)
      : MathUtils.smoothstep(p.z, -d.neck * .10, d.neck * .08);
    let push = 0;
    for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 3; dy++) {
      const pad = spread.get(column(x + dx - 1, y + dy - 1));
      if (pad) push += wx[dx] * wy[dy] * MathUtils.lerp(-pad[0], pad[1], front);
    }
    if (lateral) p.x += push * MathUtils.smoothstep(Math.abs(p.x), d.shoulder * .26, d.shoulder * .43);
    else p.z += push;
    return p;
  };
}
