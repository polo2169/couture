import { MathUtils, TorusGeometry } from "three";
import { TAU, clamp, cm, ellipse, mesh, point, sample, smooth, surfaceMesh, tube } from "./garment-scene-geometry.js";
import { sewnPatch } from "./garment-scene-pocket.js";

const { lerp } = MathUtils;
const quarter = Math.PI / 2;
const progress = (depth, start, end) => clamp((depth - start) / Math.max(.01, end - start), 0, 1);

// Each quarter is measured from centre front or centre back. The curved
// distance on an ellipse distributes the print in pattern cm around the body.
function arcFraction(angle) {
  return (angle + .09 * Math.sin(2 * angle)) / quarter;
}

function panelWidth(seam, depth, fallback) {
  if (!seam) return fallback;
  let x = 0;
  for (let i = 0; i < seam.length; i++) {
    const [ax, ay] = seam[i], [bx, by] = seam[(i + 1) % seam.length];
    if ((depth - ay) * (depth - by) > 0) continue;
    x = Math.max(x, ay === by ? Math.max(ax, bx) : lerp(ax, bx, (depth - ay) / (by - ay)));
  }
  return x || fallback;
}

export function makeDress(parent, d, pal, draft, form) {
  const style = draft?.style ?? {};
  const gathered = d.patternId === "gathered-dress";
  const top = d.top * .9;
  const length = draft?.length ?? d.length;
  const waistY = draft?.waistY ?? top;
  const hipY = draft?.hipY ?? Math.min(length - 1, waistY + d.hipDepth);
  const arm = draft?.armholeDepth ?? Math.max(8, waistY - (d.waistToArmpit ?? top * .45));
  const drop = style.shoulderDrop ?? 3;
  const frontNeck = style.frontNeckDepth ?? d.neck * .22;
  const backNeck = style.backNeckDepth ?? d.neck * .085;
  const neckWidth = style.neckWidth ?? d.neck * .21;
  const bust = draft?.finishedChest ?? d.chest + cm(d.s.ease, 10);
  const waist = draft?.finishedWaist ?? (gathered ? d.waist + 8 : Math.max(bust, d.waist + 10));
  const hip = draft?.finishedHip ?? d.hip + cm(d.s.hipEase, 12);
  const hem = draft?.hemCircumference ?? hip + (gathered ? 34 : 22) + cm(d.s.flare, 0);
  const fullness = style.gatherRatio ?? 1.55;
  const neckDepth = (a) => (Math.cos(a) >= 0 ? frontNeck : backNeck) * Math.abs(Math.cos(a)) ** 1.65;
  const panels = [];
  const seams = Object.fromEntries((draft?.panels ?? []).map(p => [p.id, p.seam]));
  const cutWidth = (isRear, skirt, y) => {
    const side = isRear ? "back" : "front";
    const local = skirt ? y - waistY : y;
    const fallback = y < waistY ? bust : skirt ? lerp(style.skirtTopCircumference ?? waist * fullness, hem, progress(y, waistY, length)) : hip;
    return panelWidth(seams[skirt ? "skirt-" + side : side], local, fallback / 4);
  };

  const ease = Math.max(.5, (bust - d.chest) / TAU);
  const [bustX, bustZ] = ellipse(bust, d.profile === "homme" ? 1.62 : 1.46);
  const [waistX, waistZ] = ellipse(waist, 1.41);
  // Part of the cut width hangs in folds, especially where the skirt has been gathered.
  const hangingHip = gathered ? Math.max(d.hip + 3, lerp(waist, hip, .54)) : hip;
  const [hipX, hipZ] = ellipse(hangingHip, 1.43);
  const [hemX, hemZ] = ellipse(hem * (gathered ? .94 : .982), gathered ? 1.31 : 1.38);
  const gatheredCount = clamp(Math.round(waist * .21), 12, 30);
  const atDepth = (a, depth, lift = 0) => {
    const y = clamp(depth, neckDepth(a), length);
    const sin = Math.sin(a), cos = Math.cos(a);
    const worldY = top - y;
    if (y <= arm) {
      // Linen remains visible through the two openings. Follow the same form
      // here so the dress cannot cut through it at the shoulder or the bust.
      const fit = lerp(.34, ease, smooth(y / arm));
      const rim = neckDepth(a);
      // Across the neckline the flat piece is only a few cm wide although the
      // dress form at that height has already widened over the shoulder.
      const radius = form.coords(quarter, top - rim).x + .34;
      const phi = Math.asin(clamp(neckWidth * Math.abs(sin) / radius, 0, 1));
      const near = Math.atan2(Math.abs(sin), Math.abs(cos));
      const neckPhi = lerp(phi, near, smooth(progress(near, 1.35, quarter)));
      const wrap = lerp(neckPhi, near, smooth(progress(y, rim, arm * .78)));
      const surfaceAngle = (sin < 0 ? -1 : 1) * (cos >= 0 ? wrap : Math.PI - wrap);
      const p = form.coords(surfaceAngle, worldY, fit + lift);
      // The shoulder plane is nearly horizontal. A vertical clearance keeps
      // the cloth and its binding above the linen between the sampled rows.
      p.y += (.55 + lift) * (1 - smooth(progress(y, 0, arm * .65)));
      const blend = smooth(progress(y, arm * .60, arm));
      p.x = lerp(p.x, (bustX + lift) * sin, blend);
      p.z = lerp(p.z, (bustZ + lift) * cos - .20, blend);
      return p;
    }
    let x, z, fold = 0;
    if (y <= waistY) {
      const f = progress(y, arm, waistY);
      const mix = gathered ? smooth(f) : f;
      x = lerp(bustX, waistX, mix);
      z = lerp(bustZ, waistZ, mix);
    } else {
      const f = progress(y, waistY, hipY);
      const fall = progress(y, waistY, length);
      const towardHem = progress(y, hipY, length);
      // Round the transition over the fullest hip so there is no shelf across
      // a continuous piece. At the hip its tangent matches the hanging skirt.
      const profile = (w, h, e) => {
        if (y > hipY) return lerp(h, e, towardHem);
        const nextSlope = (e - h) / Math.max(1, length - hipY);
        return lerp(w, h, f) + f * f * (1 - f) * ((h - w) - nextSlope * (hipY - waistY));
      };
      x = profile(waistX, hipX, hemX);
      z = profile(waistZ, hipZ, hemZ);
      if (gathered) {
        const excess = Math.max(0, fullness - 1);
        const settled = smooth(progress(y, waistY, waistY + 4));
        const smallPleats = Math.sin(gatheredCount * a + .68 * Math.sin(3 * a) + .6 * fall);
        const broadPleats = Math.sin(9 * a + .72 * Math.sin(2 * a) + .75 * fall);
        fold = settled * excess * ((2.15 - 1.75 * fall) * smallPleats + (.48 + 2.3 * fall) * broadPleats);
      }
    }
    if (!gathered) {
      const fall = progress(y, arm, length);
      fold = (.16 + .73 * fall) * Math.sin(8 * a + .43 * Math.sin(3 * a) + .7 * fall) * smooth(fall);
    }
    return point((x + lift + fold) * sin, worldY, (z + lift + fold) * cos - .20);
  };

  const shoulderEnd = clamp(drop / arm, .045, .6);
  const shoulderWidth = style.shoulderX ?? d.shoulder * .45;
  const armScoop = clamp(.46 + (d.shoulder / 2 - shoulderWidth) / Math.max(8, bustX), .4, .77);
  const rootAngle = (r) => quarter - armScoop * Math.sin(Math.PI * progress(r, shoulderEnd, 1)) ** .76;
  const angleAt = (q, u, limit = quarter) =>
    q === 0 ? u * limit : q === 1 ? Math.PI - (1 - u) * limit :
    q === 2 ? Math.PI + u * limit : TAU - (1 - u) * limit;
  const upper = (q, u, r) => {
    const a = angleAt(q, u, rootAngle(r));
    return [a, lerp(neckDepth(a), arm, r)];
  };
  function section(q, start, end, upperPanel, skirt) {
    const rear = q === 1 || q === 2;
    const rows = Math.max(4, Math.ceil((end - start) / (upperPanel ? 1.15 : 2.3)));
    const columns = gathered && skirt ? 42 : 28;
    const physical = [], directions = [];
    const geometry = surfaceMesh((u,v) => {
      const [a, y] = upperPanel ? upper(q, u, 1 - v) : [angleAt(q, u), lerp(end, start, v)];
      const p = atDepth(a, y);
      const tangent = atDepth(a + .002, y).sub(atDepth(a - .002, y));
      const up = atDepth(a, y - .07).sub(atDepth(a, y + .07));
      const normal = tangent.cross(up).normalize();
      directions.push(normal);
      const delta = Math.atan2(Math.sin(a - (rear ? Math.PI : 0)), Math.cos(a - (rear ? Math.PI : 0)));
      let across;
      if (upperPanel) {
        const sin = Math.sin(delta);
        across = (rear ? -p.x : p.x) * (Math.abs(sin) < 1e-6 ? 1 : delta / sin) * (1 - .10 * sin * sin);
        // Join the projection onto the actual width at the underarm.
        across = lerp(across, cutWidth(rear, false, arm) * arcFraction(delta), smooth(progress(y, arm * .6, arm)));
      } else across = cutWidth(rear, skirt, y) * arcFraction(delta);
      physical.push(across, -(skirt ? y - waistY : y));
      return p;
    }, columns, rows);
    const uv = geometry.getAttribute("uv").clone();
    uv.array.set(physical);
    geometry.setAttribute("uv1", uv);
    const normals = geometry.getAttribute("normal");
    directions.forEach((n,i) => {
      if (n.lengthSq() > 0) normals.setXYZ(i,n.x,n.y,n.z);
    });
    const zone = gathered ? (skirt ? "skirt" : "bodice") : (rear ? "back" : "front");
    const panel = mesh(parent, geometry, (pal.zones?.[zone] ?? pal).fabric);
    panel.userData.patternPiece = (skirt ? "skirt-" : "") + (rear ? "back" : "front");
    panels.push(panel);
  }
  for (let q = 0; q < 4; q++) {
    section(q, 0, arm, true, false);
    section(q, arm, waistY, false, false);
    section(q, waistY, length, false, gathered);
  }
  function stitch(path, material, radius, steps) {
    tube(parent, sample(steps, path), radius, material, steps + 1);
  }
  // A finished neckline, two bound armholes, and two short shoulder joins.
  stitch(t => atDepth(t * TAU, neckDepth(t * TAU), .065), pal.seam, .115, 90);
  for (const [q, edge] of [[0,1],[1,0],[2,1],[3,0]]) {
    stitch(t => {
      const [a,y] = upper(q,edge,lerp(shoulderEnd,1,t));
      return atDepth(a, y, .075);
    }, pal.seam, .098, 32);
  }
  for (const side of [-quarter, quarter]) {
    stitch(t => atDepth(side, t * shoulderEnd * arm, .085), pal.thread, .07, 8);
    stitch(t => atDepth(side, lerp(arm, length, t), .075), pal.seam, .065, 88);
  }
  if (gathered)
    stitch(t => atDepth(t * TAU, waistY, .075), pal.seam, .115, 110);
  for (const h of [0, cm(d.s.hem, 2.5)])
    stitch(t => atDepth(t * TAU, length - h, .07), h ? pal.thread : pal.seam, h ? .057 : .09, 124);

  // The two lips of the concealed closure meet on the centre-back seam.
  const zipStart = style.zipStartY ?? backNeck, zipEnd = style.zipEndY ?? Math.min(length - 4, waistY + 7);
  stitch(t => atDepth(Math.PI, lerp(zipStart, length, t), .065), pal.seam, .066, 82);
  const slider = mesh(parent, new TorusGeometry(.27, .073, 6, 12), pal.darkMetal);
  slider.position.copy(atDepth(Math.PI, zipStart + .57, .16));
  slider.scale.y = 1.65;
  stitch(t => atDepth(Math.PI + t * .013, zipEnd, .07), pal.thread, .085, 4);

  const pocket = draft?.patchPocket;
  if (pocket?.outline?.length) {
    const skirt = pocket.target === "skirt-front";
    for (const side of [-1, 1])
      sewnPatch(parent, pocket.outline, (x, py, lift) => {
        const y = py + (skirt ? waistY : 0);
        const want = clamp(x / cutWidth(false, skirt, y), 0, 1);
        let angle = want * quarter;
        for (let i = 0; i < 3; i++)
          angle -= (arcFraction(angle) - want) * quarter / (1 + .18 * Math.cos(2 * angle));
        return atDepth(side * angle, y, lift);
      }, pal);
  }
  return { at: (a,t,lift) => atDepth(a, t * length, lift), atDepth, top, chestLevel: arm / length, hipLevel: hipY / length, panels };
}
