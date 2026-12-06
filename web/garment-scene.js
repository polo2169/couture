import * as THREE from "three";
import { sewnPatch } from "./garment-scene-pocket.js";
import { shirtSurface } from "./garment-scene-shirt.js";
import { trouserPelvis } from "./garment-scene-trouser-fit.js";
import { trouserPanelProjection } from "./garment-scene-trouser-panel.js";
import {
  TAU,
  Y,
  clamp,
  cm,
  ellipse,
  mesh,
  piecePalette,
  splitAlongSeam,
  point,
  sample,
  smooth,
  surfaceMesh,
  tube,
} from "./garment-scene-geometry.js";

const { lerp } = THREE.MathUtils;
const circle = (parent, at, radius, material, n = 64) =>
  tube(
    parent,
    sample(n, (u) => at(u * TAU)),
    radius,
    material,
    n + 2,
  );

const faceAngles = {
  front: 0,
  back: Math.PI,
  left: Math.PI / 2,
  right: -Math.PI / 2,
};

// Signed flat-pattern offsets go towards the wearer's right, opposite to X.
function legPiece(pal, id, patternSign, pocket = false) {
  const leg = patternSign > 0 ? "right-leg" : "left-leg";
  return piecePalette(pal, id + ":" + leg, pocket && pal.zones?.pockets ? "pockets" : leg);
}

export function waistbandPanels(parent, draft, pal, sampleBand, rows) {
  const pieces = draft?.pieces?.filter(p => p.id.startsWith("waistband-")) ?? [];
  const bands = pieces.length > 1 ? pieces.map((p,i) => {
    const start = faceAngles[p.id.slice(10)];
    const next = faceAngles[pieces[(i + 1) % pieces.length].id.slice(10)];
    const length = THREE.MathUtils.euclideanModulo(start - next, TAU);
    return {id:p.id, start:start - length, length};
  }) : [{id:"waistband", start:0, length:TAU}];
  for (const {id,start,length} of bands) {
    const cloth = piecePalette(pal, id, "waistband");
    const g = surfaceMesh((u,v) => sampleBand(start + length*u, v), Math.max(4, Math.ceil(80 * length / TAU)), rows);
    const template = draft?.pieces?.find(p=>p.id===id);
    const lengthMark = template?.marks?.find(m=>m.label === "Fin de croisure")?.points[0]?.[1];
    const seam = template?.editSeam ?? template?.seam;
    if (seam) {
      const uv = g.attributes.uv, xy = new Float32Array(uv.count*2);
      const sewnLength = lengthMark ?? Math.max(...seam.map(p=>p[1]));
      const fold = Math.max(...seam.map(p=>p[0]))/2;
      for (let i=0;i<uv.count;i++) {
        xy[2*i] = rows === 1 ? fold : uv.getY(i)*fold;
        xy[2*i+1] = (1-uv.getX(i))*sewnLength;
      }
      g.setAttribute("patternXY", new THREE.BufferAttribute(xy,2));
    }
    const part = mesh(parent, g, cloth.belt);
    Object.assign(part.userData, {zone:"waist", patternPiece:id});
  }
}

export function waistbandOpenings(d, draft) {
  const zip = draft?.fasteners?.zip ?? d.s.zipConfig;
  const buttons = draft?.fasteners?.buttons ?? d.s.buttonConfig;
  const positions = new Set();
  if (d.s.fly ?? d.garment === "trousers")
    positions.add(zip?.position ?? "front");
  if (
    d.s.buttons &&
    buttons?.mode === "opening" &&
    buttons.orientation === "vertical" &&
    cm(buttons.offset, 0) === 0
  )
    positions.add(buttons.position ?? "front");
  if (!positions.size && d.garment === "skirt") positions.add("back");
  return Array.from(positions, (position) => faceAngles[position] ?? 0);
}

export function makeShirt(parent, d, pal, draft) {
  const fabric = shirtSurface(parent, d, pal, draft);
  if (fabric.tailored) return fabric;
  const chest = draft?.finishedChest ?? d.chest + cm(d.s.ease, 12);
  if (d.s.pocket) {
    const width = Math.min(13, chest * 0.105);
    addPatchPockets(
      parent,
      d,
      pal,
      fabric,
      draft,
      "front",
      chest / 8 - width / 2,
      fabric.chestLevel * d.length + 1,
      width,
      width * 1.08,
    );
  }
  const darts = draft?.style?.darts ?? [];
  for (const { place, points } of darts)
    addSewnDart(parent, d, pal, fabric, place, points);
  for (const panel of draft?.panels ?? []) {
    const a = panel.id === "back" ? Math.PI : 0;
    for (const mark of panel.marks ?? []) {
      if (mark.type === "dart" && !darts.length)
        addSewnDart(parent, d, pal, fabric, panel.id, mark.points);
      if (mark.type !== "slit") continue;
      for (const offset of [-0.012, 0.012]) {
        tube(
          parent,
          sample(16, (v) =>
            fabric.atDepth(
              a + offset,
              lerp(mark.points[0][1], mark.points.at(-1)[1], v),
              0.084,
            ),
          ),
          0.084,
          pal.seam,
        );
      }
    }
  }
  return fabric;
}

// Project a traced seam along the curved cloth, including its intermediate
// points. A straight 3D chord through the two ends disappears inside the shell.
function seamPoints(fabric, d, place, points, side, lift) {
  const path = [];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1],
      [x1, y1] = points[i];
    const count = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.7));
    for (let j = i === 1 ? 0 : 1; j <= count; j++) {
      const t = j / count;
      const x = lerp(x0, x1, t), y = lerp(y0, y1, t);
      path.push(fabric.panelPoint
        ? fabric.panelPoint(place, side, x, y, lift)
        : surfaceSpot(fabric, d, place, y, side * x, lift));
    }
  }
  return path;
}

