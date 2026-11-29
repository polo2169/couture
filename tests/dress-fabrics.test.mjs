import test from "node:test";
import assert from "node:assert/strict";
import { Group, MeshBasicMaterial, Vector3 } from "three";
import { makeDress } from "../web/garment-scene-dress.js";

function palette() {
  return Object.fromEntries(["fabric", "lining", "seam", "thread", "darkMetal", "pocket"]
    .map(key => [key, new MeshBasicMaterial()]));
}
const garment = { profile: "femme", top: 44, length: 100, chest: 92, waist: 72, hip: 96,
  hipDepth: 20, neck: 36, shoulder: 38, waistToArmpit: 17, s: {} };
const form = { coords(a,y,lift=0) { return new Vector3((15+lift)*Math.sin(a), y, (10+lift)*Math.cos(a)); } };

for (const model of ["strapless-dress", "strappy-dress"]) {
  test(model + " shows the lining patterns alone on the inside", () => {
    const decoy = palette(), lining = palette(), accent = palette();
    const pal = { ...decoy, layers: {lining}, pieces: {
      "lining/side-front": accent, "lining/lining-front": accent, "fabric/side-front": decoy,
    }};
    const g = {...garment, patternId:model}, result = makeDress(new Group(), g, pal, null, form);
    assert.ok(result.panels.every(p => p.userData.patternMaterial === "fabric"));
    pal.liningView = true;
    const inside = makeDress(new Group(), g, pal, null, form).panels;
    const ids = new Set(inside.map(p => p.userData.patternPiece));
    assert.deepEqual(ids, new Set(model === "strappy-dress"
      ? ["lining-front", "lining-back"] : ["side-front", "front", "side-back", "back"]));
    for (const p of inside) {
      assert.equal(p.userData.patternMaterial, "lining");
      assert.equal(p.material, ["lining-front","side-front"].includes(p.userData.patternPiece) ? accent.lining : lining.lining);
      p.geometry.computeBoundingBox();
      assert.ok(p.geometry.boundingBox.min.y >= -1e-5, "upper lining ends at the waist");
      assert.ok(p.geometry.getAttribute("position").array.every(Number.isFinite));
    }
  });
}
