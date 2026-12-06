import { Box3, MathUtils, Plane, Vector3 } from "three";
import { shoulderDisplacement } from "./mannequin-shoulders.js";
import { armLandmarks } from "./mannequin-pose.js";
import { mannequinLegLevels, upperBustHeight } from "./mannequin-measurements.js";

const {clamp, lerp} = MathUtils;

// Piecewise interpolation through the measured landmarks; never overshoot a
// circumference or reverse the order of two anatomical planes.
function tangents(rows, fields) {
  for (const field of fields) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], prev = rows[i-1], next = rows[i+1];
      const left = prev && (row[field] - prev[field]) / (row.y - prev.y);
      const right = next && (next[field] - row[field]) / (next.y - row.y);
      const slope = !prev ? right : !next ? left : left * right > 0 ? 2 * left * right / (left + right) : 0;
      (row.slope ??= {})[field] = slope;
    }
  }
}

function interpolate(rows, y, field) {
  let i = 0;
  while (i + 2 < rows.length && rows[i + 1].y < y) i++;
  const a = rows[i], b = rows[i + 1];
  const span = b.y - a.y, t = clamp((y - a.y) / span, 0, 1);
  return lerp(a[field], b[field], t * t * (3 - 2*t))
    + span * t * (1-t) * ((1-t) * a.slope[field] - t * b.slope[field]);
}

function convexHull(points) {
  if (points.length < 3) return [];
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function half(from, to, step) {
    const hull = [];
    for (let i = from; i !== to; i += step) {
      const p = points[i];
      while (hull.length >= 2) {
        const a = hull[hull.length - 2], b = hull[hull.length - 1];
        if ((b[0]-a[0]) * (p[1]-a[1]) - (b[1]-a[1]) * (p[0]-a[0]) > 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    hull.pop();
    return hull;
  }
  return half(0, points.length, 1).concat(half(points.length-1, -1, -1));
}

// Intersect the actual triangles. A taut tape bridges small hollows such as
// the sternum; an ellipse or the sum of concave skin edges would mismeasure it.
export function mannequinTapeContour(geometry, y, part = "torso", plane) {
  const pos = geometry.attributes.position, arm = geometry.attributes.armWeight;
  const index = geometry.index.array, samples = [];
  const normal = plane?.normal;
  const distance = plane
    ? i => normal.x * pos.getX(i) + normal.y * pos.getY(i) + normal.z * pos.getZ(i) + plane.constant
    : i => pos.getY(i) - y;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i+1], c = index[i+2];
    const da = distance(a), db = distance(b), dc = distance(c);
    if (Math.min(da,db,dc) > 0 || Math.max(da,db,dc) <= 0) continue;
    const weight = (arm.getX(a) + arm.getX(b) + arm.getX(c)) / 3;
    if (part === "arm" ? weight < .58 : weight > .42) continue;
    if (part !== "torso" && pos.getX(a) + pos.getX(b) + pos.getX(c) < 0) continue;
    function edge(first, second, d1, d2) {
      if ((d1 > 0) === (d2 > 0)) return;
      const t = d1 / (d1-d2);
      samples.push([lerp(pos.getX(first), pos.getX(second), t), lerp(pos.getZ(first), pos.getZ(second), t)]);
    }
    edge(a,b,da,db); edge(b,c,db,dc); edge(c,a,dc,da);
  }
  // The arm hangs below the shoulder, so projection onto XZ preserves the
  // convex outline. Lift its corners back into the plane before measuring.
  return convexHull(samples).map(([x,z]) =>
    new Vector3(x, plane ? -(normal.x*x + normal.z*z + plane.constant) / normal.y : y, z));
}

export function mannequinTape(geometry, y, part = "torso", plane) {
  return tapeLength(mannequinTapeContour(geometry, y, part, plane));
}

function tapeLength(ring) {
  return ring.reduce((total, p, i) => total + p.distanceTo(ring[(i+1) % ring.length]), 0);
}

// Lowest point of the skin between the legs in the sagittal plane. The
// source landmark is approximate and can lie between two mesh vertices.
function sourceForkHeight(geometry) {
  const pos = geometry.attributes.position, index = geometry.index.array;
  let lowest = Infinity;
  for (let i = 0; i < index.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = index[i+j], b = index[i+(j+1)%3];
      const ax = pos.getX(a), bx = pos.getX(b);
      if ((ax > 0) === (bx > 0)) continue;
      lowest = Math.min(lowest, lerp(pos.getY(a), pos.getY(b), ax / (ax-bx)));
    }
  }
  return lowest;
}