function addSewnDart(parent, d, pal, fabric, place, points) {
  if (!points?.length || !["front", "back"].includes(place)) return;
  const traced =
    points.length === 3
      ? [
          [
            (points[0][0] + points[2][0]) / 2,
            (points[0][1] + points[2][1]) / 2,
          ],
          points[1],
        ]
      : points;
  for (const sign of [-1, 1]) {
    const line = seamPoints(fabric, d, place, traced, sign, 0.095);
    if (line.length > 1) tube(parent, line, 0.076, pal.seam, line.length + 1);
  }
}

export function makeTrousers(parent, d, pal, draft, fitting) {
  const { s, length } = d;
  const style = draft?.style || {};
  const denim = d.patternId === "five-pocket-jeans";
  const pressed = !!style.frontCrease && !!style.backCrease;
  const finishedHip = draft?.finishedHip ?? d.hip + cm(s.hipEase, 4);
  const finishedWaist = draft?.finishedWaist ?? d.waist + cm(s.ease, 4);
  const [wx, wz] = ellipse(finishedWaist, 1.4);
  const [hx, hz] = ellipse(finishedHip, 1.48);
  const [tx, tz] = ellipse(
    draft?.finishedThigh ??
      Math.max(d.thigh + (d.profile === "enfant" ? 4 : 6), finishedHip * 0.55),
    0.87,
  );
  const hemCirc = Math.max(
    15,
    clamp((d.thigh + 6) * 0.66, 24, 58) + cm(s.flare, 0),
  );
  const [ex, ez] = ellipse(draft?.hemCircumference ?? hemCirc, 1.05);
  const fork = draft?.crotchY ?? clamp(d.rise - d.beltHeight, 5, length * 0.82);
  const hipDepth =
    draft?.hipY ??
    clamp(Math.min(d.hipDepth, d.rise * 0.76) - d.beltHeight, 2, fork * 0.91);
  const kneeY =
    draft?.kneeY ??
    fork +
      clamp((0.53 * d.inseam) / (length - fork), 0.27, 0.72) * (length - fork);
  const seatLift = draft?.backRiseLift ?? Math.min(3, d.rise * 0.085);
  const wide = draft?.style?.leg === "wide" || d.patternId === "wide-trousers";
  // Walk each quarter leg at the knee on the stitching line, before adding
  // the front and back widths to obtain one sewn leg circumference.
  const kneeMarks = (draft?.panels ?? []).map((panel) => {
    const marks = panel.marks?.filter(
      (m) => m.type === "notch" && m.label.includes("Genou"),
    );
    return marks?.length === 2
      ? Math.abs(marks[0].points.at(-1)[0] - marks[1].points[0][0])
      : 0;
  });
  const kneeCirc =
    draft?.legBalanceCircumference ?? draft?.style?.kneeCircumference ??
    (kneeMarks.length === 2 && kneeMarks.every((n) => n > 0)
      ? kneeMarks[0] + kneeMarks[1]
      : lerp(
          draft?.finishedThigh ?? d.thigh + 6,
          draft?.hemCircumference ?? hemCirc,
          0.76,
        ));
  const [kx, kz] = ellipse(kneeCirc, 0.97);
  const stance = Math.max(tx + 0.5, ex + 0.65);
  // The draft starts at the lower edge of the waistband. Register its top
  // at the waist, and allow the casual cuts to sit slightly below it.
  const band = d.beltHeight || 0;
  const casualDrop = denim ? .012 : d.patternId === "chinos" ? .008 : 0;
  const referenceWaist = fitting ? band + casualDrop * d.height : 0;
  let saddleY = fitting?.legs.crotch;
  if (fitting?.trunk) {
    for (let y = Math.floor(saddleY); fitting.trunk.has(y); y--) {
      const {skin} = fitting.trunk.get(y);
      if (!skin[0] && !skin[skin.length / 2]) break;
      saddleY = y;
    }
  }
  // Register the hem from the measured ankle. A cropped or longer draft
  // keeps its difference from the full inseam when the waistband moves.
  const wornFork = fitting ? Math.max(referenceWaist + 1, -saddleY + d.height * .029) : fork;
  // A mid-rise cut starts at its drafted distance above the worn crotch.
  // Stretching the front rise to reach the natural waist lifts the pockets
  // and waistband, especially on forms with a deeper seat.
  const wornWaist = fitting && casualDrop && draft?.crotchY
    ? clamp(wornFork - fork, referenceWaist, Math.max(referenceWaist, band + d.hipDepth * .32))
    : referenceWaist;
  const wornHem = fitting ? Math.max(wornFork+1, -fitting.legs.ankle + length - fork - d.inseam) : length;
  const toWorn = depth => depth < fork
    ? wornWaist + depth / fork * (wornFork - wornWaist)
    : lerp(wornFork, wornHem, (depth-fork)/(length-fork));
  const depthAtY = y => -y < wornFork
    ? (-y - wornWaist) / (wornFork - wornWaist) * fork
    : lerp(fork,length,(-y-wornFork)/(wornHem-wornFork));
  const pelvis = fitting?.trunk && trouserPelvis(d, fitting, -wornFork, y => {
    const depth = depthAtY(y);
    const hipWidth = lerp(wx, hx, smooth(depth / hipDepth));
    const thighWidth = lerp(2 * tx, stance + kx, smooth((depth - fork) / (kneeY - fork)));
    return lerp(hipWidth, thighWidth, smooth((depth - hipDepth) / Math.max(1, fork - hipDepth)));
  }, finishedWaist - d.waist, finishedHip - d.hip);
  function shell(side, u, t, lift = 0) {
    const depth = clamp(t, 0, 1) * length;
    const hipMix = smooth(depth / hipDepth);
    const gather = draft?.elasticWaist ? .52 * Math.cos(18 * Math.PI * u) * (1 - hipMix) ** 2 : 0;
    const a = u * Math.PI;
    const rear = Math.max(0, -Math.cos(a));
    const y = -toWorn(depth - seatLift * rear ** 2 * (1 - hipMix));
    const seatWeight = pelvis ? smooth((y + wornFork + d.thigh * .42) / (d.thigh * .21)) : 0;
    const fitted = seatWeight ? pelvis(side, u, y, lift, gather) : null;
    if (seatWeight === 1) return fitted;
    const b = 2 * a - Math.PI / 2;
    const lower = depth >= fork;
    const progress = clamp((depth - fork) / Math.max(1, length - fork), 0, 1);
    const startFork = hipDepth * .45;
    const join = smooth((depth - startFork) / Math.max(2, fork - startFork));
    // Keep the seat round down to the full hip. Only the centre seam curves
    // sharply underneath. Blending the entire back to the thigh too early
    // drew both pockets into a deep V well above the crotch.
    const seatStart = lerp(startFork, Math.min(hipDepth * .70, fork * .58), rear * rear);
    const seatJoin = smooth((depth - seatStart) / Math.max(2, fork - seatStart));
    const ratio =
      depth < kneeY
        ? smooth((depth - fork) / (kneeY - fork))
        : smooth((depth - kneeY) / (length - kneeY));
    const rx = depth < kneeY ? lerp(tx, kx, ratio) : lerp(kx, ex, ratio);
    const rz = depth < kneeY ? lerp(tz, kz, ratio) : lerp(kz, ez, ratio);
    const centerX = lerp(tx, stance, smooth(progress));
    const cb = Math.cos(b),
      sb = Math.sin(b);
    const cloth =
      (wide ? 0.59 : 0.27) *
      (Math.sin(5 * b + 0.4 * Math.sin(4 * t)) +
        0.47 * Math.cos(7 * b - 1.2 * t)) *
      (0.2 + 0.8 * smooth(progress)) *
      Math.min(1, (1 + sb) * 3);
    const kneePhase = (depth - kneeY) * .39;
    const kneeBreak = (denim ? .55 : wide ? .35 : .23) *
      lerp(Math.cos(2 * b + kneePhase), Math.cos(3 * b + kneePhase), .6) *
      Math.exp(-(((depth - kneeY) / Math.max(4, length * .07)) ** 2));
    // A pressed centre line forms a ridge in the fabric. Below the fork
    // the draft's front and back crease marks bisect the knee and the hem.
    const crease = pressed
      ? Math.exp(-((sb / 0.17) ** 2)) *
        Math.min(1.05, rz * 0.13) *
        smooth((depth - fork + 5) / 10)
      : 0;
    const legRad = cloth * (pressed ? 0.31 : 1) + kneeBreak + crease + lift;
    const x = centerX + sb * (rx + legRad);
    // At the top of each thigh the two quarters meet the centre seam with a
    // horizontal tangent. Lower down they form a free elliptical leg.
    const innerBlend =
      Math.max(0, -sb) ** 2 *
      (1 - smooth((depth - fork) / Math.max(6, fork * 0.65)));
    let profileZ = lerp(cb, Math.sign(cb) * smooth(Math.abs(cb)), innerBlend);
    if (pressed) {
      // Ironing flattens each quarter toward the crease. Its two planes
      // catch light on opposite sides of the central ridge, front and back.
      const ironed = Math.sign(cb) * (1 - Math.abs(sb) ** 1.14) ** 0.59;
      profileZ = lerp(profileZ, ironed, 0.88 * smooth((depth - fork + 5) / 12));
    }
    const centerZ = -.62 + 1.25 * Math.sin(Math.PI * progress) - .35 * progress;
    const z = centerZ + profileZ * (rz + legRad);
    if (lower) {
      const p = point(side * x, y, z);
      if (fitting) {
        // Follow the calf and ankle of the measured leg, including the
        // backward bend of the shin. The foot projects out of the hem.
        const level = Math.max(y, fitting.legs.ankle);
        const row = Math.floor(level), sections = fitting.rightLeg;
        const lo = sections?.get(row), hi = sections?.get(row + 1) ?? lo;
        if (lo) {
          const blend = smooth((depth - fork) / Math.max(5, d.thigh * .2));
          p.x += side * blend * (lerp(lo.x, hi.x, level-row) - centerX);
          p.z += blend * (lerp(lo.z, hi.z, level-row) - centerZ);
        }
      }
      return fitted ? p.lerp(fitted, seatWeight) : p;
    }
    const pelvisX = lerp(wx, hx, hipMix) + lift + gather;
    const pelvisZ = lerp(wz, hz, hipMix) + lift + gather;
    const seat = rear * rear;
    const cheek = Math.exp(-(((Math.sin(a) - .47) / .33) ** 2)) *
      Math.exp(-(((depth - .93 * hipDepth) / (.52 * hipDepth)) ** 2));
    const backFullness = hz * .18 * rear * cheek;
    // At the fork a single waist tube branches into two closed leg tubes.
    // The two front and back centre seams meet at one point per leg.
    return point(
      u === 0 || u === 1 ? 0 : side * lerp(pelvisX * Math.sin(a), x, join),
      y,
      lerp(
        pelvisZ * Math.cos(a) - 0.38 * hipMix - 0.63 * seat * hipMix - backFullness,
        z,
        seatJoin,
      ),
    );
  }
  const at = (a, t, lift = 0) => {
    const angle = THREE.MathUtils.euclideanModulo(a, TAU),
      side = angle > Math.PI ? -1 : 1;
    return shell(side, (side === 1 ? angle : TAU - angle) / Math.PI, t, lift);
  };
  const leg = (side, b, t, lift = 0) => {
    // At and below the fork, zero on the ring is the front of the leg.
    const angle = THREE.MathUtils.euclideanModulo(b, TAU);
    if (t * length >= fork - 0.00001)
      return shell(
        side,
        THREE.MathUtils.euclideanModulo(angle + Math.PI / 2, TAU) / TAU,
        t,
        lift,
      );
    return shell(side, Math.acos(Math.cos(angle)) / Math.PI, t, lift);
  };
  const panels = [];
  const rows = Math.max(54, Math.ceil(length));
  const forkFraction = fork / length, forkRow = clamp(Math.round(rows * forkFraction), 1, rows - 1);
  function panelRow(v) {
    const r = (1-v) * rows;
    return r < forkRow ? forkFraction * r / forkRow
      : lerp(forkFraction, 1, (r - forkRow) / (rows - forkRow));
  }
  function waistbandAt(angle, v, lift = 0) {
    const base = at(angle, 0, lift + .13);
    base.y += d.beltHeight * v;
    if (!pelvis) return base;
    // The waistband laps over the body seam, including between its notches.
    base.y -= .12 * (1 - v);
    const a = THREE.MathUtils.euclideanModulo(angle, TAU);
    const side = a <= Math.PI ? 1 : -1;
    const u = (side === 1 ? a : TAU - a) / Math.PI;
    const gather = draft?.elasticWaist ? .52 * Math.cos(18 * Math.PI * u) : 0;
    return pelvis(side, u, base.y, lift + .13, gather);
  }
  const body = { at, fork, leg, panels, seatLift, depthAtY };
  body.atDepth = (a, depth, lift = 0) => {
    const rear = seatLift * Math.max(0, -Math.cos(a)) ** 2;
    let panelDepth = depth;
    if (rear && depth < hipDepth) {
      // At the elevated back waist, invert the height to find the garment row.
      let lo = 0,
        hi = hipDepth;
      for (let i = 0; i < 11; i++) {
        const mid = (lo + hi) * 0.5;
        if (mid - rear * (1 - smooth(mid / hipDepth)) < depth) lo = mid;
        else hi = mid;
      }
      panelDepth = (lo + hi) * 0.5;
    }
    const waistDepth = -rear;
    if (depth < waistDepth && d.beltHeight) {
      return waistbandAt(a, Math.min(1, (waistDepth - depth) / d.beltHeight), lift);
    }
    return at(a, clamp(panelDepth / length, 0, 1), lift);
  };
  body.draftPieces = draft?.pieces;
  body.panelPoint = trouserPanelProjection(draft?.panels, body, length, hipDepth);
  for (const side of [-1, 1]) {
    const legZone = side > 0 ? "left-leg" : "right-leg";
    const cloth = legPiece(pal, "front", -side);
    for (const face of ["front", "back"]) {
      const panelCloth = legPiece(pal, face, -side);
      const yokeCloth = legPiece(pal, "back-yoke", -side);
      const yokeLine = face === "back" && body.panelPoint && style.backYokeSeam;
      const grain = [];
      const geometry = surfaceMesh((u, v) => {
        const sector = side === 1 ? u : 1 - u;
        const back = face === "back";
        const p = shell(side, (sector + Number(back)) / 2, panelRow(v));
        if (body.panelPoint) {
          const paperDepth = depthAtY(p.y);
          const flatX = body.panelPoint.flatX(face, paperDepth, back ? 1-sector : sector);
          grain.push((back ? -side : side) * flatX, -paperDepth);
        }
        return p;
      }, 32, rows);
      if (grain.length) geometry.setAttribute("uv1", new THREE.Float32BufferAttribute(grain, 2));
      function addPanel(geo, id, palette) {
        // Apply the exact same handedness as the cut template. A paired
        // template shares one set of paper coordinates across both limbs.
        const handedId = id + ":" + legZone;
        const handed = draft?.pieces?.find(p=>p.id===handedId);
        const grain = geo.attributes.uv1;
        if (grain) {
          const xy = new Float32Array(grain.count*2);
          const grainSign = face === "back" ? -side : side;
          for (let i=0; i<grain.count; i++) {
            xy[2*i] = grain.getX(i)*(handed ? 1 : grainSign);
            xy[2*i+1] = -grain.getY(i);
          }
          geo.setAttribute("patternXY", new THREE.BufferAttribute(xy,2));
        }
        const piece = mesh(parent, geo, palette.fabric);
        piece.userData.patternPiece = id + ":" + legZone;
        panels.push(piece);
      }
      if (yokeLine?.length) {
        const start = yokeLine[0], end = yokeLine.at(-1);
        const slope = (end[1] - start[1]) / (end[0] - start[0]);
        const [yoke, back] = splitAlongSeam(geometry, i =>
          -grain[2*i + 1] - start[1] - slope * (-side * grain[2*i] - start[0]));
        addPanel(yoke, "back-yoke", yokeCloth);
        addPanel(back, "back", panelCloth);
        geometry.dispose();
      } else addPanel(geometry, face, panelCloth);
    }
    for (const b of [Math.PI / 2, 1.5 * Math.PI]) {
      const start = b > Math.PI ? fork / length : 0;
      tube(
        parent,
        sample(30, (u) => leg(side, b, lerp(start, 1, u), 0.055)),
        0.075,
        cloth.seam,
      );
      if (denim && b < Math.PI) {
        tube(
          parent,
          sample(48, (u) => leg(side, b + 0.045, lerp(start, 1, u), 0.095)),
          0.072,
          pal.topstitch,
          52,
        );
      }
    }
    for (const depth of [length - 0.12, length - cm(s.hem, 3)]) {
      circle(
        parent,
        (b) => leg(side, b, depth / length, 0.05),
        0.067,
        depth > length - 0.2 ? cloth.seam : cloth.thread,
        50,
      );
    }
  }
  for (const angle of [0, Math.PI]) {
    tube(
      parent,
      sample(26, (u) => at(angle, (u * fork) / length, 0.04)),
      0.067,
      pal.seam,
    );
  }
  for (const panel of draft?.panels ?? []) {
    for (const m of panel.marks ?? [])
      if (m.type === "dart")
        addSewnDart(parent, d, pal, body, panel.id, m.points);
  }
  const pocketOutline = draft?.patchPocket?.outline;
  addTrouserDetails(parent, d, pal, body, style, denim, pocketOutline, draft?.panels?.find(p => p.id === "front"));
  if (s.pocket && !style.rearWelt && !style.rearPatchPocket && !draft?.patchPocket?.outline?.length) {
    const width = Math.min(14, finishedHip * 0.122);
    addPatchPockets(
      parent,
      d,
      pal,
      body,
      draft,
      "back",
      finishedHip / 8 - width / 2,
      Math.max(3, hipDepth * 0.48),
      width,
      width * 1.1,
    );
  }
  if (d.beltHeight) {
    const waistband = piecePalette(pal, "waistband", "waistband");
    waistbandPanels(parent, draft, pal, waistbandAt, 4);
    for (const v of [0.05, 0.95])
      circle(
        parent,
        (a) => waistbandAt(a, v, 0.04),
        0.073,
        denim ? pal.topstitch : waistband.thread,
      );
    const openings = waistbandOpenings(d, draft);
    for (const a of openings)
      tube(
        parent,
        sample(4, (v) => waistbandAt(a, v, 0.07)),
        0.083,
        waistband.seam,
        5,
      );
    const loopCount = draft?.style?.beltLoopCount ?? 5;
    const loopAngle = draft?.style?.beltLoopWidth
      ? (draft.style.beltLoopWidth * TAU) / (draft.finishedWaist ?? d.waist)
      : 0.086;
    if (s.loops)
      for (let i = 0; i < loopCount; i++) {
        const a = (openings[0] ?? 0) + ((i + 0.5) * TAU) / loopCount;
        mesh(
          parent,
          surfaceMesh(
            (u, v) =>
              waistbandAt(
                a + (u - 0.5) * loopAngle,
                v,
                0.25 + 0.1 * Math.sin(v * Math.PI),
              ),
            3,
            5,
          ),
          piecePalette(pal, "loops", "waistband").fabric,
        ).userData.patternPiece = "loops";
      }
  }
  return {
    ...body,
    hipLevel: hipDepth / length,
    hems: [-1, 1].map((side) => (a, t, lift) => leg(side, a, t, lift)),
  };
}

