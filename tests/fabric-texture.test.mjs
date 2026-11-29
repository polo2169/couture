import assert from "node:assert/strict";
import test from "node:test";
import { motifTexture } from "../web/scene-textile.js";

test("a late fabric photo fills the existing GPU allocation and repaints the scene", (t) => {
  let photo,
    draws = 0,
    paints = 0;
  class DeferredPhoto {
    constructor() {
      photo = this;
    }
  }
  const ctx = {
    fillRect() {},
    drawImage(img, x, y, width, height) {
      assert.equal(img, photo);
      assert.deepEqual([x, y, width, height], [0, 0, 768, 768]);
      draws++;
    },
  };
  const priorImage = Object.getOwnPropertyDescriptor(globalThis, "Image");
  const priorDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "Image", {
    configurable: true,
    value: DeferredPhoto,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      createElement: () => ({ getContext: () => ctx }),
    },
  });
  t.after(() => {
    if (priorImage) Object.defineProperty(globalThis, "Image", priorImage);
    else delete globalThis.Image;
    if (priorDocument)
      Object.defineProperty(globalThis, "document", priorDocument);
    else delete globalThis.document;
  });
  const spec = {
    kind: "photo",
    sampleId: "a".repeat(64),
    averageColor: "#53677f",
  };
  const texture = motifTexture(spec, "#fff", () => {
    paints++;
  });
  const allocation = texture.image,
    initial = texture.version;
  assert.equal(allocation.width, 768);
  photo.onload();
  assert.equal(texture.image, allocation);
  assert.equal(texture.version, initial + 1);
  assert.equal(draws, 1);
  assert.equal(paints, 1);
  texture.dispose();
  assert.equal(photo.onload, null);
});
