import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Uint8BufferAttribute, Vector3 } from "three";
import { fitClothing, skinSections } from "../web/mannequin-contact.js";

import { makeAnatomicalMannequin } from "../web/mannequin-anatomical.js";
import { makeShirt, makeTrousers } from "../web/garment-scene.js";
import { dimensions, mannequinLegLevels, modelBody } from "../web/mannequin-measurements.js";

test("cloth, stitching and interactive anchors move together over the measured skin", () => {
  const ring = radius => new CylinderGeometry(radius, radius, 10, 72, 10, true);
  const skin = new Mesh(ring(9), new MeshBasicMaterial());
  const original = skin.geometry.attributes.position.array.slice();
  skin.geometry.setAttribute("region", new Uint8BufferAttribute(new Uint8Array(original.length / 3), 1));
  const fabric = new MeshBasicMaterial();
  fabric.userData.reversibleCloth = true;
  const panel = new Mesh(ring(8), fabric);
  const seam = new Mesh(ring(8.15), new MeshBasicMaterial());
  const garment = new Group();
  garment.add(panel, seam);
  const sampling = {at: () => new Vector3(0, 0, 8)};
  fitClothing(garment, sampling, {garment:"skirt"}, skinSections(skin, -10), -10);
  const frontAtWaist = mesh => new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, 73 * 5);
  assert.ok(frontAtWaist(panel).z > 9);
  assert.ok(Math.abs(frontAtWaist(seam).z - frontAtWaist(panel).z - .15) < .001);
  assert.ok(sampling.at().distanceTo(frontAtWaist(panel)) < .001);
  assert.deepEqual(skin.geometry.attributes.position.array, original);
});

test("worn trouser panels cover the fork and the calves of the measured legs", () => {
  const d = dimensions({garment: "trousers", profile: "homme", patternId: "five-pocket-jeans"});
  const legs = mannequinLegLevels(d);
  const cloth = new MeshBasicMaterial({side: DoubleSide});
  cloth.userData.reversibleCloth = true;
  const pal = Object.fromEntries(["body","fabric","seam","thread","belt","pocket","topstitch","button","darkMetal"]
    .map(name => [name, name === "fabric" ? cloth : new MeshBasicMaterial({side: DoubleSide})]));
  const skin = makeAnatomicalMannequin(new Group(), d, pal, modelBody(d));
  const charts = skinSections(skin, legs.crotch);
  const rightLeg = charts.get("rightLeg");
  const clothes = new Group();
  const fabric = makeTrousers(clothes, d, pal, null, {legs, rightLeg, trunk: charts.get("trunk")});
  fitClothing(clothes, fabric, d, charts, legs.crotch);
  for (const fraction of [.45,.65,.82]) {
    const y = Math.round(legs.crotch + fraction * (legs.ankle - legs.crotch));
    const {x} = rightLeg.get(y);
    for (const side of [-1,1]) covered(side*x, y);
  }
  for (const offset of [1.6, -.85, -1.35])
    for (const x of [-.25, .25]) covered(x, legs.crotch + offset, offset < 0);
  // The fly bridges the two thighs. Under the seat, a vertical strip of
  // cloth rolls toward the leg without an abrupt horizontal fold.
  const flyY = legs.crotch - .6;
  assert.ok(surfaceZ(.13*d.thigh, flyY, 1) - surfaceZ(0, flyY, 1) < 3.2);
  const foldY = legs.crotch - 3.5;
  const seatChange = surfaceZ(.11*d.thigh, foldY-1, -1) - surfaceZ(.11*d.thigh, foldY, -1);
  assert.ok(Math.abs(seatChange) < 1.5);
  function surfaceZ(x, y, side) {
    const ray = new Raycaster(new Vector3(x,y,side*100), new Vector3(0,0,-side));
    return ray.intersectObjects(fabric.panels)[0].point.z;
  }
  function covered(x,y, betweenLegs = false) {
    for (const sign of [-1,1]) {
      const ray = new Raycaster(new Vector3(x,y,sign*100), new Vector3(0,0,-sign));
      const bodyHit = ray.intersectObject(skin)[0];
      const clothHit = ray.intersectObjects(fabric.panels)[0];
      assert.ok(clothHit, "missing cloth at "+[x,y,sign]);
      // The fly must bridge the gap below the anatomical fork, including
      // where there is only air behind the panel.
      if (!betweenLegs) assert.ok(bodyHit, "missing skin at "+[x,y,sign]);
      if (bodyHit) assert.ok(clothHit.distance < bodyHit.distance, "uncovered at "+[x,y,sign]);
    }
  }
});

