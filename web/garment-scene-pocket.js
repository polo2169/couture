import { MathUtils } from "three";
import { Y, mesh, sample, surfaceMesh, tube } from "./garment-scene-geometry.js";

// Intersect the sewn outline with vertical lines. Including every corner in
// the mesh keeps a pointed base sharp and a round base smooth on the body.
function columnsFor(outline) {
  const knots = [...new Set(outline.map(([x]) => x))].sort((a, b) => a - b);
  const columns = [knots[0]];
  for (let i = 1; i < knots.length; i++) {
    const start = knots[i - 1],
      end = knots[i];
    const count = Math.max(1, Math.ceil(end - start));
    for (let j = 1; j <= count; j++)
      columns.push(MathUtils.lerp(start, end, j / count));
  }
  return columns.map((x) => {
    const hits = [];
    for (let i = 0; i < outline.length; i++) {
      const [ax, ay] = outline[i],
        [bx, by] = outline[(i + 1) % outline.length];
      if (x < Math.min(ax, bx) - 1e-6 || x > Math.max(ax, bx) + 1e-6) continue;
      if (Math.abs(bx - ax) < 1e-6) hits.push(ay, by);
      else
        hits.push(
          MathUtils.lerp(ay, by, MathUtils.clamp((x - ax) / (bx - ax), 0, 1)),
        );
    }
    return [x, Math.min(...hits), Math.max(...hits)];
  });
}

export function sewnPatch(parent, outline, place, palette, denim = false) {
  const pal = palette.zones?.pockets ?? palette;
  if (!outline?.length) return;
  const columns = columnsFor(outline);
  const left = columns[0][0],
    right = columns.at(-1)[0];
  const top = Math.min(...outline.map((p) => p[1])),
    bottom = Math.max(...outline.map((p) => p[1]));
  const sizeX = right - left,
    sizeY = bottom - top;
  if (sizeX < 0.1 || sizeY < 0.1) return;
  const across = columns.length - 1,
    down = Math.max(5, Math.ceil(sizeY));
  const uv = [];
  const geometry = surfaceMesh(
    (u, v) => {
      const [x, a, b] = columns[Math.round(u * across)];
      const y = MathUtils.lerp(a, b, v);
      const widthFraction = (x - left) / sizeX;
      uv.push([widthFraction, 1 - (y - top) / sizeY]);
      return place(
        x,
        y,
        0.21 + 0.21 * Math.sin(Math.PI * widthFraction) * Math.sin(Math.PI * v),
      );
    },
    across,
    down,
  );
  const tex = geometry.getAttribute("uv");
  const fabricCm = tex.clone();
  // Both matching pockets show the print's right side, even when the paper
  // pattern is turned over to cut the pair. Keep lettering legible on both.
  const centerX = (left + right) / 2;
  const acrossOpening = place(right, top, 0).sub(place(left, top, 0));
  const outward = place(centerX, top, 1).sub(place(centerX, top, 0));
  const flipPrint = acrossOpening.cross(Y).dot(outward) < 0;
  uv.forEach(([u, v], i) => {
    tex.setXY(i, u, v);
    fabricCm.setXY(i, (flipPrint ? 1 - u : u) * sizeX, v * sizeY);
  });
  geometry.setAttribute("uv1", fabricCm);
  const fabric = mesh(parent, geometry, pal.pocket);
  fabric.userData.zone = "pocket";

  const strokes = denim ? [0, 0.045, 0.115] : [0, 0.055];
  for (const inset of strokes) {
    const contour = outline.map(([x, y]) => [
      MathUtils.lerp(x, (left + right) / 2, inset),
      MathUtils.lerp(y, (top + bottom) / 2, inset),
    ]);
    const line = [];
    for (let i = 0; i < contour.length; i++) {
      const [x, y] = contour[i],
        [a, b] = contour[(i + 1) % contour.length];
      const count = Math.max(1, Math.ceil(Math.hypot(a - x, b - y) / 0.55));
      for (let k = 0; k < count; k++) {
        line.push(
          place(
            MathUtils.lerp(x, a, k / count),
            MathUtils.lerp(y, b, k / count),
            0.29 + inset,
          ),
        );
      }
    }
    line.push(line[0].clone());
    tube(
      parent,
      line,
      inset === 0 ? 0.135 : 0.067,
      inset === 0 ? pal.seam : denim ? pal.topstitch : pal.thread,
      line.length * 2,
    );
  }
  const [a, b] = outline;
  tube(
    parent,
    sample(24, (u) =>
      place(MathUtils.lerp(a[0], b[0], u), MathUtils.lerp(a[1], b[1], u), 0.25),
    ),
    0.11,
    pal.seam,
    25,
  );
  return fabric;
}
