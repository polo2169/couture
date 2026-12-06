import { BufferAttribute, BufferGeometry, Mesh } from "three";
import female from "./assets/mannequin-female.json" with {type: "json"};
import male from "./assets/mannequin-male.json" with {type: "json"};
import { fitAnatomicalGeometry } from "./mannequin-fit.js";

// Human Base Meshes 1.4.1, Blender Studio (CC0). Rebuild locally with
// scripts/build-mannequin-bases.py. The app can open a saved project offline.
const bases = new Map();
function unpack(encoded, Type) {
  const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  return new Type(bytes.buffer);
}

export function createMannequinBase(profile) {
  if (!bases.has(profile)) {
    const child = profile === "enfant";
    const asset = profile === "femme" ? female : male;
    const position = Float32Array.from(unpack(asset.position, Int16Array), value => value / 100);
    if (child) {
      const depth = unpack(asset.childDepth, Int8Array);
      for (let i = 0; i < depth.length; i++) position[3 * i + 2] += depth[i] / 40;
    }
    const source = child ? {...asset.source, torso: asset.childTorso} : asset.source;
    bases.set(profile, {source, position,
      triangles: unpack(asset.triangles, Uint16Array),
      armWeight: unpack(asset.armWeight, Uint8Array),
      region: unpack(asset.region, Uint8Array),
    });
  }
  const base = bases.get(profile);
  const geometry = new BufferGeometry();
  // Only positions and normals change when a project fits the reference form.
  geometry.setAttribute("position", new BufferAttribute(base.position.slice(), 3));
  geometry.setAttribute("armWeight", new BufferAttribute(base.armWeight, 1, true));
  geometry.setAttribute("region", new BufferAttribute(base.region, 1));
  geometry.setIndex(new BufferAttribute(base.triangles, 1));
  return {geometry, source: base.source};
}

export function makeAnatomicalMannequin(parent, d, pal, body) {
  const {geometry, source} = createMannequinBase(d.profile);
  fitAnatomicalGeometry(geometry, source, d, body);
  const mannequin = new Mesh(geometry, pal.body);
  mannequin.userData.mannequinPart = "body";
  parent.add(mannequin);
  return mannequin;
}
