import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { Group, MeshBasicMaterial } from "three";
import { shirtSurface } from "../web/garment-scene-shirt.js";

function palette() {
  const names = ["fabric", "lining", "seam", "thread", "pocket", "belt", "body", "linenSeam", "lapel", "button", "darkMetal"];
  return Object.fromEntries(names.map(key => [key, new MeshBasicMaterial()]));
}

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