export function fitAnatomicalGeometry(geometry, source, d, body) {
  const pos = geometry.attributes.position, weights = geometry.attributes.armWeight;
  const rest = pos.array.slice();
  const levels = source.levels, statureScale = d.height / (levels.crown - levels.floor);
  const legs = mannequinLegLevels(d), crown = legs.floor + d.height;
  const targetNeckBase = Math.min(body.neckBase, crown - d.height * .108);
  const shoulderLevel = Math.min(body.shoulderLevel, targetNeckBase - .5);
  const acromionY = levels.shoulder + source.arms.at(-1).rz * .5;
  // Divide the available shoulder-to-crown height in the proportions of the
  // source. A steeper reference shoulder must not tuck the chin into the chest.
  const chinFraction = (levels.chin - acromionY) / (levels.crown - acromionY);
  const chin = Math.max(lerp(shoulderLevel, crown, chinFraction),
    targetNeckBase + (levels.chin - levels.neckBase) * statureScale,
    crown - d.height * (d.profile === "enfant" ? .148 : .13));
  const neckY = lerp(targetNeckBase, chin, (levels.neck - levels.neckBase) / (levels.chin - levels.neckBase));
  const hip = source.torso[0];
  const thigh = source.legs.find(r => r.key === "thigh");
  const sections = body.sections.map(r => ({...r}));
  const hipY = sections.find(r => r.key === "hip").y;
  const thighY = Math.max(lerp(legs.crotch, legs.knee, .65), Math.min(
    legs.crotch - (levels.crotch - levels.thigh) * statureScale,
    hipY - (hip.y - thigh.y) * statureScale,
  ));
  const waist = source.torso.find(r => r.key === "waist");
  const pelvicAxisZ = lerp(hip.cz, waist.cz, .70);
  const upperThighY = thigh.y - (hip.y - thigh.y) * .7;
  const standingHipShift = (waist.cz - hip.cz) * statureScale / 3;
  // The smaller hip tape can be taken at different depths down the pelvis.
  // Sample the base at that relative height before fitting its circumference.
  // Otherwise a low tape compresses the iliac crest into a narrow ledge.
  const highHipY = sections.find(r => r.key === "highHip").y;
  const sourceHighHipY = lerp(waist.y, hip.y, highHipY / hipY);
  function referenceTape(key, y) {
    const tape = mannequinTapeContour(geometry, y);
    const box = new Box3().setFromPoints(tape);
    const centre = box.getCenter(new Vector3());
    return {key, y, cx: centre.x, cz: centre.z, rz: (box.max.z - box.min.z) / 2,
      circumference: tapeLength(tape)};
  }
  const sourceHighHip = referenceTape("highHip", sourceHighHipY);
  const upperBust = referenceTape("upperBust", upperBustHeight(levels.underarm, acromionY));
  const ribScale = d.upperBust / upperBust.circumference;
  const hipScale = d.hip / hip.circumference;
  const neck = source.torso.find(r => r.key === "neck");
  const headForward = (neck.cz - source.joints.shoulder[2]) * statureScale;
  const neckScale = d.neck / neck.circumference;
  const shoulderScale = d.shoulder / (2 * source.joints.shoulder[0]);
  const headScale = lerp(statureScale * (d.profile === "enfant" ? 1.15 : 1),
    (crown - chin) / (levels.crown - levels.chin), .5) * 1.035;

  const torsoRows = sections.map(section => {
    const r = section.key === "highHip" ? sourceHighHip : section.key === "upperBust" ? upperBust
      : source.torso.find(r => r.key === section.key);
    return {key: r.key, y: r.y, targetY: section.y, scale: section.circumference / r.circumference,
      cx: r.cx, cz: r.cz, target: section.circumference};
  });
  const waistRow = torsoRows.find(r => r.key === "waist");
  torsoRows.push(
    {y: acromionY, targetY: shoulderLevel, cx: 0, cz: 1.1, scale: shoulderScale},
    {y: levels.neckBase, targetY: targetNeckBase, cx: 0, cz: neck.cz, scale: neckScale},
    {key: "neck", y: levels.neck, targetY: neckY, cx: neck.cx, cz: neck.cz, scale: neckScale, target: d.neck},
    {y: levels.chin, targetY: chin, cx: 0, cz: neck.cz, scale: headScale},
    {y: levels.crown, targetY: crown, cx: 0, cz: neck.cz, scale: headScale},
  );
  const targetJoints = armLandmarks(d);
  const armRows = source.arms.map(r => {
    const target = r.key === "elbow" ? null : d[r.key];
    const scale = r.key === "elbow" ? lerp(d.wrist / source.arms[0].circumference,
      d.biceps / source.arms.at(-1).circumference, .66) : target / r.circumference;
    return {key: r.key, y: r.y, cx: r.cx, cz: r.cz, scale, target};
  });
  const [wrist, elbow, biceps] = armRows;
  const upperArmFraction = (biceps.y - elbow.y) / (acromionY - elbow.y);
  const bicepsCenter = targetJoints.elbow.clone().lerp(targetJoints.shoulder, upperArmFraction);
  // The centre of the soft tissue is offset from the upper-arm bone.
  // Keep the source offset when fitting a different shoulder breadth.
  const sourceShoulder = source.joints.shoulder;
  bicepsCenter.x += (biceps.cx - lerp(elbow.cx, sourceShoulder[0], upperArmFraction)) * biceps.scale;
  bicepsCenter.z += (biceps.cz - lerp(elbow.cz, sourceShoulder[2], upperArmFraction)) * biceps.scale;
  const armCenters = [targetJoints.wrist, targetJoints.elbow, bicepsCenter];
  const armTapePlanes = {
    wrist: new Plane().setFromNormalAndCoplanarPoint(
      targetJoints.elbow.clone().sub(targetJoints.wrist).normalize(), targetJoints.wrist),
    biceps: new Plane().setFromNormalAndCoplanarPoint(
      targetJoints.shoulder.clone().sub(targetJoints.elbow).normalize(), bicepsCenter),
  };
  armRows.forEach((r, i) => {
    const c = armCenters[i];
    Object.assign(r, {targetY: c.y, targetX: c.x, targetZ: c.z});
  });
  const sc = targetJoints.shoulder;
  armRows.push({y: acromionY, cx: source.joints.shoulder[0], cz: source.joints.shoulder[2],
    targetX: sc.x, targetY: sc.y, targetZ: sc.z, scale: lerp(biceps.scale, shoulderScale, .45)});
  const handScale = statureScale * (d.profile === "enfant" ? .94 : 1);
  const legRows = source.legs.map(r => {
    const targetY = r.key === "thigh" ? thighY : legs[r.key];
    const scale = d[r.key] / r.circumference;
    return {key: r.key, y: r.y, cx: r.cx, cz: r.cz, scale, target: d[r.key], targetY,
      targetX: Math.max(r.cx * hipScale, r.rx * scale * 1.025),
      targetZ: (r.cz - hip.cz) * statureScale};
  });
  legRows.unshift({...legRows[0], key: null, target: null, y: levels.floor, targetY: legs.floor, scale: statureScale});
  // No change of topology at the fork. Fade each leg into the pelvis with
  // both sides meeting at the very same middle vertices.
  const heightRows = [...legRows, ...torsoRows];
  const fork = {y: sourceForkHeight(geometry), targetY: legs.crotch};
  const saddleRows = [...legRows, fork, ...torsoRows].map(({y, targetY}) => ({y, targetY}));
  tangents(heightRows, ["targetY"]);
  tangents(saddleRows, ["targetY"]);
  const hand = new Vector3();
  function write() {
    tangents(legRows, ["scale","cx","cz","targetX","targetZ"]);
    tangents(armRows, ["scale","cx","cz","targetX","targetY","targetZ"]);
    tangents(torsoRows, ["scale","cx","cz"]);
    for (let i = 0; i < pos.count; i++) {
      const x = rest[3*i], y = rest[3*i+1], z = rest[3*i+2], side = x < 0 ? -1 : 1;
      const torsoScale = interpolate(torsoRows, y, "scale");
      let X = (x - interpolate(torsoRows, y, "cx")) * torsoScale;
      const sliceZ = interpolate(torsoRows, y, "cz");
      let Z = (z - sliceZ) * torsoScale - .48;
      let Y = interpolate(heightRows, y, "targetY");
      if (y < hip.y) {
        const scale = interpolate(legRows, y, "scale");
        const centreShift = interpolate(legRows, y, "targetX") - interpolate(legRows, y, "cx") * scale;
        const legX = x * scale + side * centreShift * MathUtils.smoothstep(Math.abs(x), 0, thigh.rx * .42);
        const legZ = interpolate(legRows, y, "targetZ") + (z - interpolate(legRows, y, "cz")) * scale - .48;
        const t = MathUtils.smoothstep(y, thigh.y, hip.y);
        X = lerp(legX, X, t);
        Z = lerp(legZ, Z, t);
      }
      // The centre of the lumbar section lies forward of the fullest hip.
      // Keep that sagittal curve when scaling the circumferences of the pelvis.
      const pelvis = MathUtils.smoothstep(y, levels.knee, thigh.y)
        * (1 - MathUtils.smoothstep(y, waist.y, levels.shoulder));
      Z += pelvis * ((y <= waist.y ? sliceZ : waist.cz) - pelvicAxisZ) * statureScale;
      if (y > upperThighY && y < waist.y) {
        // Bring the pelvis over the thighs for the standing fitting pose.
        // Translating each section preserves its tape and the gluteal fold.
        const seat = MathUtils.smoothstep(y, upperThighY, hip.y)
          * (1 - MathUtils.smoothstep(y, hip.y, waist.y));
        Z += seat * standingHipShift;
      }
      if (y > waist.y && y < levels.neckBase) {
        // Fit the rib cage in its standing posture. A change at the fullest
        // bust affects the front and sides; it must not emboss a horizontal
        // band across the shoulder blades or the abdomen.
        const cage = 1 - MathUtils.smoothstep(y, levels.shoulder, levels.neckBase);
        const rise = MathUtils.smoothstep(y, waist.y, upperBust.y);
        const axisZ = lerp(waist.cz, upperBust.cz, rise);
        const baseScale = lerp(waistRow.scale, ribScale, rise);
        const front = MathUtils.smoothstep(z, axisZ, axisZ + upperBust.rz);
        const bust = MathUtils.smoothstep(y, levels.underBust, levels.chest);
        const depthScale = lerp(baseScale, torsoScale, front * bust * (d.profile === "femme" ? .75 : .30));
        const ribZ = (axisZ - pelvicAxisZ) * statureScale + (z - axisZ) * depthScale - .48;
        Z = lerp(Z, ribZ, cage);
      }
      if (y > levels.knee && y < levels.highHip) {
        // Anchor the entire medial saddle, including its rear edge. Fade
        // earlier at the back so the buttocks retain their natural height.
        const front = MathUtils.smoothstep((z - hip.cz) / hip.rz, -.48, .42);
        const medial = 1 - MathUtils.smoothstep(Math.abs(x) / hip.rx, .12, lerp(.40, .88, front));
        if (medial > 0) Y = lerp(Y, interpolate(saddleRows, y, "targetY"), medial);
      }
      const weight = weights.getX(i);
      if (weight > 0) {
        if (y < wrist.y) {
          hand.set((Math.abs(x)-wrist.cx) * handScale + wrist.targetX,
            (y-wrist.y) * handScale + wrist.targetY, (z-wrist.cz) * handScale + wrist.targetZ);
          // Keep the wrist continuous as the hand tapers into the palm.
          const t = MathUtils.smoothstep(y, wrist.y - 3.5, wrist.y);
          hand.x += (Math.abs(x)-wrist.cx) * (wrist.scale-handScale) * t;
          hand.z += (z-wrist.cz) * (wrist.scale-handScale) * t;
        } else {
          const scale = interpolate(armRows, y, "scale");
          hand.set(interpolate(armRows, y, "targetX") + (Math.abs(x)-interpolate(armRows, y, "cx")) * scale,
            interpolate(armRows, y, "targetY") + Math.max(0, y-acromionY) * statureScale,
            interpolate(armRows, y, "targetZ") + (z-interpolate(armRows, y, "cz")) * scale);
        }
        X = lerp(X, side * hand.x, weight);
        Y = lerp(Y, hand.y, weight);
        Z = lerp(Z, hand.z, weight);
      }
      pos.setXYZ(i, X, Y, Z);
    }
  }
  write();
  const shoulderDelta = shoulderDisplacement(geometry, rest, source, d, sc, acromionY, targetNeckBase);
  // Carry the fitted collar and head forward together after registering the
  // shoulder surface, so the collarbones and the throat share one smooth bend.
  for (let i = 0; i < rest.length; i += 3) {
    const y = rest[i+1];
    if (y <= upperBust.y) continue;
    const medial = 1 - MathUtils.smoothstep(Math.abs(rest[i]), neck.rx * 1.5, source.joints.shoulder[0]);
    const advance = headForward * medial * MathUtils.smoothstep(y, upperBust.y, levels.neck);
    const collar = medial * MathUtils.smoothstep(y, upperBust.y, acromionY)
      * (1 - MathUtils.smoothstep(y, levels.neck, levels.chin));
    const referenceZ = (rest[i+2] - neck.cz) * neckScale + headForward - .48;
    shoulderDelta[i+2] += advance + collar * (referenceZ - pos.array[i+2] - advance);
  }

  // Recover the tape length on the *interpolated triangles*, including at
  // sections that fall between vertices. A single scale of the base cage
  // cannot account for differing hip depth, bust height and arm length.
  const regions = [[torsoRows,"torso"],[legRows,"leg"],[armRows,"arm"]];
  for (let pass = 0; ; pass++) {
    write();
    for (let i = 0; i < shoulderDelta.length; i++) pos.array[i] += shoulderDelta[i];
    if (pass === 20) break;
    let err = 0;
    for (const [rows, part] of regions) {
      for (const r of rows) {
        if (!r.key || !r.target) continue;
        const actual = mannequinTape(geometry, r.targetY, part, armTapePlanes[r.key]);
        if (!actual) continue;
        err = Math.max(err, Math.abs(actual - r.target));
        r.scale *= clamp(r.target / actual, .80, 1.25);
      }
    }
    if (err < .022) break;
  }
  geometry.userData.measurementLevels = Object.fromEntries(regions.flatMap(([rows]) =>
    rows.filter(r => r.key && r.target).map(r => [r.key, r.targetY])));
  geometry.userData.armTapePlanes = armTapePlanes;
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
