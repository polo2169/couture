import test from "node:test";
import assert from "node:assert/strict";
import { DoubleSide, Group, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { dimensions, mannequinLegLevels, modelBody } from "../web/mannequin-measurements.js";
import { makeAnatomicalMannequin } from "../web/mannequin-anatomical.js";
import { fitClothing, skinSections } from "../web/mannequin-contact.js";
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

for (const profile of ["femme", "homme", "enfant"]) {
  test("gathered dress has a continuous shoulder seam and clears the neck and upper body: " + profile, () => {
    const d = dimensions({garment: "dress", patternId: "gathered-dress", profile});
    const pal = palette();
    pal.body = new MeshBasicMaterial({side: DoubleSide});
    pal.fabric.userData.reversibleCloth = true;
    const body = modelBody(d), skin = makeAnatomicalMannequin(new Group(), d, pal, body);
    const group = new Group(), fabric = makeDress(group, d, pal, null, body, skin.geometry);
    const fork = mannequinLegLevels(d).crotch;
    fitClothing(group, fabric, d, skinSections(skin, fork, d), fork);

    const bodice = fabric.panels.filter(p => ["front", "back"].includes(p.userData.patternPiece));
    const tops = bodice.map(panel => {
      const positions = panel.geometry.attributes.position;
      const {across} = panel.geometry.userData.fabricGrid;
      return Array.from({length: across+1}, (_, i) =>
        new Vector3().fromBufferAttribute(positions, positions.count-across-1+i));
    });
    for (const [front, back] of [[tops[0],tops[1]], [tops[3],tops[2]]]) {
      const seam = front.filter(p => back.some(q => q.distanceToSquared(p) < 1e-8));
      assert.ok(seam.length > front.length / 2);
      assert.ok(seam[0].distanceTo(seam.at(-1)) > d.shoulder * .15);
    }
    const origin = new Vector3(0, d.underarmY * .64, -.6), ray = new Raycaster();
    let shoulderProbes = 0, neckProbes = 0;
    for (const panel of bodice) {
      const {index, attributes} = panel.geometry;
      for (let i = 0; i < index.count; i += 3) {
        const [a,b,c] = [0,1,2].map(k => new Vector3().fromBufferAttribute(attributes.position, index.getX(i+k)));
        const centre = a.clone().add(b).add(c).multiplyScalar(1/3);
        if (centre.y < fabric.bodiceMountY + 2) continue;
        const direction = centre.clone().sub(origin).normalize();
        assert.ok(b.sub(a).cross(c.sub(a)).dot(direction) > 0, "fabric folded over on itself");
        if (i % 57) continue;
        const neck = centre.y > d.neckBase - d.height * .026 && Math.abs(centre.x) < d.neck * .32;
        const shoulder = centre.y > d.underarmY + 4 && Math.abs(centre.x) >= d.neck * .21;
        if (!neck && !shoulder) continue;
        ray.set(origin, direction);
        const hit = ray.intersectObject(skin)[0];
        assert.ok(hit && centre.distanceTo(origin) - hit.distance > .05, "skin crosses a sewn panel");
        if (neck) neckProbes++;
        if (shoulder) shoulderProbes++;
      }
    }
    assert.ok(shoulderProbes > 70 && neckProbes > 12);
  });
}
