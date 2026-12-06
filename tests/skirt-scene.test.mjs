import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { ellipse } from "../web/garment-scene-geometry.js";
import { mountSkirt } from "../web/garment-scene-skirt-fit.js";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { fitAnatomicalGeometry } from "../web/mannequin-fit.js";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";

test("the skirt hangs from its finished waist and bridges the lower seat", () => {
  for (const profile of ["femme", "homme", "enfant"]) {
    const {source, geometry} = createMannequinBase(profile);
    const measured = dimensions({profile});
    fitAnatomicalGeometry(geometry, source, measured, modelBody(measured));
    for (const waistband of [true, false]) {
      const d = dimensions({profile, garment: "skirt", settings: {waistband, length: 60}});
      const draft = {hipY: d.hipDepth - d.beltHeight, finishedWaist: d.waist + 4, finishedHip: d.hip + 4};
      const mount = mountSkirt(d, draft, geometry);
      const [wx, wz] = ellipse(draft.finishedWaist, 1.4);
      const [, hz] = ellipse(draft.finishedHip, 1.48);
      const waist = Array.from({length: 96}, (_, i) => {
        const a = i * 2 * Math.PI / 96;
        return mount(new Vector3(wx * Math.sin(a), 0, wz * Math.cos(a)));
      });
      assert.equal(waist[0].y + d.beltHeight, 0);
      const perimeter = waist.reduce((sum, p, i) => sum + p.distanceTo(waist[(i + 1) % waist.length]), 0);
      assert.ok(Math.abs(perimeter - draft.finishedWaist) < 1, profile + " skirt waist");
      const seat = mount(new Vector3(0, -draft.hipY, -hz - .3));
      const hem = mount(new Vector3(0, -d.length, -hz - .3));
      assert.equal(hem.y, -60);
      assert.ok(hem.z <= seat.z + .4, profile + " fabric pulled under the buttocks");
      const flared = mount(new Vector3(0, -d.length, -hz - .3 - 3));
      assert.ok(Math.abs(flared.z - hem.z + 3) < 1e-6);
    }
  }
});