test("the sewn sleeve cap covers the fitted deltoid from the front and back", () => {
  const jacket = JSON.parse(readFileSync(new URL("../public/vendor-patterns/jaeger.json", import.meta.url)));
  const shirt = {profile: "femme", garment: "shirt"};
  const cloth = new MeshBasicMaterial({side: DoubleSide});
  cloth.userData.reversibleCloth = true;
  const trim = new MeshBasicMaterial({side: DoubleSide});
  const palette = {body: trim, fabric: cloth, lining: cloth, pocket: cloth, lapel: cloth,
    belt: cloth, seam: trim, thread: trim, button: trim, darkMetal: trim};
  for (const project of [shirt, jacket]) {
    const d = dimensions(project), body = modelBody(d), fork = mannequinLegLevels(d).crotch;
    if (project.draft) d.length = project.draft.bodyLength ?? project.draft.length;
    const skin = makeAnatomicalMannequin(new Group(), d, palette, body);
    const garment = new Group();
    const fabric = makeShirt(garment, d, palette, project.draft);
    fitClothing(garment, fabric, d, skinSections(skin, fork, d), fork);
    for (const {underLeaf, topLeaf} of fabric.collarLayers ?? []) {
      // The centre-back roll exposes the upper cloth all the way to its edge.
      for (const down of [1.5, 2, 2.5]) {
        const x = Math.sign(topLeaf.geometry.attributes.position.getX(0)) * 3;
        const ray = new Raycaster(new Vector3(x, d.neckBase-down, -100), new Vector3(0,0,1));
        const outer = ray.intersectObject(topLeaf)[0], inner = ray.intersectObject(underLeaf)[0];
        assert.ok(outer && inner && outer.distance < inner.distance, "underside showing at the nape");
      }
    }
    if (d.garment === "jacket") {
      // The collar crosses the sloping trapezius away from the silhouette.
      for (const sign of [-1, 1]) for (const fraction of [.205, .225, .245]) {
        const ray = new Raycaster(new Vector3(sign * fraction * d.shoulder, 100, -d.neck * .078),
          new Vector3(0, -1, 0));
        const bodyHit = ray.intersectObject(skin)[0];
        const collar = ray.intersectObjects(garment.children)[0];
        assert.ok(bodyHit && collar && collar.distance < bodyHit.distance, "skin through jacket collar");
      }
    }
    const shoulder = d.shoulder / 2;
    for (const fraction of [.7, .8, .9]) {
      const x = fraction * shoulder;
      const top = objects => {
        let height = -Infinity;
        for (let z = -d.neck*.35; z <= d.neck*.25; z += .5) {
          const ray = new Raycaster(new Vector3(x, 100, z), new Vector3(0, -1, 0));
          const hit = ray.intersectObjects(objects)[0];
          if (hit) height = Math.max(height, hit.point.y);
        }
        return height;
      };
      const gap = top(garment.children) - top([skin]);
      assert.ok(gap > -.05 && gap < 1.6, `${d.garment} floats ${gap} cm at the shoulder crest`);
    }
    for (const across of [.82, .94, 1.03]) for (const up of [.45, .6, .75]) {
      const x = shoulder * across, y = body.underarm + (body.shoulderLevel - body.underarm) * up;
      for (const side of [-1, 1]) {
        const ray = new Raycaster(new Vector3(x, y, side * 100), new Vector3(0, 0, -side));
        const bodyHit = ray.intersectObject(skin)[0];
        const clothHit = ray.intersectObjects(garment.children)[0];
        assert.ok(bodyHit && clothHit && clothHit.distance < bodyHit.distance,
          `${d.garment} at (${x}, ${y}), direction ${side}, skin ${bodyHit?.distance}, garment ${clothHit?.distance}`);
      }
    }
  }
});

test("the mounted overshirt retains the orientation of its collar and back yoke", () => {
  const d = dimensions({profile: "femme", garment: "shirt", patternId: "overshirt",
    settings: {length: 72, ease: 24, hipEase: 16}});
  const cloth = new MeshBasicMaterial({side: DoubleSide});
  cloth.userData.reversibleCloth = true;
  const trim = new MeshBasicMaterial({side: DoubleSide});
  const pal = {body: trim, fabric: cloth, lining: cloth, pocket: cloth, lapel: cloth,
    belt: cloth, seam: trim, thread: trim, button: trim, darkMetal: trim};
  const skin = makeAnatomicalMannequin(new Group(), d, pal, modelBody(d));
  const garment = new Group();
  const fabric = makeShirt(garment, d, pal, {armholeDepth: 23.1, waistY: 42, style: {
    yokeDepth: 11.6, shoulderExtension: 4, shoulderDrop: 4.7, sleeveBicep: 32.6}});
  const pieces = garment.children.filter(mesh => ["front", "back-yoke", "collar", "stand"].includes(mesh.userData.patternPiece));
  assert.deepEqual(new Set(pieces.map(mesh => mesh.userData.patternPiece)), new Set(["front","back-yoke","collar","stand"]));
  const originals = pieces.map(mesh => mesh.geometry.attributes.position.clone());
  const fork = mannequinLegLevels(d).crotch;
  fitClothing(garment, fabric, d, skinSections(skin, fork, d), fork);

  function faceNormal(positions, a, b, c) {
    const origin = new Vector3().fromBufferAttribute(positions, a);
    return new Vector3().fromBufferAttribute(positions, b).sub(origin)
      .cross(new Vector3().fromBufferAttribute(positions, c).sub(origin));
  }
  for (const [j, mesh] of pieces.entries()) {
    const indices = mesh.geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const reference = faceNormal(originals[j], a, b, c);
      const worn = faceNormal(mesh.geometry.attributes.position, a, b, c);
      assert.ok(reference.lengthSq() > 1e-12 && reference.dot(worn) > 0,
        `collapsed or reversed triangle on ${mesh.userData.patternPiece}`);
    }
  }
});
