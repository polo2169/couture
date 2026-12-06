import assert from "node:assert/strict";
import test from "node:test";
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { fitAnatomicalGeometry, mannequinTape, mannequinTapeContour } from "../web/mannequin-fit.js";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { armLandmarks } from "../web/mannequin-pose.js";

const personalized = {height: 189, chest: 122, waist: 108, hip: 114, neck: 43, armLength: 67,
  wrist: 21, shoulder: 48, shoulderToElbow: 36, thigh: 72, highHip: 112, waistToHighHip: 14,
  upperBust: 117, underBust: 113, knee: 43, ankle: 29, inseam: 89, crotchToKnee: 49};
function close(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) < tolerance, label + ": " + actual + " vs " + expected);
}

// Raise a horizontal ray between the knees until it first hits skin. This
// locates the actual inseam origin on the fitted mesh from the front.
function measuredFork(geometry, knee) {
  const mesh = new Mesh(geometry, new MeshBasicMaterial({side: DoubleSide}));
  const probe = new Raycaster(new Vector3(.001, knee, geometry.boundingBox.max.z + 1), new Vector3(0,0,-1));
  let low = knee, high = 0;
  for (let i = 0; i < 17; i++) {
    const y = (low + high) / 2;
    probe.ray.origin.y = y;
    if (probe.intersectObject(mesh).length) high = y;
    else low = y;
  }
  mesh.material.dispose();
  return high;
}

test("the neck retains its forward position and the jaw clears the shoulders", () => {
  for (const profile of ["femme", "homme", "enfant"]) {
    const d = dimensions({profile}), {geometry, source} = createMannequinBase(profile);
    const rest = geometry.attributes.position.clone(), {levels} = source;
    const neck = source.torso.find(row => row.key === "neck");
    // Locate a point on the anterior half of the source chin belt and follow
    // that same point on the fitted skin, independently of the measured tapes.
    let chin = 0, distance = Infinity;
    for (let i = 0; i < rest.count; i++) {
      const dy = Math.abs(rest.getY(i) - levels.chin);
      if (rest.getZ(i) > neck.cz && dy < distance) { chin = i; distance = dy; }
    }
    fitAnatomicalGeometry(geometry, source, d, modelBody(d));
    const shoulder = armLandmarks(d).shoulder, acromionY = levels.shoulder + source.arms.at(-1).rz * .5;
    const reference = (rest.getY(chin) - acromionY) / (levels.crown - acromionY);
    const fitted = (geometry.attributes.position.getY(chin) - shoulder.y) / (geometry.boundingBox.max.y - shoulder.y);
    close(fitted, reference, .025, profile + " shoulder-to-chin proportion");

    const section = mannequinTapeContour(geometry, geometry.userData.measurementLevels.neck).map(p => p.z);
    const centre = (Math.min(...section) + Math.max(...section)) / 2;
    const projection = (neck.cz - source.joints.shoulder[2]) * d.height / (levels.crown - levels.floor);
    close(centre - shoulder.z, projection, projection * .25, profile + " forward neck position");

    // A bump at the base of the throat can leave the neck tape intact. Compare
    // the depth relief of the central skin between the collarbones and neck.
    const neckScale = d.neck / neck.circumference, displacement = [];
    for (let i = 0; i < rest.count; i++) {
      if (Math.abs(rest.getX(i)) > neck.rx * .5 || rest.getZ(i) < neck.cz ||
        rest.getY(i) < acromionY || rest.getY(i) > levels.neckBase) continue;
      displacement.push(geometry.attributes.position.getZ(i) - rest.getZ(i) * neckScale);
    }
    assert.ok(displacement.length > 2);
    assert.ok(Math.max(...displacement) - Math.min(...displacement) < .12 * neck.rz * neckScale,
      profile + " protruding throat");
    geometry.dispose();
  }
});

