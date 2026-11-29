import test from "node:test";
import assert from "node:assert/strict";
import {
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Raycaster,
  Vector3,
} from "three";
import { surfaceMesh } from "../web/garment-scene-geometry.js";
import { shapeWeight, shapeSurfaces, paperDrag } from "../web/shape-retouch.js";

const bounds = [0, 0, 20, 20];
const camera = new OrthographicCamera(-20, 20, 20, -20, 0.01, 100);
camera.position.z = 30;
camera.updateMatrixWorld();
const rayAt = (x, y) =>
  new Raycaster(new Vector3(x, y, 20), new Vector3(0, 0, -1));
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + " != " + b);

function sheet(id, data = {}) {
  const group = new Group();
  const geometry = surfaceMesh(
    (u, v) => new Vector3(u * 20, v * 20, 0),
    10,
    10,
  );
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  mesh.userData.patternPiece = id;
  group.add(mesh);
  const draft = { pieces: [{ id, editBounds: bounds, ...data }] };
  return { group, draft, mesh, map: shapeSurfaces(group, draft) };
}

test("a picked point round-trips through the paper chart and the visible deformation", () => {
  const { map, mesh } = sheet("sample");
  const base = mesh.geometry.attributes.position.array.slice();
  const picked = map.pick(rayAt(10, 8));
  near(picked.u, 0.5);
  near(picked.v, 0.6);
  const edit = {
    pieceId: "sample",
    u: picked.u,
    v: picked.v,
    dx: 3,
    dy: 1,
    radius: 6,
  };
  map.apply({}, edit);
  const marker = map.locate(edit, camera);
  near(marker.p.x, 13);
  near(marker.p.y, 7);
  const after = map.pick(rayAt(13, 7));
  near(after.u, 0.5);
  near(after.v, 0.6);
  const preview = mesh.geometry.attributes.position.array.slice();
  map.apply({ sample: [edit] }, { ...edit, index: 0 });
  assert.deepEqual(mesh.geometry.attributes.position.array, preview);
  map.apply({}, null);
  assert.deepEqual(mesh.geometry.attributes.position.array, base);
  assert.equal(mesh.geometry.attributes.position.getX(0), 0);
  assert.equal(shapeWeight(6, 6), 0);
  near(shapeWeight(3, 6), 0.5625);
});

test("inherited trouser edits use the mirrored paper anchor and horizontal sign", () => {
  const { map } = sheet("pocket:right-leg", {
    sourceId: "pocket",
    sourceMirrored: true,
  });
  const shared = { u: 0.2, v: 0.5, dx: 2, dy: -1, radius: 5 };
  map.apply({ pocket: [shared] }, null);
  const loc = map.locate(
    { pieceId: "pocket:right-leg", u: 0.8, v: 0.5 },
    camera,
  );
  near(loc.p.x, 14);
  near(loc.p.y, 11);
});

test("paper fold stays straight and an edge-on drag remains finite", () => {
  const { map } = sheet("sample", { fold: true });
  const edit = { pieceId: "sample", u: 0, v: 0.5, dx: 2, dy: 1, radius: 5 };
  map.apply({}, edit);
  const loc = map.locate(edit, camera);
  near(loc.p.x, 0);
  near(loc.p.y, 9);
  const delta = paperDrag(
    { ...loc, tx: new Vector3(0, 0, 1) },
    camera,
    500,
    500,
    20,
    40,
  );
  near(delta.dx, 0);
  assert.ok(delta.dy > 3 && delta.dy < 4);
});