function addTrouserDetails(parent, d, pal, body, style, denim, pocketOutline, front) {
  const spot = (place, side, x, y, lift) =>
    body.panelPoint && y >= 0 ? body.panelPoint(place, side, x, y, lift) : surfaceSpot(body, d, place, y, side * x, lift);
  const trace = (place, side, path, lift, material, radius) => {
    const points = seamPoints(body, d, place, path, side, lift);
    tube(parent, points, radius, material, Math.max(8, points.length * 2));
  };
  if (style.flyTopstitch?.length > 1) {
    trace(
      "front",
      -1,
      style.flyTopstitch,
      0.12,
      denim ? pal.topstitch : pal.thread,
      0.09,
    );
  }
  if (style.waistButton) {
    const { offset, depth, diameter } = style.waistButton;
    const atButton = (lift) => spot("front", 1, offset, depth, lift);
    const group = new THREE.Group();
    group.position.copy(atButton(0.36));
    group.quaternion.setFromUnitVectors(
      Y,
      atButton(1).sub(atButton(0)).normalize(),
    );
    parent.add(group);
    const radius = diameter / 2;
    mesh(
      group,
      new THREE.CylinderGeometry(radius, radius, 0.24, 20),
      denim ? pal.brass : pal.button,
    );
    if (denim) {
      const boss = mesh(
        group,
        new THREE.CylinderGeometry(radius * 0.66, radius * 0.72, 0.08, 20),
        pal.brass,
      );
      boss.position.y = 0.135;
    } else {
      for (const x of [-1, 1]) {
        const hole = mesh(
          group,
          new THREE.CylinderGeometry(radius * 0.13, radius * 0.13, 0.025, 8),
          pal.darkMetal,
        );
        hole.position.set(x * radius * 0.32, 0.125, 0);
      }
    }
  }
  for (const side of [-1, 1]) {
    const legZone = side > 0 ? "right-leg" : "left-leg";
    const cloth = legPiece(pal, "front", side);
    const facing = legPiece(pal, "pocket-facing", side, true);
    const patchId = style.rearPatchPocket || style.rearWelt || denim ||
      ["chinos", "dress-trousers"].includes(d.patternId) ? "back-patch" : "pocket";
    const patch = legPiece(pal, patchId, side, true);
    const pocket = legPiece(pal, "rear-welt", side, true);
    const opening = style.frontPocketOpening;
    if (opening?.length > 1) {
      if (front) {
        // The contrast facing is exposed between the shaped entry and the
        // side seam. Keep its print on the same grain as the flat facing.
        const xy = [], endY = opening.at(-1)[1];
        const strip = surfaceMesh((u,v) => {
          const y = (1-v) * endY;
          const intersect = path => {
            let max = -Infinity;
            for (let i = 1; i < path.length; i++) {
              const [x1,y1] = path[i-1], [x2,y2] = path[i];
              if ((y-y1)*(y-y2) > 0) continue;
              max = Math.max(max, y1 === y2 ? Math.max(x1,x2) : lerp(x1,x2,(y-y1)/(y2-y1)));
            }
            return max;
          };
          const x = lerp(intersect(opening),intersect(front.seam),side < 0 ? u : 1-u);
          xy.push(-side*x,-y);
          return spot("front",side,x,y,.10);
        },8,18);
        strip.setAttribute("uv1", new THREE.Float32BufferAttribute(xy,2));
        const handedId = "pocket-facing:"+legZone;
        const handed = body.draftPieces?.some(p=>p.id===handedId);
        const coords = new Float32Array(xy);
        for (let i=0; i<coords.length; i+=2) {
          coords[i] *= handed ? 1 : -side;
          coords[i+1] *= -1;
        }
        strip.setAttribute("patternXY",new THREE.BufferAttribute(coords,2));
        mesh(parent,strip,facing.fabric).userData.patternPiece = handedId;
      }
      trace("front", side, opening, 0.17, cloth.seam, denim ? 0.15 : 0.18);
      trace(
        "front",
        side,
        opening.map(([x, y]) => [x - 0.36, y + 0.26]),
        0.16,
        denim ? pal.topstitch : cloth.thread,
        0.064,
      );
      if (denim) {
        trace(
          "front",
          side,
          opening.map(([x, y]) => [x - 0.7, y + 0.53]),
          0.16,
          pal.topstitch,
          0.06,
        );
        for (const [x, y] of style.frontRivets ?? []) {
          const rivet = mesh(
            parent,
            new THREE.SphereGeometry(0.32, 12, 8),
            pal.brass,
          );
          rivet.position.copy(spot("front", side, x, y, 0.19));
        }
      }
    }
    const patchTag = (id) => {
      const handed = body.draftPieces?.find(p=>p.id===id+":"+legZone);
      return {id:handed?.id ?? id, mirror:!!handed && (id==="coin-pocket" ? side>0 : side<0)};
    };
    if (style.coinPocket?.length && side === 1)
      sewnPatch(parent, style.coinPocket, (x,y,lift) => spot("front",side,x,y,lift), legPiece(pal, "coin-pocket", side, true), denim, true, patchTag("coin-pocket"));
    if (pocketOutline?.length)
      sewnPatch(parent, pocketOutline, (x, y, lift) => spot("back", side, x, y, lift), patch, denim, true, patchTag(patchId));
    else if (style.rearPatchPocket?.length)
      sewnPatch(parent, style.rearPatchPocket, (x,y,lift) => spot("back",side,x,y,lift), patch, denim, true, patchTag(patchId));
    if (style.backYokeSeam?.length) {
      trace("back", side, style.backYokeSeam, 0.1, cloth.seam, 0.115);
      for (const shift of [-0.18, -0.6]) {
        trace(
          "back",
          side,
          style.backYokeSeam.map(([x, y]) => [x, y + shift]),
          0.14,
          pal.topstitch,
          0.068,
        );
      }
    }
    if (style.frontPleat?.length) {
      const [a, b] = style.frontPleat;
      const fold = (u, v) => {
        const width = (1 - v * v) * 2.05;
        return spot(
          "front",
          side,
          lerp(a[0], b[0], v) + width * u,
          lerp(a[1], b[1], v),
          (0.97 * (1 - u) ** 2 + 0.09) * (1 - v * v),
        );
      };
      mesh(
        parent,
        surfaceMesh(
          (u, v) => {
            const depth = lerp(a[1], b[1], v);
            return spot(
              "front",
              side,
              lerp(a[0], b[0], v) - (1 - u) * 0.31 * (1 - v * v),
              depth,
              (0.07 + 0.85 * u) * (1 - v * v),
            );
          },
          3,
          18,
        ),
        cloth.lining,
      );
      mesh(parent, surfaceMesh(fold, 8, 18), cloth.fabric);
    }
    if (style.rearWelt?.length > 1) {
      const [a, b] = style.rearWelt;
      const height = style.weltHeight ?? 1.3;
      const welt = (u, v, extra = 0) =>
        spot("back", side, lerp(a[0], b[0], u), lerp(a[1], b[1], u) + (v - .5) * height,
          .13 + .16 * (1-v) + .09 * Math.sin(Math.PI*v) + extra);
      // Single raised lip below the slit, as sewn from the folded welt piece.
      mesh(parent, surfaceMesh((u,v) => welt(side > 0 ? u : 1-u, 1-v), 24, 5), pocket.pocket).userData.patternPiece = "rear-welt:"+legZone;
      tube(parent, sample(32, u => welt(u, 0)), .104, cloth.lining, 34);
      tube(parent, sample(32, u => welt(u, .88, .035)), .047, pocket.thread, 34);
      for (const u of [0, 1])
        tube(
          parent,
          sample(5, (v) => welt(u, v, .025)),
          0.073,
          pocket.thread,
          7,
        );
    }
  }
}