test("the posterior pelvis retains its lumbar curve, gluteal fold and continuous midline", () => {
  for (const profile of ["femme","homme","enfant"]) {
    const d = dimensions({profile}), body = modelBody(d);
    const {source, geometry} = createMannequinBase(profile), {levels} = source;
    const rest = geometry.attributes.position.clone(), hip = source.torso[0];
    fitAnatomicalGeometry(geometry, source, d, body);
    const pos = geometry.attributes.position;
    const statureScale = d.height / (levels.crown - levels.floor);
    function sectionDepth(y, part = "torso") {
      const depths = mannequinTapeContour(geometry, y, part).map(point => point.z);
      const back = Math.min(...depths);
      return {back, centre: (back + Math.max(...depths)) / 2};
    }
    const tape = geometry.userData.measurementLevels;
    const seat = sectionDepth(tape.hip), lumbar = sectionDepth(tape.waist);
    const sourceCurve = (source.torso.find(row => row.key === "waist").cz - hip.cz) * statureScale;
    const fittedCurve = (lumbar.centre - seat.centre) / sourceCurve;
    assert.ok(fittedCurve > .5 && fittedCurve < .85, profile + " standing pelvic tilt");
    const lowerSeat = sectionDepth((tape.hip + 2 * tape.thigh) / 3, "leg");
    assert.ok(seat.back < lowerSeat.back && lowerSeat.back < sectionDepth(tape.thigh, "leg").back,
      profile + " posterior contour from seat to thigh");
    // At the catalogue measurements this side seam tapers up from the hip.
    // A low upper-hip tape used to create a ledge on the child's iliac crest.
    let previousWidth = Infinity;
    for (let k = 0; k <= 4; k++) {
      const y = tape.hip + (tape.highHip - tape.hip) * k / 4;
      const width = Math.max(...mannequinTapeContour(geometry, y).map(p => p.x));
      assert.ok(width < previousWidth, profile + " outer hip at " + y);
      previousWidth = width;
    }

    // Follow two corresponding points on one buttock through the deformation.
    // The inseam acts on the saddle and must not flatten the posterior surface.
    function cheekAt(y) {
      let closest = 0, distance = Infinity;
      for (let i = 0; i < rest.count; i++) {
        const dz = rest.getZ(i) - (hip.cz - hip.rz);
        const score = (rest.getX(i) - .45 * hip.rx)**2 + (rest.getY(i) - y)**2 + dz**2;
        if (score < distance) { closest = i; distance = score; }
      }
      return closest;
    }
    const top = cheekAt(hip.y), fold = cheekAt(levels.crotch);
    const reference = (rest.getY(top)-rest.getY(fold)) * statureScale;
    assert.ok(pos.getY(top)-pos.getY(fold) > .76 * reference, profile + " compressed seat");
    for (let i = 0; i < rest.count; i++) {
      if (Math.abs(rest.getX(i)) < .13 && rest.getY(i) > levels.thigh && rest.getY(i) < hip.y)
        assert.ok(Math.abs(pos.getX(i)) < .20, profile + " displaced centre seam");
    }
  }
});

test("the fitted anatomical mesh follows the tape at the body and limb landmarks", () => {
  for (const [profile, measures] of [["femme", {}], ["homme", {}], ["enfant", {}], ["homme", personalized]]) {
    const d = dimensions({profile, measures}), body = modelBody(d);
    const {source, geometry} = createMannequinBase(profile);
    fitAnatomicalGeometry(geometry, source, d, body);
    const arm = armLandmarks(d);
    for (const [key, y] of Object.entries(geometry.userData.measurementLevels)) {
      const part = ["wrist","biceps"].includes(key) ? "arm" : ["thigh","knee","ankle"].includes(key) ? "leg" : "torso";
      const plane = geometry.userData.armTapePlanes[key];
      close(mannequinTape(geometry, y, part, plane), d[key], .049, profile + " / " + key);
      if (part === "arm") {
        const loop = mannequinTapeContour(geometry, y, part, plane);
        const axis = key === "wrist" ? arm.elbow.clone().sub(arm.wrist) : arm.shoulder.clone().sub(arm.elbow);
        axis.normalize();
        const centre = key === "wrist" ? arm.wrist : loop[0];
        for (const p of loop) close(p.clone().sub(centre).dot(axis), 0, .001, profile + " / " + key + " tape angle");
      }
    }
    const bounds = geometry.boundingBox;
    close(bounds.max.y - bounds.min.y, d.height, .005, profile + " / stature");
    const {ankle, knee} = geometry.userData.measurementLevels;
    const fork = measuredFork(geometry, knee);
    close(fork - ankle, d.inseam, .05, profile + " / skin inseam");
    close(fork - knee, d.crotchToKnee, .05, profile + " / skin fork to knee");
    close(arm.shoulder.x * 2, d.shoulder, .001, "shoulder breadth");
    close(arm.shoulder.distanceTo(arm.elbow), d.shoulderToElbow, .001, "shoulder to elbow");
    close(arm.elbow.distanceTo(arm.wrist) + d.shoulderToElbow, d.armLength, .001, "arm length");
  }
});

