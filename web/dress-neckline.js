import { MathUtils } from "three";
import { clamp, mesh, sample, surfaceMesh, tube } from "./garment-scene-geometry.js";
import { bindPaper } from "./pattern-surface.js";

const { lerp } = MathUtils;
const halfPi = Math.PI / 2;

// Invert the quarter-ellipse distance used by the shell's centimetre UVs.
export function angleAtWidth(fraction) {
  const distance = clamp(fraction, 0, 1) * halfPi;
  let a = distance;
  for (let i = 0; i < 4; i++)
    a -= (a + .09 * Math.sin(2 * a) - distance) / (1 + .18 * Math.cos(2 * a));
  return a;
}

export function heightOnEdge(points, fraction) {
  const x = clamp(fraction, 0, 1) * points.at(-1)[0];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i-1];
      return lerp(y0, y1, clamp((x - x0) / Math.max(x1 - x0, .001), 0, 1));
    }
  }
  return points.at(-1)[1];
}

export function bodiceLevel(levels, y, key) {
  const slope = (i) => (levels[i+1][key] - levels[i][key]) / (levels[i+1].y - levels[i].y);
  const tangent = (i) => {
    if (i === 0) return 0;
    if (i === levels.length - 1) return slope(i-1);
    const before = slope(i-1), after = slope(i);
    return before * after > 0 ? 2 * before * after / (before + after) : 0;
  };
  for (let i = 1; i < levels.length; i++) {
    if (y <= levels[i].y) {
      const lo = levels[i-1], hi = levels[i];
      const span = hi.y - lo.y, t = clamp((y - lo.y) / span, 0, 1);
      // Keep each measured cross-section while rounding the transition over the bust.
      return lerp(lo[key], hi[key], t*t*(3-2*t)) +
        span * t * (1-t) * ((1-t) * tangent(i-1) - t * tangent(i));
    }
  }
  return levels.at(-1)[key];
}

// Every longitudinal thread runs up the front, crosses the measured shoulder
// and returns to the back mark. Solve the local shoulder height for each
// thread so a wide strap lies flat beside the neck.
export function sewShoulderStraps(parent, form, top, atDepth, front, back, x, width, length, palette, sheet) {
  for (const sign of [-1, 1]) {
    const traces = new Map();
    const trace = (u) => {
      if (traces.has(u)) return traces.get(u);
      const cutX = x + width * (u - .5);
      function anchors(edge, rear) {
        const fraction = cutX / edge.at(-1)[0];
        const phi = angleAtWidth(fraction);
        const a = sign * (rear ? Math.PI - phi : phi);
        return atDepth(a, heightOnEdge(edge, fraction), .12);
      }
      const start = anchors(front, false), end = anchors(back, true);
      const crestX = (Math.abs(start.x) + Math.abs(end.x)) / 2;
      let lower = Math.max(start.y, end.y), higher = top + 1;
      for (let i = 0; i < 16; i++) {
        const y = (lower + higher) / 2;
        if (form.coords(halfPi, y, .32).x > crestX) lower = y;
        else higher = y;
      }
      const crestY = (lower + higher) / 2;
      function sampleStrap(v) {
        const rear = v > .5, anchor = rear ? end : start;
        const fromCrest = Math.abs(2 * v - 1);
        const y = lerp(crestY, anchor.y, fromCrest * fromCrest);
        const fixedX = lerp(crestX, Math.abs(anchor.x), fromCrest * fromCrest);
        const radius = form.coords(halfPi, y, .32).x;
        const phi = Math.asin(clamp(fixedX / radius, 0, 1));
        const angle = sign * (rear ? Math.PI - phi : phi);
        const p = form.coords(angle, y, .32);
        p.y += .24 * (1 - fromCrest);
        // Ease off the form to land on the outer fabric, also on a loose cut.
        const blend = Math.max(0, (fromCrest - .78) / .22) ** 2;
        const anchorRadius = form.coords(halfPi, anchor.y, .32).x;
        const anchorPhi = Math.asin(clamp(Math.abs(anchor.x) / anchorRadius, 0, 1));
        const base = form.coords(sign * (rear ? Math.PI - anchorPhi : anchorPhi), anchor.y, .32);
        return p.addScaledVector(anchor.clone().sub(base), blend);
      }
      traces.set(u, sampleStrap);
      return sampleStrap;
    };
    const geometry = surfaceMesh((u,v) => trace(sign > 0 ? u : 1 - u)(v), 5, 58);
    const uv = geometry.getAttribute("uv").clone();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * length);
    geometry.setAttribute("uv1", uv);
    bindPaper(mesh(parent, geometry, palette.fabric), "strap", sheet,
      (u, v, paper) => paper.column((1 + (sign > 0 ? u : 1 - u)) / 4, v));
    for (const u of [.04, .96]) tube(parent, sample(52, trace(u)), .045, palette.thread, 55);
  }
}