// The same horizontal cross-section is used to display a drafted mark and to
// convert a click back to the distance on its front, back or side panel.
function section(fabric, d, place, depth, sign) {
  const t = clamp(depth / d.length, 0, 1);
  const centre = place === "front" || place === "back";
  if (fabric.leg && depth > fabric.fork) {
    const side = centre ? -sign : place === "left" ? 1 : -1;
    const axis = centre ? Math.PI * 1.5 : Math.PI * 0.5;
    const direction = centre ? (place === "front" ? 1 : -1) : -sign;
    return (f, lift = 0) =>
      fabric.leg(side, axis + f * Math.PI * direction, t, lift);
  }
  const direction = (place === "back" || place === "right" ? 1 : -1) * sign;
  return (f, lift = 0) => {
    const a = faceAngles[place] + f * direction * Math.PI * 0.5;
    return fabric.atDepth
      ? fabric.atDepth(a, depth, lift)
      : fabric.at(a, t, lift);
  };
}

function surfaceSpot(fabric, d, place, depth, offset, lift = 0) {
  const at = section(fabric, d, place, depth, Math.sign(offset) || 1);
  if (Math.abs(offset) < 0.0001) return at(0, lift);
  const steps = 40;
  let last = at(0),
    remaining = Math.abs(offset);
  for (let i = 1; i <= steps; i++) {
    const next = at(i / steps),
      run = next.distanceTo(last);
    if (run >= remaining) return at((i - 1 + remaining / run) / steps, lift);
    last = next;
    remaining -= run;
  }
  return at(1, lift);
}