test("saved profiles accept missing optional entries and the UI's full hip-depth range", () => {
  const d = dimensions({profile:"femme", measures:{hipDepth:45, waist:null, knee:""}});
  assert.equal(d.hipDepth, 45);
  assert.equal(d.waist, 72);
  assert.ok(d.knee > 25);
  for (const [profile, height] of [["enfant",60],["homme",230]]) {
    const d = dimensions({profile, measures:{height}}), {source, geometry} = createMannequinBase(profile);
    fitAnatomicalGeometry(geometry, source, d, modelBody(d));
    close(geometry.boundingBox.max.y - geometry.boundingBox.min.y, height, .005, "stature at limits");
    assert.ok(geometry.attributes.normal.array.every(Number.isFinite));
  }
});

test("the upper back follows the rib cage while the front retains its bust relief", () => {
  for (const profile of ["femme","homme","enfant"]) {
    const d = dimensions({profile}), body = modelBody(d);
    const {source, geometry} = createMannequinBase(profile);
    fitAnatomicalGeometry(geometry, source, d, body);
    const mesh = new Mesh(geometry, new MeshBasicMaterial({side: DoubleSide}));
    function depth(x, y, side) {
      const ray = new Raycaster(new Vector3(x,y,side*100), new Vector3(0,0,-side));
      return ray.intersectObject(mesh)[0].point.z;
    }
    const {underBust, chest, upperBust} = geometry.userData.measurementLevels;
    // A ridge mirroring the full bust used to protrude from both shoulder blades.
    let previous = depth(.18*d.shoulder, underBust, -1);
    for (let i = 1; i <= 8; i++) {
      const current = depth(.18*d.shoulder, underBust + (upperBust-underBust)*i/8, -1);
      assert.ok(current <= previous + .15, profile + " ridge on upper back");
      previous = current;
    }
    if (profile === "femme") {
      assert.ok(depth(.19*d.shoulder, chest, 1) - depth(0, chest, 1) > 1, "flattened bust");
    }
  }
});

test("the surface behind the shoulder seam descends from the nape into the deltoid", () => {
  // Intersect the actual shoulder silhouette at two stations above the clavicle.
  // This catches a flattened shoulder even when the joint and all tapes still match.
  function slope(geometry, shoulderX) {
    const pos = geometry.attributes.position, index = geometry.index.array;
    function topAt(x) {
      let top = -Infinity;
      for (let i = 0; i < index.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const a = index[i+k], b = index[i+(k+1)%3], ax = pos.getX(a), bx = pos.getX(b);
          if ((ax > x) === (bx > x)) continue;
          const y = pos.getY(a) + (x-ax)/(bx-ax) * (pos.getY(b)-pos.getY(a));
          top = Math.max(top, y);
        }
      }
      return top;
    }
    return (topAt(shoulderX*.5) - topAt(shoulderX*.90)) / (shoulderX*.4);
  }
  for (const profile of ["femme","homme","enfant"]) {
    const d = dimensions({profile}), {geometry,source} = createMannequinBase(profile);
    const reference = slope(geometry, source.joints.shoulder[0]);
    fitAnatomicalGeometry(geometry, source, d, modelBody(d));
    const fitted = slope(geometry, d.shoulder / 2);
    assert.ok(fitted > reference * .75 && fitted < reference * 1.5, profile + " scapular slope " + fitted);
  }
});
