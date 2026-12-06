import * as THREE from "three";
import { printTile, sampleUrl } from "./fabrics.js";

// An irregular but periodic weave avoids visible texture seams at the centre back.
export function weave(kind = "canvas") {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const ctx = tile.getContext("2d");
  const pixels = ctx.createImageData(128, 128);
  let seed = 349;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const warp = x % 4 === 0 ? -17 : x % 4 === 1 ? 8 : 0;
      const weft = y % 3 === 0 ? -8 : 3;
      const diagonal =
        (x + (kind === "wool" && (x >> 3) % 2 ? -y : y) + 128) % 8;
      const twill =
        kind === "denim"
          ? diagonal < 3
            ? -46
            : 3
          : kind === "twill"
            ? diagonal < 3
              ? -24
              : 3
            : kind === "wool"
              ? diagonal < 3
                ? -17
                : 1
              : 0;
      const v = THREE.MathUtils.clamp(
        244 + (kind === "satin" ? .22 * warp + .32 * weft : warp + weft + twill) + 6 * (seed / 4294967296 - 0.5),
        152,
        255,
      );
      const i = (y * 128 + x) * 4;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const t = new THREE.CanvasTexture(tile);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(12, 7);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// UV0 is used for picking and for the original woven materials. UV1 measures
// distance along each sewn surface in cm, so a 5 cm print stays 5 cm on pockets.
export function metricFabricUV(geometry, settledWidth, settledLength) {
  if (geometry.getAttribute("uv1")) return;
  const p = geometry.getAttribute("position"),
    uv = geometry.getAttribute("uv");
  if (!p) return;
  const xy = new Float32Array(p.count * 2);
  const grid = geometry.userData.fabricGrid;
  if (grid) {
    const stride = grid.across + 1;
    const distance = (a, b) =>
      Math.hypot(
        p.getX(a) - p.getX(b),
        p.getY(a) - p.getY(b),
        p.getZ(a) - p.getZ(b),
      );
    const columns = new Float32Array(stride);
    const mid = Math.floor(grid.across / 2);
    const sign = p.getY(grid.up * stride + mid) >= p.getY(mid) ? 1 : -1;
    for (let row = 0; row <= grid.up; row++) {
      let line = 0;
      const start = row * stride;
      for (let col = 0; col < stride; col++) {
        const i = start + col;
        if (col) line += distance(i, i - 1);
        if (row) columns[col] += sign * distance(i, i - stride);
        xy[2 * i] = line;
        xy[2 * i + 1] = columns[col];
      }
    }
  } else {
    // Blender returns material coordinates on its sewn skirt panels.
    for (let i = 0; i < p.count; i++) {
      xy[i * 2] = uv ? uv.getX(i) * settledWidth : p.getX(i);
      xy[i * 2 + 1] = uv ? uv.getY(i) * settledLength : p.getY(i);
    }
  }
  geometry.setAttribute("uv1", new THREE.BufferAttribute(xy, 2));
}
export function motifTexture(f, color, paint) {
  const photographic = f.kind === "photo";
  const image = photographic
    ? document.createElement("canvas")
    : printTile(f.kind, color).canvas;
  if (photographic) {
    // WebGL allocates immutable texture storage on first render. Keep the same
    // source and dimensions when the JPEG arrives after the initial frame.
    image.width = image.height = 768;
    const ctx = image.getContext("2d");
    ctx.fillStyle = f.averageColor || color;
    ctx.fillRect(0, 0, image.width, image.height);
  }
  const texture = new THREE.CanvasTexture(image);
  texture.channel = 1;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  if (f.kind === "photo" && sampleUrl(f.sampleId)) {
    const photo = new Image();
    photo.onload = () => {
      image.getContext("2d").drawImage(photo, 0, 0, image.width, image.height);
      texture.userData.paintImage = null;
      texture.needsUpdate = true;
      paint();
    };
    photo.src = sampleUrl(f.sampleId);
    texture.addEventListener("dispose", () => {
      photo.onload = null;
    });
  }
  return texture;
}

// The Canvas renderer projects the same UVs into screen space. Orthographic
// projection is affine on a triangle, including oblique pockets and sleeves.
export function canvasMotif(ctx, obj) {
  const tex = obj.material.map,
    uv = obj.geometry.getAttribute("uv1");
  if (!tex || tex.channel !== 1 || !uv || !tex.image) return null;
  if (tex.userData.paintImage !== tex.image) {
    tex.userData.paintImage = tex.image;
    tex.userData.paintPattern = ctx.createPattern(tex.image, "repeat");
  }
  const pattern = tex.userData.paintPattern;
  if (!pattern) return null;
  tex.updateMatrix();
  const m = tex.matrix.elements,
    width = tex.image.width,
    height = tex.image.height;
  const pixels = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    pixels[i * 2] = width * (m[0] * u + m[3] * v + m[6]);
    pixels[i * 2 + 1] = height * (1 - m[1] * u - m[4] * v - m[7]);
  }
  return { pattern, pixels };
}
export function paintTextileFace(ctx, face) {
  const tex = face[8],
    a = face[9],
    b = face[10],
    c = face[11],
    shade = face[12];
  const pix = tex.pixels;
  const dx1 = pix[b] - pix[a],
    dy1 = pix[b + 1] - pix[a + 1];
  const dx2 = pix[c] - pix[a],
    dy2 = pix[c + 1] - pix[a + 1];
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-8) return false;
  const x = face[1],
    y = face[2];
  const ax = face[3] - x,
    ay = face[4] - y,
    bx = face[5] - x,
    by = face[6] - y;
  const xx = (ax * dy2 - bx * dy1) / det,
    xy = (-ax * dx2 + bx * dx1) / det;
  const yx = (ay * dy2 - by * dy1) / det,
    yy = (-ay * dx2 + by * dx1) / det;
  tex.pattern.setTransform(
    new DOMMatrix([
      xx,
      yx,
      xy,
      yy,
      x - xx * pix[a] - xy * pix[a + 1],
      y - yx * pix[a] - yy * pix[a + 1],
    ]),
  );
  ctx.fillStyle = tex.pattern;
  ctx.fill();
  if (shade < 0.99) {
    ctx.fillStyle = "rgba(0,0,0," + Math.min(0.6, 1 - shade) + ")";
    ctx.fill();
  }
  return true;
}