function fasteningOrigin(fabric, place, length) {
  if (fabric.leg) return place === "back" ? -fabric.seatLift : 0;
  if (fabric.frontNeck == null) return 0;
  if (place === "front") return fabric.frontNeck;
  if (place === "back") return fabric.backNeck;
  return fabric.chestLevel * length;
}

export function pickedButtonPoint(fabric, d, draft, place, hit, settled) {
  const depth =
    d.garment === "trousers"
      ? (fabric.depthAtY?.(hit.point.y) ?? -hit.point.y)
      : d.garment === "shirt"
        ? (fabric.depthAtY?.(hit.point.y) ?? fabric.top - hit.point.y)
        : d.length * (settled?.uvs?.length ? hit.uv.y : 1 - hit.uv.y);
  const button = draft?.fasteners?.buttons;
  const origin =
    button?.position === place
      ? button.originDepth
      : fasteningOrigin(fabric, place, d.length);
  if (depth < origin) return null;
  let bestDistance = Infinity,
    offset = 0;
  const steps = 60;
  for (const sign of [-1, 1]) {
    const at = section(fabric, d, place, depth, sign);
    let length = 0,
      last = at(0);
    for (let i = 1; i <= steps; i++) {
      const next = at(i / steps);
      const line = new THREE.Line3(last, next);
      const run = line.distance();
      if (run > 1e-5) {
        const f = line.closestPointToPointParameter(hit.point, true);
        const distance = line
          .at(f, point(0, 0, 0))
          .distanceToSquared(hit.point);
        if (distance < bestDistance) {
          bestDistance = distance;
          offset = sign * (length + f * run);
        }
      }
      length += run;
      last = next;
    }
  }
  // Reject hits on the other face or leg. Snap close taps to the centre seam so
  // a sewn-down opening can be placed with an ordinary mouse or touch screen.
  if (bestDistance > 1.5 ** 2) return null;
  return {
    start: Math.round((depth - origin) * 10) / 10,
    offset: Math.abs(offset) <= 1 ? 0 : Math.round(offset * 10) / 10,
  };
}

