import test from "node:test";
import assert from "node:assert/strict";
import { Group, MeshBasicMaterial, Texture } from "three";
import { makeTrousers } from "../web/garment-scene.js";

function palette() {
  const cloth = new MeshBasicMaterial({ map: new Texture() });
  cloth.map.channel = 1;
  return Object.fromEntries(["fabric", "pocket", "thread", "seam", "topstitch", "belt"].map(key => [key, cloth]));
}

const garment = {
  garment: "trousers", patternId: "five-pocket-jeans", profile: "femme",
  length: 99, waist: 72, hip: 97, thigh: 54, rise: 26, beltHeight: 3,
  inseam: 76, hipDepth: 18, s: { pocket: true },
};
const seam = [[0, 0], [20.4, 0], [25.8, 15.76], [25.8, 22.18], [21, 99],
  [-1.95, 99], [-6.75, 22.18], [-.6, 18.2], [0, 15.76]];
const draft = {
  hipY: 15.76, crotchY: 22.18, finishedWaist: 74, finishedHip: 100,
  panels: ["front", "back"].map(id => ({ id, seam })),
  patchPocket: { outline: [[6.6, 10], [18.9, 10], [18.9, 20.2], [12.8, 23.1], [6.6, 20.2]] },
};

for (const contrast of [false, true]) {
  test(`bicolour jeans follow the wearer's side across the seat and pocket, contrast=${contrast}`, () => {
    const pal = palette(), left = palette(), right = palette(), pockets = palette();
    pal.zones = { "left-leg": left, "right-leg": right };
    if (contrast) pal.zones.pockets = pockets;
    const group = new Group();
    const body = makeTrousers(group, garment, pal, draft);
    const patches = group.children.filter(obj => obj.userData.zone === "pocket");
    assert.equal(patches.length, 2);
    for (const patch of patches) {
      patch.geometry.computeBoundingBox();
      const { min, max } = patch.geometry.boundingBox;
      const isLeft = min.x > 0;
      assert.ok(isLeft || max.x < 0, "pocket stays on its own side of centre back");
      assert.ok(max.x - min.x > 7 && max.y - min.y > 12);
      assert.equal(patch.material, contrast ? pockets.pocket : isLeft ? left.pocket : right.pocket);
    }
    for (const panel of body.panels) {
      panel.geometry.computeBoundingBox();
      const { min, max } = panel.geometry.boundingBox;
      assert.equal(panel.material, max.x > -min.x ? left.fabric : right.fabric);
      assert.ok(Array.from(panel.geometry.getAttribute("uv1").array).every(Number.isFinite));
    }
    // Vertical pocket edges should keep a continuous grain while crossing
    // the extra fabric of the flat back-fork extension.
    const positions = Array.from({ length: 14 }, (_, n) => body.panelPoint("back", 1, 6.6, 10+n));
    for (let i = 1; i < positions.length; i++)
      assert.ok(Math.abs(positions[i].x - positions[i-1].x) < .65, "sudden kink in pocket side");
    group.traverse(obj => {
      if (obj.geometry)
        assert.ok(obj.geometry.getAttribute("position").array.every(Number.isFinite), "finite waistband, seams and patch vertices");
    });
  });
}

test("a handed front, back yoke and patch each keep the cloth of their own pattern", () => {
  const pal = palette(), leftFront = palette(), yoke = palette(), patch = palette();
  pal.pieces = {
    "fabric/front:left-leg": leftFront,
    "fabric/back-yoke:right-leg": yoke,
    "fabric/back-patch:right-leg": patch,
  };
  const sewn = new Group();
  const fitted = makeTrousers(sewn, garment, pal, {
    ...draft, style: {backYokeSeam: [[0,9], [12,6], [25,4]]},
  });
  const byId = Object.fromEntries(fitted.panels.map(p => [p.userData.patternPiece, p]));
  assert.equal(byId["front:left-leg"].material, leftFront.fabric);
  assert.equal(byId["front:right-leg"].material, pal.fabric);
  assert.equal(byId["back:left-leg"].material, pal.fabric);
  assert.equal(byId["back:right-leg"].material, pal.fabric);
  const upper = byId["back-yoke:right-leg"];
  assert.equal(upper.material, yoke.fabric);
  upper.geometry.computeBoundingBox();
  assert.ok(upper.geometry.boundingBox.max.x < .01 && upper.geometry.boundingBox.min.y > -9.5);
  assert.equal(sewn.children.filter(p => p.userData.zone === "pocket" && p.material === patch.pocket).length, 1);
});
