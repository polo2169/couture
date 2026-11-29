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

// Offset by a constant seam distance from each edge, including the diagonal
// sides of a jean pocket. Scaling towards the centre made the rows converge.
function insetOutline(outline, margin) {
  const normals = outline.map(([x,y], i) => {
    const [a,b] = outline[(i + 1) % outline.length];
    const length = Math.hypot(a - x, b - y) || 1;
    return [(y - b) / length, (a - x) / length];
  });
  return outline.map(([x,y], i) => {
    const [a,b] = normals[(i + normals.length - 1) % normals.length];
    const [c,d] = normals[i];
    const scale = margin / Math.max(.35, 1 + a*c + b*d);
    return [x + scale * (a + c), y + scale * (b + d)];
  });
}

function trouserPocketStitches(parent, outline, surface, pal, denim, height) {
  const follow = (path, material, radius, lift) => {
    const points = [];
    for (let i = 1; i < path.length; i++) {
      const [x,y] = path[i - 1], [a,b] = path[i];
      const n = Math.max(1, Math.ceil(Math.hypot(a-x, b-y) / .48));
      for (let j = i === 1 ? 0 : 1; j <= n; j++)
        points.push(surface(MathUtils.lerp(x,a,j/n), MathUtils.lerp(y,b,j/n), lift));
    }
    tube(parent, points, radius, material, Math.max(4, points.length), 5);
  };
  const [a,b] = outline;
  const close = [...outline, a];
  follow(close, pal.seam, denim ? .113 : .088, -.015);
  const thread = denim ? pal.topstitch : pal.thread;
  for (const width of denim ? [.21, .53] : [.24]) {
    const edge = insetOutline(outline, width);
    // The pocket is sewn down its sides and around its base. Its turned top
    // has a separate line of stitching, set back from the opening.
    follow([...edge.slice(1), edge[0]], thread, denim ? .068 : .057, .065);
  }
  const hem = Math.min(1.9, height * .17);
  follow([[a[0]+.2,a[1]+hem],[b[0]-.2,b[1]+hem]], thread, .065, .065);
  for (const [start, direction] of [[a,1],[b,-1]]) {
    follow([[start[0]+direction*.16,start[1]+.20],[start[0]+direction*.23,start[1]+.92]],
      thread, denim ? .113 : .087, .08);
  }
}

export function sewnPatch(parent, outline, place, palette, denim = false, trouser = false, pattern = {id:"pocket"}) {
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
  const clothLift = (u,v) => trouser
    ? .145 + .20 * Math.sin(Math.PI*u) * Math.sin(Math.PI*v) +
      .12 * Math.sin(Math.PI*u) * Math.exp(-((v/.12)**2))
    : .21 + .21 * Math.sin(Math.PI*u) * Math.sin(Math.PI*v);
  const geometry = surfaceMesh(
    (u, v) => {
      const [x, a, b] = columns[Math.round(u * across)];
      const y = MathUtils.lerp(a, b, v);
      const widthFraction = (x - left) / sizeX;
      uv.push([widthFraction, 1 - (y - top) / sizeY]);
      return place(
        x,
        y,
        clothLift(widthFraction, v),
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
  const paper = tex.clone();
  uv.forEach(([u,v],i)=>paper.setXY(i,pattern.mirror ? 1-u : u,1-v));
  geometry.setAttribute("patternUV",paper);
  const fabric = mesh(parent, geometry, pal.pocket);
  fabric.userData.zone = "pocket";
  fabric.userData.patternPiece = pattern.id;
  const seamStart = parent.children.length;
  function attachStitching() {
    for (const detail of parent.children.slice(seamStart)) detail.userData.shapeSupport = fabric.uuid;
    return fabric;
  }
  if (trouser) {
    const surface = (x, y, lift) => {
      let i = 1;
      while (i < across && columns[i][0] < x) i++;
      const [x0,a0,b0] = columns[i-1], [x1,a1,b1] = columns[i];
      const t = MathUtils.clamp((x - x0) / (x1 - x0), 0, 1);
      const a = MathUtils.lerp(a0,a1,t), b = MathUtils.lerp(b0,b1,t);
      const v = MathUtils.clamp((y-a) / Math.max(.001,b-a),0,1);
      return place(x, y, clothLift((x-left)/sizeX,v) + lift);
    };
    trouserPocketStitches(parent, outline, surface, pal, denim, sizeY);
    return attachStitching();
  }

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
  return attachStitching();
}