function addPatchPockets(
  parent,
  d,
  pal,
  fabric,
  draft,
  place,
  x,
  y,
  width,
  height,
) {
  if (draft?.patchPocket?.outline?.length) {
    for (const side of [-1, 1])
      sewnPatch(parent, draft.patchPocket.outline, (px, py, lift) =>
        surfaceSpot(fabric, d, place, py, side * px, lift), piecePalette(pal, "pocket", "pockets"));
    return;
  }
  const marks = draft?.panels
    ?.find((p) => p.id === place)
    ?.marks.find((m) => m.type === "pocket-position")?.points;
  if (marks?.length === 5) {
    [x, y] = marks[0];
    width = marks[1][0] - x;
    height = marks[3][1] - y;
  }
  for (const side of [-1, 1]) {
    const pocket = fabric.leg ? legPiece(pal, "pocket", side, true) : piecePalette(pal, "pocket", "pockets");
    const patch = (u, v) => {
      const depth = y + v * height * (1 - Math.abs(2 * u - 1) * 0.2);
      return surfaceSpot(fabric, d, place, depth, side * (x + u * width), 0.18);
    };
    const reverse = (place === "back") === (side === 1);
    mesh(
      parent,
      surfaceMesh((u, v) => patch(reverse ? 1 - u : u, v), 12, 8),
      pocket.pocket,
    ).userData.patternPiece = "pocket";
    for (const edge of [
      (u) => patch(u, 0),
      (u) => patch(0, u),
      (u) => patch(1, u),
      (u) => patch(u, 1),
    ]) {
      tube(parent, sample(16, edge), 0.079, pocket.thread, 17);
    }
  }
}

