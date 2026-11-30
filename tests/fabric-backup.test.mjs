import assert from "node:assert/strict";
import test from "node:test";
import { packSamples, unpackSamples } from "../web/fabrics.js";

test("shared photos are packed once and restored on every piece with independent settings", async (t) => {
  const id = "a".repeat(64), newId = "b".repeat(64);
  const accentId = "c".repeat(64), newAccentId = "d".repeat(64);
  const photo = { kind: "photo", sampleId: id, name: "Cerises", widthCm: 9, angle: 0 };
  const project = { settings: { fabric: photo, fabricZones: {
    bodice: { ...photo, color: "#bea024", angle: 45, widthCm: 15 },
    skirt: { kind: "gingham", color: "#76102c" },
    pockets: { ...photo, name: "Ocre", sampleId: accentId, widthCm: 5 },
  }, pieceFabrics: { "lining/front": { ...photo, angle: -30 } },
  materialFabrics: { lining: { ...photo, sampleId: accentId, name: "Ocre" } } } };
  let reads = 0, uploads = 0;
  t.mock.method(globalThis, "fetch", async (url, request) => {
    if (!request) {
      assert.ok([id, accentId].some((key) => url === "/api/fabrics/" + key + ".jpg"));
      reads++;
      return new Response("jpeg", { headers: { "Content-Type": "image/jpeg" } });
    }
    assert.equal(url, "/api/fabrics");
    const { name } = JSON.parse(request.body);
    assert.ok(["Cerises", "Ocre"].includes(name));
    uploads++;
    return Response.json({ id: name === "Cerises" ? newId : newAccentId, name, averageColor: "#a12a23" });
  });
  const original = Object.getOwnPropertyDescriptor(globalThis, "FileReader");
  Object.defineProperty(globalThis, "FileReader", { configurable: true, value: class {
    async readAsDataURL(blob) {
      this.result = "data:" + blob.type + ";base64," + Buffer.from(await blob.arrayBuffer()).toString("base64");
      this.onload();
    }
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "FileReader", original);
    else delete globalThis.FileReader;
  });
  const backup = await packSamples(project);
  assert.deepEqual(Object.keys(backup.fabricSamples), [id, accentId]);
  const restored = await unpackSamples(project, backup);
  assert.equal(restored.settings.fabric.sampleId, newId);
  assert.deepEqual(restored.settings.fabricZones.bodice,
    { ...project.settings.fabricZones.bodice, sampleId: newId, averageColor: "#a12a23" });
  assert.deepEqual(restored.settings.fabricZones.skirt, project.settings.fabricZones.skirt);
  assert.equal(restored.settings.fabricZones.pockets.sampleId, newAccentId);
  assert.equal(restored.settings.pieceFabrics["lining/front"].sampleId, newId);
  assert.equal(restored.settings.pieceFabrics["lining/front"].angle, -30);
  assert.equal(restored.settings.materialFabrics.lining.sampleId, newAccentId);
  assert.deepEqual([reads, uploads], [2, 2]);

  const record = {repeatX:4, repeatY:8, axes:"both", pairs:[]};
  const oldProject = { settings: { fabric: photo, motifMatches:{["photo-"+id]:record} } };
  const oldBackup = await packSamples(oldProject);
  assert.ok(oldBackup.fabricSample.image.startsWith("data:image/jpeg;base64,"));
  const restoredPhoto = (await unpackSamples(oldProject, oldBackup)).settings;
  assert.equal(restoredPhoto.fabric.sampleId, newId);
  assert.deepEqual(restoredPhoto.motifMatches, {["photo-"+newId]:record});
  const onlyLining = { settings: { pieceFabrics: { "lining/back": photo } } };
  const liningBackup = await packSamples(onlyLining);
  assert.deepEqual(Object.keys(liningBackup.fabricSamples), [id]);
  assert.equal((await unpackSamples(onlyLining, liningBackup)).settings.pieceFabrics["lining/back"].sampleId, newId);
  const plainProject = { settings: { fabricZones: { skirt: { kind: "twill" } } } };
  assert.deepEqual(await packSamples(plainProject), {});
  assert.equal(await unpackSamples(plainProject, {}), plainProject);
});
