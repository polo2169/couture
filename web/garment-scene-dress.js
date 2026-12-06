import { MathUtils, TorusGeometry } from "three";
import { TAU, bodiceHeights, clamp, cm, ellipse, mesh, piecePalette, splitAlongSeam, point, sample, smooth, surfaceMesh, tube } from "./garment-scene-geometry.js";
import { sewnPatch } from "./garment-scene-pocket.js";
import { closedBodice } from "./dress-bodice.js";
import { angleAtWidth, bodiceLevel, heightOnEdge, sewShoulderStraps } from "./dress-neckline.js";
import { bindPaper, paperSheet } from "./pattern-surface.js";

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

export function makeDress(parent, d, pal, draft, form, skin) {
  const style = draft?.style ?? {};
  const gathered = d.patternId === "gathered-dress";
  const strappy = d.patternId === "strappy-dress";
  const bustier = d.patternId === "strapless-dress";
  const openTop = strappy || bustier;
  const waistSeam = gathered || bustier;
  const showLining = openTop && pal.liningView;
  const top = d.top * .9;
  const length = draft?.length ?? d.length;
  const waistY = draft?.waistY ?? top;
  const {yAtDepth, depthAtY} = bodiceHeights(d, waistY);
  const hipY = draft?.hipY ?? Math.min(length - 1, waistY + d.hipDepth);
  const arm = draft?.armholeDepth ?? Math.max(8, waistY - (d.waistToArmpit ?? top * .45));
  const drop = style.shoulderDrop ?? 3;
  const frontNeck = style.frontNeckDepth ?? (openTop ? arm * .81 : d.neck * .22);
  const backNeck = style.backNeckDepth ?? (openTop ? arm * .89 : d.neck * .085);
  const neckWidth = style.neckWidth ?? d.neck * .21;
  const bust = draft?.finishedChest ?? d.chest + cm(d.s.ease, 10);
  const waist = draft?.finishedWaist ?? (waistSeam ? d.waist + 4 : Math.max(bust, d.waist + 10));
  const hip = draft?.finishedHip ?? d.hip + cm(d.s.hipEase, 12);
  const hem = draft?.hemCircumference ?? hip + (gathered ? 34 : 22) + cm(d.s.flare, 0);
  const fullness = style.gatherRatio ?? 1.55;
  const referenceLength = d.s.strapLength ?? .65 * waistY;
  const strapX = style.strapX ?? bust * .105;
  const strapWidth = style.strapWidth ?? d.s.strapWidth ?? 2;
  const sideDepth = style.sideTopY ?? arm;
  const frontEdge = style.frontTopEdge ?? [[0,frontNeck], [strapX,(strappy ? .43 * referenceLength : arm * .67)], [bust / 4,sideDepth]];
  const backEdge = style.backTopEdge ?? [[0,backNeck], [strapX,(strappy ? .48 * referenceLength : arm * .76)], [bust / 4,sideDepth]];
  const levels = style.bustierLevels ?? [
    {y: arm * .69, circumference: bust * .96, princessX: strapX}, {y: arm + 1.5, circumference: bust, princessX: strapX},
    {y: (arm + waistY) / 2, circumference: (waist + bust) / 2, princessX: strapX * .9},
    {y: waistY, circumference: waist, princessX: strapX * .8},
  ];
  const frontExtraAt = (y) => levels[0].frontExtra == null ? 0 : bodiceLevel(levels, y, "frontExtra");
  const neckDepth = (a, rear = Math.cos(a) < 0) => {
    if (!openTop) return closed.rim(a, rear);
    const near = Math.atan2(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
    return heightOnEdge(Math.cos(a) >= 0 ? frontEdge : backEdge, arcFraction(near));
  };
  const panels = [];
  const seams = Object.fromEntries((draft?.panels ?? []).map(p => [p.id, p.seam]));
  const cutWidth = (isRear, skirt, y) => {
    if (bustier && !skirt) return bodiceLevel(levels, y, "circumference") / 4 + (isRear ? -1 : 1) * frontExtraAt(y);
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
  const shoulderWidth = style.shoulderX ?? d.shoulder * .45;
  const closed = openTop ? null : closedBodice(d, form, skin, {
    neckWidth, shoulderWidth, frontNeck, backNeck, drop, arm, waistY, yAtDepth, bustX, bustZ, ease,
  });
  const atDepth = (a, depth, lift = 0, rear = Math.cos(a) < 0) => {
    const y = clamp(depth, openTop ? 0 : neckDepth(a, rear), length);
    const sin = Math.sin(a), cos = Math.cos(a);
    const worldY = yAtDepth(y);
    if (bustier && y <= waistY) {
      const ratio = lerp(d.profile === "homme" ? 1.62 : 1.46, 1.41, progress(y, arm, waistY));
      const [x,z] = ellipse(bodiceLevel(levels, y, "circumference"), ratio);
      const bustCurve = frontExtraAt(y) * 1.3 * Math.exp(-((Math.abs(sin) - .47) ** 2) / .095) * Math.max(0, cos);
      const p = point((x + lift) * sin, worldY, (z + lift) * cos + bustCurve - .2);
      const linen = form.coords(a, worldY, .18 + lift - 2.2 * smooth(((d.waistToArmpit ?? 17) + 6 - worldY) / 8));
      const clearance = (linen.x - p.x) * sin + (linen.z - p.z) * cos;
      const contact = .5 * (clearance + Math.sqrt(clearance * clearance + .12));
      p.x += contact * sin;
      p.z += contact * cos;
      return p;
    }
    if (closed && y <= arm) return closed.sample(a, y, lift, rear);
    if (y <= arm) {
      const fit = lerp(.34, ease, smooth(y / arm));
      const p = form.coords(a, worldY, fit + lift);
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
    const p = point((x + lift + fold) * sin, worldY, (z + lift + fold) * cos - .20);
    return closed ? closed.lower(p, a, y, lift) : p;
  };

  const closedColumns = 42;
  function angleAt(q, u) {
    const fraction = q % 2 ? 1-u : u;
    let angle = fraction * quarter;
    if (closed) {
      // Place a real vertex at the end of the neckline on both shoulder pieces.
      const split = Math.round(closedColumns * closed.neckEnd / quarter) / closedColumns;
      angle = fraction < split ? closed.neckEnd * fraction / split
        : lerp(closed.neckEnd, quarter, (fraction-split) / (1-split));
    }
    return [angle, Math.PI-angle, Math.PI+angle, TAU-angle][q];
  }
  function section(q, start, end, upperPanel, skirt) {
    const rear = q === 1 || q === 2;
    const upperRows = closed && upperPanel ? Math.max(4, Math.ceil(arm / 1.15)) : 0;
    const rows = upperRows ? upperRows + Math.max(4, Math.ceil((waistY-arm) / 1.5))
      : Math.max(4, Math.ceil((end - start) / (upperPanel ? 1.15 : 2.3)));
    const columns = closed ? closedColumns : (gathered && skirt) || (bustier && upperPanel) ? 42 : 28;
    const physical = [], directions = [];
    const geometry = surfaceMesh((u,v) => {
      const row = rows * (1 - v);
      const aboveArm = upperPanel && (!upperRows || row <= upperRows);
      const a = angleAt(q, u);
      const r = upperRows ? Math.min(1, row / upperRows) : 1 - v;
      const y = aboveArm ? lerp(neckDepth(a, rear), closed ? arm : waistY, r)
        : upperRows ? lerp(arm, waistY, (row-upperRows)/(rows-upperRows)) : lerp(end, start, v);
      const p = atDepth(a, y, 0, rear);
      if (!closed || !upperPanel) {
        const tangent = atDepth(a + .002, y).sub(atDepth(a - .002, y));
        const up = atDepth(a, y - .07).sub(atDepth(a, y + .07));
        directions.push(tangent.cross(up).normalize());
      }
      const delta = Math.atan2(Math.sin(a - (rear ? Math.PI : 0)), Math.cos(a - (rear ? Math.PI : 0)));
      let across;
      if (aboveArm && closed) {
        // Lay the print between the actual neckline, shoulder and armhole
        // edges of the paper. Keep its centimetres when the body changes.
        const fraction = Math.abs(delta) / quarter;
        const underarmWidth = cutWidth(rear, false, arm);
        const side = cutWidth(rear, false, lerp(drop, arm, r));
        across = Math.sign(delta) * (lerp(closed.paperX(a), underarmWidth * arcFraction(Math.abs(delta)), r)
          + fraction * (side - lerp(shoulderWidth, underarmWidth, r)));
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
    const zone = waistSeam ? (skirt ? "skirt" : "bodice") : (rear ? "back" : "front");
    const face = rear ? "back" : "front";
    const layer = showLining ? "lining" : "fabric";
    const id = (skirt ? "skirt-" : strappy && showLining ? "lining-" : "") + face;
    function addPanel(geo, pid) {
      const fabric = piecePalette(pal, pid, zone, layer);
      const panel = mesh(parent, geo, fabric[layer]);
      const flat = geo.getAttribute("uv1");
      bindPaper(panel, pid, paperSheet(draft, pid), (u, v, paper, i) => {
        const y = -flat.getY(i);
        let x = Math.abs(flat.getX(i));
        if (pid.startsWith("side-")) {
          const princess = bodiceLevel(levels, y, "princessX") + (rear ? -.5 : .5) * frontExtraAt(y);
          x += 3 + levels[0].princessX - 2 * princess;
        }
        return paper.onRow(x, y);
      });
      panel.userData.patternMaterial = layer;
      panels.push(panel);
    }
    if (bustier && upperPanel) {
      const halves = splitAlongSeam(geometry, i => {
        const y = -uv.getY(i);
        const x = bodiceLevel(levels, y, "princessX") + (rear ? -.5 : .5) * frontExtraAt(y);
        return Math.abs(uv.getX(i)) - x;
      });
      geometry.dispose();
      addPanel(halves[0], face);
      addPanel(halves[1], "side-" + face);
    } else addPanel(geometry, id);
  }
  for (let q = 0; q < 4; q++) {
    if (openTop) section(q, Math.min(frontNeck, backNeck, sideDepth), waistY, true, false);
    else section(q, 0, waistY, true, false);
    if (!showLining) section(q, waistY, length, false, waistSeam);
  }
  const fabric = { at: (a,t,lift) => atDepth(a,t*length,lift), atDepth, top: yAtDepth(0), depthAtY,
    chestLevel: arm / length, hipLevel: hipY / length, panels, bodiceMountY: closed && skin ? yAtDepth(arm) : undefined };
  function stitch(path, material, radius, steps) {
    tube(parent, sample(steps, path), radius, material, steps + 1);
  }
  // A finished neckline, two bound armholes, and two short shoulder joins.
  if (openTop) stitch(t => atDepth(t * TAU, neckDepth(t * TAU), .065), pal.seam, .115, 90);
  else {
    for (const sign of [-1, 1]) {
      for (const rear of [false, true]) {
        const angle = phi => sign * (rear ? Math.PI - phi : phi);
        stitch(t => {
          const a = angle(closed.neckEnd*t);
          return atDepth(a, neckDepth(a, rear), .065, rear);
        }, pal.seam, .105, 28);
        stitch(t => atDepth(sign * quarter, lerp(drop, arm, t), .075, rear), pal.seam, .098, 44);
      }
      stitch(t => {
        const a = sign * lerp(closed.neckEnd, quarter, t);
        return atDepth(a, neckDepth(a), .085);
      }, pal.thread, .07, 22);
    }
  }
  for (const side of [-quarter, quarter]) {
    stitch(t => atDepth(side, lerp(openTop ? sideDepth : arm, showLining ? waistY : length, t), .075), pal.seam, .065, 88);
  }
  if (strappy && !showLining) {
    sewShoulderStraps(parent, form, yAtDepth(0), atDepth, frontEdge, backEdge, strapX, strapWidth,
      style.strapLength ?? referenceLength, piecePalette(pal, "strap", "straps"), paperSheet(draft, "strap"));
  }
  if (bustier) {
    const bodice = pal.zones?.bodice ?? pal;
    for (const rear of [false, true]) for (const sign of [-1,1]) {
      stitch(t => {
        const y = lerp(style.princessTopY ?? levels[0].y, waistY, t);
        const x = bodiceLevel(levels, y, "princessX") + (rear ? -.5 : .5) * frontExtraAt(y);
        const a = (rear ? Math.PI : 0) + sign * angleAtWidth(x / cutWidth(rear, false, y));
        return atDepth(a, y, .095);
      }, bodice.seam, .09, 55);
    }
  }
  if (waistSeam)
    stitch(t => atDepth(t * TAU, waistY, .075), pal.seam, .115, 110);
  if (showLining) {
    if (!waistSeam) stitch(t => atDepth(t * TAU, waistY, .07), pal.seam, .075, 100);
    return fabric;
  }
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
      }, piecePalette(pal, "pocket", "pockets"));
  }
  return fabric;
}