export function makeFasteners(parent, d, pal, fabric, draft) {
  const settings = d.s,
    shirt = d.garment === "shirt",
    trousers = d.garment === "trousers";
  const origin = (place) => fasteningOrigin(fabric, place, d.length);
  const buttonsEnabled = settings.buttons ?? shirt;
  const zipEnabled = settings.fly ?? trousers;
  const buttonsConfig = settings.buttonConfig,
    zipConfig = settings.zipConfig;
  const buttons =
    draft?.fasteners?.buttons ??
    (buttonsEnabled && (buttonsConfig || shirt || trousers)
      ? {
          position: "front",
          orientation: "vertical",
          start: 2,
          offset: 0,
          diameter: 1.2,
          spacing: shirt ? (d.profile === "enfant" ? 6 : 8) : 4,
          count: shirt ? (d.profile === "enfant" ? 4 : 5) : 3,
          mode: shirt ? "opening" : "decorative",
          holeDirection: "vertical",
          ...buttonsConfig,
        }
      : null);
  const zip =
    draft?.fasteners?.zip ??
    (zipEnabled && (zipConfig || buttonsConfig || shirt || trousers)
      ? {
          position: "front",
          length: d.profile === "enfant" ? 10 : 15,
          visible: true,
          ...zipConfig,
        }
      : null);
  if (buttons && buttonsEnabled) {
    const b = buttons,
      diameter = clamp(cm(b.diameter, 1.2), 0.5, 4),
      radius = diameter / 2;
    const dx =
      (b.orientation === "horizontal"
        ? 1
        : b.orientation === "diagonal"
          ? Math.SQRT1_2
          : 0) * (b.reverse ? -1 : 1);
    const dy =
      b.orientation === "vertical"
        ? 1
        : b.orientation === "diagonal"
          ? Math.SQRT1_2
          : 0;
    const start = (b.originDepth ?? origin(b.position)) + cm(b.start, 2),
      offset = cm(b.offset, 0);
    const spot = (depth, shift, lift) =>
      surfaceSpot(fabric, d, b.position, depth, shift, lift);
    const points =
      b.points ??
      Array.from(
        { length: clamp(Math.floor(cm(b.count, 3)), 1, 30) },
        (_, i) => ({
          depth: start + dy * i * cm(b.spacing, 4),
          offset: offset + dx * i * cm(b.spacing, 4),
        }),
      );
    if (
      b.mode === "opening" &&
      points.length &&
      !(trousers && points.length === 1 && points[0].depth < 0)
    ) {
      const first = points[0],
        last = points.at(-1);
      const halfWidth = Math.max(2.5, diameter + 1) / 2,
        pad = halfWidth + 0.25;
      const edge = b.orientation === "vertical" && Math.abs(offset) < 0.001;
      const top = edge
        ? (b.originDepth ?? origin(b.position))
        : first.depth - pad * dy;
      const bottom =
        edge && shirt && ["front", "back"].includes(b.position)
          ? (fabric.hemDepth?.(faceAngles[b.position]) ?? d.length)
          : last.depth + pad * dy;
      const at = (u, v, lift) => {
        const x =
          lerp(first.offset - pad * dx, last.offset + pad * dx, v) +
          (u - 0.5) * 2 * halfWidth * dy;
        const y = lerp(top, bottom, v) - (u - 0.5) * 2 * halfWidth * dx;
        return spot(y, x, lift);
      };
      // Surface winding follows the local positive offset direction relative to the camera.
      const reverse = b.position === "back" || b.position === "right";
      const band = piecePalette(pal, "buttonholes", shirt || d.garment === "skirt" ? b.position : null);
      mesh(
        parent,
        surfaceMesh((u, v) => at(reverse ? 1 - u : u, v, 0.16), 4, 38),
        band.belt,
      ).userData.patternPiece = "buttonholes";
      for (const u of [0.06, 0.94])
        tube(
          parent,
          sample(32, (v) => at(u, v, 0.22)),
          0.065,
          band.thread,
          36,
        );
    }
    for (const p of points) {
      const topDepth =
        (b.originDepth ?? origin(b.position)) - (trousers ? d.beltHeight : 0);
      if (
        p.depth < topDepth ||
        p.depth > (fabric.hemDepth?.(faceAngles[b.position]) ?? d.length)
      )
        continue;
      const here = (lift) => spot(p.depth, p.offset, lift);
      const out = here(0.8).sub(here(0)).normalize();
      const hLift = b.mode === "opening" ? 0.25 : 0.075;
      if (b.mode === "opening") {
        const half = (diameter + 0.2) / 2,
          horizontal = b.holeDirection === "horizontal";
        const hole = (n) =>
          spot(
            p.depth + (horizontal ? 0 : n),
            p.offset + (horizontal ? n : 0),
            hLift,
          );
        tube(
          parent,
          sample(4, (v) => hole(lerp(-half, half, v))),
          0.105,
          pal.darkMetal,
          5,
        );
        for (const sign of [-1, 1]) {
          const end = sign * half;
          tube(
            parent,
            [-0.14, 0.14].map((k) =>
              spot(
                p.depth + (horizontal ? k : end),
                p.offset + (horizontal ? end : k),
                hLift + 0.03,
              ),
            ),
            0.055,
            pal.thread,
            4,
          );
        }
      }
      const group = new THREE.Group();
      group.position.copy(here(hLift + 0.16));
      group.quaternion.setFromUnitVectors(Y, out);
      parent.add(group);
      mesh(
        group,
        new THREE.CylinderGeometry(radius * 0.96, radius, 0.23, 20),
        pal.button,
      );
      for (const x of [-1, 1]) {
        const hole = mesh(
          group,
          new THREE.CylinderGeometry(radius * 0.13, radius * 0.13, 0.02, 8),
          pal.darkMetal,
        );
        hole.position.set(x * radius * 0.31, 0.12, 0);
      }
      tube(
        group,
        [point(-0.3 * radius, 0.13, 0), point(0.3 * radius, 0.13, 0)],
        0.044,
        pal.thread,
        4,
      );
    }
  }
  if (zip && zipEnabled) {
    const start = zip.startDepth ?? origin(zip.position);
    const end = Math.min(d.length, zip.endDepth ?? start + cm(zip.length, 15));
    if (end <= start) return;
    const spot = (depth, offset, lift) =>
      surfaceSpot(fabric, d, zip.position, depth, offset, lift);
    const z = (offset, v, lift) => spot(lerp(start, end, v), offset, lift);
    if (zip.visible) {
      // One continuous row of staggered teeth on each tape keeps draw calls low.
      tube(
        parent,
        sample(30, (t) => z(0, t, 0.11)),
        0.33,
        pal.darkMetal,
        32,
        6,
      );
      const teeth = clamp(Math.round((end - start) / 0.33), 6, 260);
      for (const side of [-1, 1]) {
        tube(
          parent,
          sample(2 * teeth, (t) =>
            z(side * (0.14 + 0.08 * Math.cos(t * teeth * TAU)), t, 0.36),
          ),
          0.074,
          pal.brass,
          teeth * 2,
          4,
        );
        tube(
          parent,
          sample(26, (t) => z(side * 0.43, t, 0.09)),
          0.062,
          pal.thread,
          27,
        );
      }
    } else {
      tube(
        parent,
        sample(26, (t) => z(0, t, 0.074)),
        0.078,
        pal.seam,
        28,
      );
    }
    const size = zip.visible ? 1 : 0.62;
    const pull = zip.visible ? pal.brass : pal.darkMetal;
    const startLift = zip.visible ? 0.42 : 0.15;
    const path = [
      [0, 0.15],
      [0.28, 0.4],
      [0.23, 1.12],
      [0, 1.22],
      [-0.18, 1.09],
      [-0.14, 0.35],
      [0, 0.15],
    ];
    tube(
      parent,
      path.map(([x, y]) =>
        spot(start + y * size, x * size, startLift + 0.13 * size),
      ),
      0.085 * size,
      pull,
      16,
      5,
    );
  }
}
