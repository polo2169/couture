import { MathUtils, Ray, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { clamp, point, smooth, TAU } from "./garment-scene-geometry.js";

const { lerp } = MathUtils;
const halfPi = Math.PI / 2;
const torsoSupports = new WeakMap();

// A fitted woven bodice bridges the sternum and the hollows between the
// clavicle and bust. Sample the convex envelope of the actual upper body.
// Normalised directions give the shoulder seam and both panels the same
// continuous support, including the nearly horizontal top of the shoulder.
function torsoSupport(skin, d, form) {
  if (torsoSupports.has(skin)) return torsoSupports.get(skin);
  const position = skin.attributes.position, arm = skin.attributes.armWeight;
  const underarm = form.underarm;
  const vertices = [], trunk = [];
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i);
    if (p.y < -d.height * .05 || p.y > form.neckBase + d.height * .0115) continue;
    if (arm.getX(i) > .40 && (p.y < underarm - d.height * .012 || Math.abs(p.x) > d.shoulder * .535)) continue;
    vertices.push(p);
    if (arm.getX(i) < .20) trunk.push(p);
  }
  const hull = new ConvexHull().setFromPoints(vertices);
  const torso = new ConvexHull().setFromPoints(trunk);
  const origin = point(0, underarm * .64, -.6), ray = new Ray(origin), hit = new Vector3();
  const around = 72, vertical = 48;
  const radii = Array.from({length: vertical + 1}, (_, j) => {
    const b = Math.PI * j / vertical - halfPi;
    return Array.from({length: around}, (_, i) => {
      const a = i * TAU / around;
      ray.direction.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
      if (!hull.intersectRay(ray, hit)) return 0;
      const radius = hit.distanceTo(origin);
      const aboveAxilla = MathUtils.smoothstep(hit.y, underarm - .8, underarm + d.height * .034);
      return aboveAxilla < 1 && torso.intersectRay(ray, hit)
        ? lerp(hit.distanceTo(origin), radius, aboveAxilla) : radius;
    });
  });
  const direction = new Vector3();
  // Quadratic spline interpolation softens the facets between support planes.
  const basis = t => [.5 * (.5 - t) ** 2, .75 - t*t, .5 * (.5 + t) ** 2];
  const support = (p, ease) => {
    direction.copy(p).sub(origin);
    const length = direction.length();
    if (length < .01) return p;
    direction.multiplyScalar(1 / length);
    const a = Math.atan2(direction.x, direction.z) * around / TAU;
    const b = (Math.asin(clamp(direction.y, -1, 1)) + halfPi) * vertical / Math.PI;
    const i = Math.round(a), j = Math.round(b), wx = basis(a-i), wy = basis(b-j);
    let radius = 0;
    for (let y = 0; y < 3; y++) {
      const row = radii[clamp(j+y-1, 0, vertical)];
      for (let x = 0; x < 3; x++) radius += wx[x] * wy[y] * row[(around+i+x-1) % around];
    }
    return p.copy(origin).addScaledVector(direction, radius + ease);
  };
  torsoSupports.set(skin, support);
  return support;
}

export function closedBodice(d, form, skin, {neckWidth, shoulderWidth, frontNeck, backNeck, drop, arm, waistY, yAtDepth, bustX, bustZ, ease}) {
  const support = skin && torsoSupport(skin, d, form);
  const neckEnd = Math.asin(clamp(neckWidth / shoulderWidth, .15, .82));
  const originY = (form.underarm ?? d.waistToArmpit ?? waistY * .45) * .64;
  const undercut = (d.height ?? 4*d.top) * .013;
  const frontZ = form.coords(0, yAtDepth(frontNeck)).z, backZ = form.coords(Math.PI, yAtDepth(backNeck)).z;
  const near = a => Math.atan2(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
  const rim = (angle, rear) => {
    if (angle >= neckEnd) return drop * (angle-neckEnd) / (halfPi-neckEnd);
    return (rear ? backNeck : frontNeck) * Math.cos(halfPi * angle / neckEnd) ** 1.65;
  };
  function shoulderX(angle, end) {
    return angle < neckEnd ? neckWidth * Math.sin(halfPi * angle / neckEnd)
      : lerp(neckWidth, end, (angle-neckEnd) / (halfPi-neckEnd));
  }
  function sample(a, depth, lift, rear) {
    const angle = near(a), sign = Math.sin(a) < 0 ? -1 : 1, face = rear ? -1 : 1;
    const neckline = rim(angle, rear);
    const r = clamp((depth-neckline) / Math.max(1, arm-neckline), 0, 1);
    const alongNeck = Math.min(1, angle / neckEnd) * halfPi;
    const x = shoulderX(angle, shoulderWidth - .03*d.shoulder);
    const neckZ = rear ? backZ - .04*d.neck : frontZ;
    const topZ = -.6 + (neckZ+.6) * Math.cos(alongNeck);
    const bottom = point(bustX * Math.sin(a), yAtDepth(arm) - undercut * Math.sin(angle) ** 6, bustZ * Math.cos(a) - .2);
    // Each half has a distinct curved armhole, joining its opposite half
    // along the full shoulder seam and again at the side of the bust.
    const crestDepth = Math.abs(topZ + .6);
    const hemDepth = face * (bottom.z + .6);
    const topAngle = Math.atan2(x, crestDepth), endAngle = Math.atan2(Math.abs(bottom.x), hemDepth);
    const topRadius = Math.hypot(x, crestDepth), endRadius = Math.hypot(bottom.x, hemDepth);
    const topRise = yAtDepth(neckline) - originY, endRise = bottom.y - originY;
    const scoop = (rear ? .34 : .28) * Math.sin(Math.PI * r);
    const azimuth = lerp(topAngle, endAngle, r) * (1 - scoop);
    const elevation = lerp(Math.atan2(topRise, topRadius), Math.atan2(endRise, endRadius), r);
    const radius = lerp(Math.hypot(topRadius, topRise), Math.hypot(endRadius, endRise), r);
    const p = point(sign * radius * Math.cos(elevation) * Math.sin(azimuth),
      originY + radius * Math.sin(elevation),
      -.6 + face * radius * Math.cos(elevation) * Math.cos(azimuth));
    const allowance = lerp(.58, Math.max(.85, ease), smooth(r));
    if (support) support(p, allowance);
    p.x += lift * Math.sin(a);
    p.y += lift * (1-r);
    p.z += lift * Math.cos(a);
    return p;
  }
  // Fade into the drafted waist so the bodice and skirt share the seam.
  function lower(p, a, depth, lift) {
    if (depth >= waistY) return p;
    const t = smooth((depth-arm) / Math.max(1, waistY-arm));
    const target = p.clone();
    target.y -= undercut * Math.sin(a) ** 6;
    if (!support) return target.lerp(p, t);
    target.x -= lift * Math.sin(a);
    target.z -= lift * Math.cos(a);
    support(target, Math.max(.85, ease));
    target.x += lift * Math.sin(a);
    target.z += lift * Math.cos(a);
    return target.lerp(p, t);
  }
  return {neckEnd, paperX: a => shoulderX(near(a), shoulderWidth), rim: (a, rear) => rim(near(a), rear), sample, lower};
}
