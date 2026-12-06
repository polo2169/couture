import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { Group, MeshBasicMaterial, Vector3 } from "three";
import { shirtSurface } from "../web/garment-scene-shirt.js";
import { armLandmarks } from "../web/mannequin-pose.js";
import { bodiceHeights } from "../web/garment-scene-geometry.js";
import { PROFILES } from "../web/catalog.js";

function palette() {
  const names = ["fabric", "lining", "seam", "thread", "pocket", "belt", "body", "lapel", "button", "darkMetal"];
  return Object.fromEntries(names.map(key => [key, new MeshBasicMaterial()]));
}

test("the worn bodice and the pattern share the same neckline, armhole and waist marks", () => {
  const {yAtDepth, depthAtY} = bodiceHeights({top: 47 / .9, neckBase: 39.4, waistToArmpit: 21, underarmY: 17.5});
  for (const [cutDepth, worldHeight] of [[0,39.4],[26,17.5],[47,0],[64,-17]]) {
    assert.ok(Math.abs(yAtDepth(cutDepth) - worldHeight) < 1e-6);
    assert.ok(Math.abs(depthAtY(worldHeight) - cutDepth) < 1e-6);
  }
  const shaped = bodiceHeights({top: 47/.9, neckBase: 39.4, waistToArmpit: 21, underarmY: 17.5}, 45.7);
  assert.equal(shaped.yAtDepth(45.7), 0);
  assert.equal(shaped.depthAtY(-10), 55.7);
  assert.ok(Math.abs(shaped.depthAtY(shaped.yAtDepth(18)) - 18) < 1e-6);
});

test("the sewn cuffs end at the measured wrists for short and long arms and dropped shoulders", () => {
  for (const [profile, armLength, shoulderToElbow] of [
    ["enfant", 41, 22], ["femme", 66, 35], ["homme", 58, 31],
  ]) {
    const ref = PROFILES[profile];
    const d = {...ref, profile, armLength, shoulderToElbow, garment: "shirt", patternId: "overshirt",
      top: ref.hpsToWaistBack / .9, length: ref.height * .4, s: {}};
    const group = new Group();
    shirtSurface(group, d, palette(), {style: {shoulderExtension: 3.5, sleeveLength: armLength - 3.8}});
    const {shoulder, elbow, wrist} = armLandmarks(d);
    assert.ok(Math.abs(shoulder.distanceTo(elbow) - shoulderToElbow) < .001);
    assert.ok(Math.abs(elbow.distanceTo(wrist) - (armLength - shoulderToElbow)) < .001);
    const cuffs = group.children.filter(p => p.userData.patternPiece === "cuff");
    assert.equal(cuffs.length, 2);
    for (const cuff of cuffs) {
      assert.equal(cuff.userData.mannequinRegion, "arm");
      const positions = cuff.geometry.getAttribute("position");
      const {across} = cuff.geometry.userData.fabricGrid;
      const centre = new Vector3();
      for (let i = 0; i < across; i++) centre.add(new Vector3().fromBufferAttribute(positions, i));
      centre.divideScalar(across);
      centre.x = Math.abs(centre.x);
      assert.ok(centre.distanceTo(wrist) < .01, profile + " cuff misses wrist");
    }
  }
});

for (const [garment, model] of [["jacket", "jaeger"], ["waistcoat", "wahid"]]) {
  test(garment + " uses a separate back lining and retains the outer cloth facing inside", () => {
    const ref = JSON.parse(readFileSync(new URL("../public/vendor-patterns/" + model + ".json", import.meta.url)));
    const lining = palette(), facing = palette(), blue = palette(), red = palette();
    const materials = {...palette(), layers: { lining }, pieces: {
      "lining/back": red, "fabric/back": blue, "fabric/frontFacing": facing,
    }};
    const d = {...ref.measures, garment, profile: ref.profile, patternId: model, s: ref.settings,
      height: 178, top: ref.measures.hpsToWaistBack / .9, length: ref.draft.length};
    for (const inspectLining of [false, true]) {
      const group = new Group();
      shirtSurface(group, d, {...materials, liningView: inspectLining}, ref.draft);
      assert.ok(group.children.every(obj => !obj.userData.mannequinPart));
      const pieces = group.children.filter(m => m.userData.patternPiece);
      const back = pieces.filter(m => m.userData.patternPiece === "back");
      assert.ok(back.length);
      assert.ok(back.every(m => m.material === (inspectLining ? red.lining : blue.fabric)));
      if (inspectLining) {
        assert.ok(pieces.some(m => m.userData.patternPiece === "frontFacing" && m.material === facing.fabric));
        assert.ok(pieces.some(m => m.userData.patternPiece === "frontLining" && m.material === lining.lining));
      }
      if (garment === "jacket") {
        for (const id of ["side", "topsleeve", "undersleeve"]) {
          const panels = pieces.filter(m => m.userData.patternPiece === id);
          assert.ok(panels.length > 0, id);
          assert.ok(panels.every(m => m.material === (inspectLining ? lining.lining : materials.fabric)));
        }
      }
    }
  });
}
