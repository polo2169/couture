import assert from "node:assert/strict";
import test from "node:test";
import { Group, MeshBasicMaterial } from "three";
import { shirtSurface } from "../web/garment-scene-shirt.js";

test("both sewn sleeves trace the original cap, wrist and cuff fold in paper centimetres", () => {
  const d = {garment: "shirt", profile: "femme", patternId: "overshirt", top: 44, length: 72,
    chest: 92, waist: 72, hip: 96, hipDepth: 20, height: 168, neck: 36, shoulder: 38, armLength: 59, s: {}};
  const palette = Object.fromEntries(["fabric", "lining", "seam", "thread", "pocket", "belt", "button"].map(
    name => [name, new MeshBasicMaterial()]));
  const cap = [[-16, 12], [0, 0], [16, 12], [11, 49], [-11, 49]];
  const draft = {pieces: [
    {id: "sleeve", editSeam: cap, seam: [[-16,12],[0,0],[18,12],[11,49],[-11,49]]},
    {id: "cuff", seam: [[0,0],[22,0],[22,14],[0,14]]}
  ]};
  const group = new Group();
  shirtSurface(group, d, palette, draft);
  const panels = id => group.children.filter(m => m.userData.patternPiece === id);
  assert.equal(panels("sleeve").length, 2);
  for (const mesh of panels("sleeve")) {
    const {across, up} = mesh.geometry.userData.fabricGrid;
    const xy = mesh.geometry.getAttribute("patternXY");
    const capStart = up * (across + 1), capMid = capStart + across / 2;
    assert.deepEqual([xy.getX(capMid), xy.getY(capMid)], [0, 0]);
    assert.equal(Math.abs(xy.getX(capStart)), 16);
    assert.equal(xy.getY(capStart), 12);
    assert.equal(Math.abs(xy.getX(0)), 11);
    assert.equal(xy.getY(0), 49);
  }
  assert.equal(panels("cuff").length, 2);
  for (const mesh of panels("cuff")) {
    const xy = mesh.geometry.getAttribute("patternXY");
    assert.equal(xy.getY(0), 7);
    assert.equal(xy.getY(xy.count - 1), 0);
  }
});
