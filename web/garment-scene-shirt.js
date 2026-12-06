import { MathUtils, SphereGeometry } from "three";
import { shirtCollar } from "./garment-scene-collar.js";
import { armLandmarks } from "./mannequin-pose.js";
import { bindPaper, paperSheet } from "./pattern-surface.js";
import {
  tailoredCut,
  finishTailoring,
  jacketSleeve,
} from "./garment-scene-tailoring.js";
import {
  TAU,
  bodiceHeights,
  clamp,
  cm,
  ellipse,
  mesh,
  piecePalette,
  point,
  sample,
  smooth,
  splitAlongSeam,
  surfaceMesh,
  tube,
} from "./garment-scene-geometry.js";

const { lerp } = MathUtils;
const halfPi = Math.PI / 2;
const fromSpan = (a, b, x) => smooth((x - a) / Math.max(0.001, b - a));

function ring(parent, surface, material, radius = 0.065) {
  tube(
    parent,
    sample(68, (u) => surface(u * TAU)),
    radius,
    material,
    70,
  );
}

// The upper body ends at an actual armhole. Its front and back borders form
// the very same ring that starts the sleeve cap.
export function shirtSurface(parent, d, pal, draft) {
  const s = d.s,
    length = d.length;
  const overshirt = d.patternId === "overshirt";
  const blouse = d.patternId === "band-blouse";
  const styled = overshirt || blouse;
  const tailored = d.garment === "waistcoat" || d.garment === "jacket";
  const style = draft?.style ?? {};
  const chest =
    draft?.finishedChest ??
    d.chest + cm(s.ease, overshirt ? 24 : blouse ? 16 : 12);
  const hip = draft?.finishedHip ?? d.hip + cm(s.hipEase, 6);
  const waist =
    draft?.finishedWaist ?? Math.max(d.waist + cm(s.ease, 12), chest * 0.92);
  const [cx, cz] = ellipse(chest, 1.48),
    [wx, wz] = ellipse(waist, 1.42);
  const [hx, hz] = ellipse(hip, 1.46),
    [ex, ez] = ellipse(draft?.hemCircumference ?? hip + cm(s.flare, 0), 1.45);
  const [nx, nz] = ellipse(style.neckCircumference ?? d.neck + 1.5, 1.12);
  const shoulder =
    (style.shoulderWidth ?? d.shoulder) *
      (d.garment === "waistcoat" ? 0.465 : 0.5) +
    (style.shoulderExtension ?? (overshirt ? 3.5 : 0));
  const drop =
    style.shoulderDrop ??
    Math.max(2.3, d.shoulder * 0.079) + (overshirt ? 1.3 : 0);
  const armhole =
    draft?.armholeDepth ??
    Math.min(
      length * 0.45,
      d.chest * 0.12 + d.height * 0.057 + (overshirt ? 2.5 : 0),
    );
  const waistY =
    draft?.waistY ??
    Math.min(length - 5, Math.max(armhole + 4, d.height * 0.25));
  const hipY = draft?.hipY ?? Math.min(length, waistY + d.hipDepth);
  const frontNeck = tailored
    ? d.neck * 0.19
    : (style.frontNeckDepth ??
      draft?.panels?.find((p) => p.id === "front")?.seam?.[0]?.[1] ??
      (d.neck + 1.5) * 0.18);
  const backNeck =
    (tailored ? d.neck * 0.056 : style.backNeckDepth) ??
    draft?.panels?.find((p) => p.id === "back")?.seam?.[0]?.[1] ??
    frontNeck * 0.31;
  const standHeight = style.standHeight ?? clamp(d.neck * 0.07, 2, 3.2);
  const yoke = style.yokeDepth ?? (styled ? armhole * 0.55 : 0);
  const pleat = style.backPleatIntake ?? (styled ? 4 : 0);
  const tail = style.backHemDrop ?? (overshirt ? 3.5 : 0);
  const sideLift = style.sideHemLift ?? (overshirt ? 3.8 : blouse ? 2 : 0);
  const {yAtDepth, depthAtY} = bodiceHeights(d, waistY);
  const neckDepth = (a) =>
    0.18 +
    (Math.cos(a) >= 0 ? frontNeck - 0.18 : backNeck - 0.18) *
      Math.abs(Math.cos(a)) ** 1.45;
  const cut = tailored ? tailoredCut(d, draft, nx, armhole, waistY) : null;
  const hemDepth = cut
    ? cut.hem
    : (a) =>
        length +
        tail * Math.max(0, -Math.cos(a)) ** 1.8 -
        sideLift * Math.abs(Math.sin(a)) ** 2.3;
  const rowDepth = (a, t) =>
    length * t + (hemDepth(a) - length) * fromSpan(0.68, 1, t);

  function atDepth(a, depth, lift = 0) {
    const y = clamp(depth, neckDepth(a), hemDepth(a));
    const sx = Math.sin(a),
      z = Math.cos(a),
      front = Math.max(0, z);
    const neck = neckDepth(a);
    // A tailored shoulder has a ridge toward the acromion and slopes toward
    // both chest and shoulder blade. A single elliptical tube misses this plane.
    const upperWidth = lerp(shoulder, cx * 0.94, 1 - sx * sx);
    let x, r;
    if (y < armhole) {
      // Blend the sloping shoulder into the chest without a horizontal ridge.
      const crossShoulder =
        1 - (1 - fromSpan(neck, neck + 1.45 * drop, y)) ** 2;
      const overShoulder = 1 - (1 - fromSpan(neck, neck + 2 * drop, y)) ** 2;
      const chestBlend = fromSpan(neck + 0.2 * drop, armhole, y);
      x = lerp(lerp(nx, upperWidth, crossShoulder), cx, chestBlend);
      r = lerp(lerp(nz, cz * 0.78, overShoulder), cz, chestBlend);
    } else if (y < waistY) {
      const f = fromSpan(armhole, waistY, y);
      x = lerp(cx, wx, f);
      r = lerp(cz, wz, f);
    } else if (hipY < length - 0.5 && y < hipY) {
      const f = fromSpan(waistY, hipY, y);
      x = lerp(wx, hx, f);
      r = lerp(wz, hz, f);
    } else {
      const hipFits = hipY < length - 0.5;
      const f = fromSpan(hipFits ? hipY : waistY, hemDepth(a), y);
      x = lerp(hipFits ? hx : wx, ex, f);
      r = lerp(hipFits ? hz : wz, ez, f);
    }
    const t = y / length;
    const sideFold =
      Math.abs(sx) ** 0.8 * Math.sin(9 * a + 0.55 * Math.sin(t * 4));
    let drape =
      (0.7 * sideFold + 0.53 * Math.sin(6 * a - t * 2.4)) *
      fromSpan(0.26, 0.87, t);
    // Shoulder-to-hem flutes grow as the fabric falls away from the form.
    const frontArc = Math.atan2(Math.sin(a), Math.cos(a));
    const excess = Math.min(1.35, Math.max(0.22, (chest - d.chest) / 20));
    const fall =
      Math.abs(frontArc) - (0.57 + 0.12 * t + 0.05 * Math.sin(t * TAU));
    drape +=
      excess *
      (Math.exp(-((fall / 0.11) ** 2)) -
        0.7 * Math.exp(-(((fall - 0.15) / 0.13) ** 2))) *
      fromSpan(0.11, 0.36, t) *
      (0.8 + 0.2 * Math.sin(t * 4));
    if (pleat && z < 0 && y > yoke) {
      const across = Math.abs(Math.sin(a)) * x,
        half = style.backPleatOffset ?? pleat * 0.33;
      const ridge =
        Math.exp(-((across - half) ** 2) / 1.25) -
        0.65 * Math.exp(-((across - half - 0.95) ** 2) / 0.6);
      drape +=
        ridge *
        Math.min(1.35, pleat * 0.25) *
        fromSpan(yoke, yoke + 2.2, y) *
        (1 - 0.4 * t);
    }
    if (cut) drape *= cut.vest ? 0.13 : 0.24;
    const shaping =
      d.profile === "femme"
        ? Math.exp(-(((y - armhole) / Math.max(4, armhole * 0.43)) ** 2)) *
          Math.exp(-(((Math.abs(sx) - 0.44) / 0.31) ** 2)) *
          front *
          Math.min(1.35, 14 / Math.max(6, chest - d.chest))
        : 0;
    // The flat front-neck drop includes distance over the clavicle. Only
    // its vertical projection lowers the collar when the shirt is worn.
    const neckLift = cut ? 0 : .59 * (neck - .18) * (1 - fromSpan(neck, armhole, y));
    return point(
      (x + drape + lift) * sx,
      yAtDepth(y - neckLift),
      (r + drape + lift) * z - 0.35 + shaping,
    );
  }
  const at = (a, t, lift = 0) => atDepth(a, rowDepth(a, clamp(t, 0, 1)), lift);
  const rootAngle = (depth) => {
    const q = clamp((depth - drop) / (armhole - drop), 0, 1);
    // The forward and rearward portions leave room for the arm rather than
    // burying a separate cylindrical sleeve inside the sides of the bodice.
    return halfPi - (cut?.vest ? 0.86 : overshirt ? .47 : 0.68) * Math.sin(Math.PI * q) ** 0.81;
  };
  const angleOnPanel = (quadrant, u, depth) => {
    const trimmed = halfPi - rootAngle(depth);
    const onArc = (f) => f * halfPi - trimmed * f * f;
    if (cut && (quadrant === 0 || quadrant === 3)) {
      const end = halfPi - trimmed;
      const start = cut.frontLimit(depth, end, atDepth);
      const f = quadrant === 0 ? u : 1 - u;
      const a = lerp(start, end, onArc(f) / end);
      return quadrant === 0 ? a : TAU - a;
    }
    return [
      onArc(u),
      Math.PI - onArc(1 - u),
      Math.PI + onArc(u),
      TAU - onArc(1 - u),
    ][quadrant];
  };
  const panels = [];
  const layer = pal.liningView && tailored ? "lining" : "fabric";
  const sheets = new Map();
  function bind(mesh, id, mapping) {
    if (!sheets.has(id)) sheets.set(id, paperSheet(draft, id));
    return bindPaper(mesh, id, sheets.get(id), mapping);
  }
  function bodyPiece(geometry, id, material, detail = "fabric") {
    const cloth = piecePalette(pal, id, d.garment === "shirt" ? (id === "front" ? "front" : "back") : undefined, material);
    const panel = mesh(parent, geometry, material === "lining" ? cloth.lining : cloth[detail]);
    const body = geometry.getAttribute("bodyCoordinates");
    bind(panel, id, (u, v, paper, i) => {
      let across = body.getX(i);
      const depth = body.getY(i);
      if (cut && !cut.vest && (id === "side" || id === "back")) {
        const seam = clamp(cut.sideSeam(depth) / rootAngle(depth), .01, .999);
        across = id === "back" ? across / seam : (across - seam) / (1 - seam);
      } else if (id === "frontFacing" || id === "frontLining") {
        const seam = cut.facingFraction(depth);
        across = id === "frontFacing" ? across / seam : (across - seam) / (1 - seam);
      }
      const reversed = id === "frontLining" && cut?.vest;
      return paper.row(reversed ? 1 - across : across, reversed || id === "side" ? -depth : depth);
    });
    geometry.deleteAttribute("bodyCoordinates");
    panel.userData.patternMaterial = material;
    panels.push(panel);
  }
  const sections = [];
  for (let quad = 0; quad < 4; quad++) {
    if (cut?.ventCenters.length === 2 && (quad === 1 || quad === 2))
      sections.push([quad, 0, 0.5], [quad, 0.5, 1]);
    else sections.push([quad, 0, 1]);
  }
  for (const [quad, from, to] of sections) {
    const rear = quad === 1 || quad === 2;
    const seams = [
      0,
      drop,
      ...(rear && yoke > drop && yoke < armhole ? [yoke] : []),
      armhole,
      ...(rear && yoke > armhole && yoke < length ? [yoke] : []),
      length,
    ];
    // Duplicate border vertices across separate sewn pieces, like the cloth.
    for (let i = 0; i < seams.length - 1; i++) {
      const a = seams[i],
        b = seams[i + 1];
      if (b - a < 0.01) continue;
      const sewnYoke = rear && yoke > 0 && b <= yoke;
      const sideBody = cut && !cut.vest && rear;
      const frontFacing = cut && !rear && pal.liningView;
      const columns = 38,
        rows = Math.max(3, Math.ceil((b - a) / (a < drop ? .2 : a < armhole ? .65 : 1.18)));
      const vertex = (u, v) => {
        const depth = lerp(b, a, v);
        let angle = angleOnPanel(quad, lerp(from, to, u), depth);
        if (cut && rear)
          angle = cut.openVent(angle, depth, (quad + (from + to) / 2) * halfPi);
        // Start each column at its own neckline. Clamping rectangular rows
        // above that edge piles multiple faces onto the same line at the nape.
        const firstJoin = rear && yoke > drop ? Math.min(armhole, yoke) : armhole;
        let sewnDepth = depth;
        if ((!cut || rear) && depth < firstJoin) {
          const across = Math.abs(Math.sin(angle)) / Math.sin(rootAngle(depth));
          const toArmhole = Math.min(1, depth / drop) * Math.min(1, across) ** 4;
          sewnDepth += neckDepth(angle) * (1 - depth / firstJoin) * (1 - toArmhole);
        }
        return [angle, rowDepth(angle, sewnDepth / length)];
      };
      const g = surfaceMesh((u, v) => atDepth(...vertex(u, v)), columns, rows);
      // The armhole redirects the UV grid. Use the cloth's own tangents so
      // unequally spaced samples do not create a false horizontal crease.
      const normals = g.getAttribute("normal");
      const physical = g.getAttribute("uv").clone();
      const bodyCoordinates = physical.clone();
      const positions = g.getAttribute("position");
      const seamDistance = sideBody || frontFacing ? new Float32Array(positions.count) : null;
      for (let row = 0; row <= rows; row++)
        for (let col = 0; col <= columns; col++) {
          const [angle, y] = vertex(col / columns, row / rows);
          const index = row * (columns + 1) + col;
          const angularWidth = rootAngle(lerp(b, a, row / rows));
          const acrossAngle = rear ? Math.abs(angle - Math.PI) : Math.min(angle, TAU - angle);
          const startAngle = cut && !rear ? cut.frontLimit(y, angularWidth, atDepth) : 0;
          bodyCoordinates.setXY(index, (acrossAngle - startAngle) / Math.max(.001, angularWidth - startAngle),
            Math.max(y, neckDepth(angle)));
          if (sideBody) seamDistance[index] = acrossAngle - cut.sideSeam(y);
          if (frontFacing) seamDistance[index] = acrossAngle - lerp(startAngle, angularWidth, cut.facingFraction(y));
          // Anchor the print at the common centre front/back. Both halves have
          // the same grain despite their opposite armhole parametrisations.
          const delta = Math.atan2(Math.sin(angle - (rear ? Math.PI : 0)),
                                   Math.cos(angle - (rear ? Math.PI : 0)));
          const sine = Math.sin(delta);
          const arc = Math.abs(sine) < 1e-6 ? 1 : (delta / sine) * (1 - .1 * sine * sine);
          physical.setXY(index, positions.getX(index) * arc * (rear ? -1 : 1), -y);
          const tangent = atDepth(angle + 0.004, y).sub(
            atDepth(angle - 0.004, y),
          );
          const up = atDepth(angle, y - 0.1).sub(atDepth(angle, y + 0.1));
          const normal = tangent.cross(up);
          if (normal.lengthSq() > 0.0000001) {
            normal.normalize();
            normals.setXYZ(
              row * (columns + 1) + col,
              normal.x,
              normal.y,
              normal.z,
            );
          }
        }
      g.setAttribute("uv1", physical);
      g.setAttribute("bodyCoordinates", bodyCoordinates);
      if (seamDistance) {
        const ids = sideBody ? ["back", "side"] : ["frontFacing", "frontLining"];
        const materials = sideBody ? [layer, layer] : ["fabric", "lining"];
        const halves = splitAlongSeam(g, index => seamDistance[index], true);
        g.dispose();
        halves.forEach((part, i) => {
          if (part.index.count) bodyPiece(part, ids[i], materials[i]);
          else part.dispose();
        });
      } else {
        bodyPiece(g, sewnYoke ? "back-yoke" : rear ? "back" : "front", layer, sewnYoke ? "belt" : "fabric");
      }
    }
  }
  for (const h of cut ? [0.08] : [0.08, cm(s.hem, styled ? 1.3 : 2)]) {
    if (cut?.ventCenters?.length) {
      const boundaries = [0, ...cut.ventCenters, TAU];
      for (let i = 1; i < boundaries.length; i++) {
        const start = boundaries[i - 1],
          end = boundaries[i];
        tube(
          parent,
          sample(48, (u) => {
            const a = cut.openVent(
              lerp(start, end, u),
              length,
              (start + end) / 2,
            );
            return atDepth(a, hemDepth(a) - h, 0.075);
          }),
          0.08,
          pal.seam,
          52,
        );
      }
      continue;
    }
    ring(
      parent,
      (a) => atDepth(a, hemDepth(a) - h, 0.055),
      h < 0.1 ? pal.seam : pal.thread,
    );
  }
  if (yoke > 0) {
    const lim = rootAngle(yoke);
    for (const offset of [0, 0.43]) {
      tube(
        parent,
        sample(66, (u) =>
          atDepth(lerp(Math.PI - lim, Math.PI + lim, u), yoke - offset, 0.08),
        ),
        offset ? 0.058 : 0.091,
        offset ? pal.thread : pal.seam,
        70,
      );
    }
  }
  const sleeve = draft?.pieces?.find((p) => p.id === "sleeve");
  const sleeveWidth =
    style.sleeveBicep ??
    (sleeve?.seam?.length
      ? Math.max(...sleeve.seam.map((p) => p[0])) -
        Math.min(...sleeve.seam.map((p) => p[0]))
      : chest * 0.347);
  const cuffHeight = clamp(
    style.cuffHeight ?? (overshirt ? 6 : blouse ? 2.5 : 0),
    0,
    d.armLength * 0.3,
  );
  const sleeveLength =
    style.sleeveLength ??
    d.armLength - (style.shoulderExtension ?? (overshirt ? 3.5 : 0));
  const wristOpen = style.wristOpening ?? 2 * Math.max(8.5, d.neck * 0.31);
  const cuffCirc =
    style.cuffCircumference ?? (styled ? d.neck * 0.5 + 2 : wristOpen);
  const gathers =
    style.cuffFinish === "gathers" || (style.cuffFinish == null && blouse);
  const joints = armLandmarks(d);
  const upperLength = joints.shoulder.distanceTo(joints.elbow);
  const upperAxis = joints.elbow.clone().sub(joints.shoulder).normalize();
  const lowerAxis = joints.wrist.clone().sub(joints.elbow).normalize();
  // The missing length of a dropped-shoulder sleeve is sewn into the shoulder.
  const sleeveStart = styled ? d.armLength - sleeveLength : 0;
  const frames = new Map();
  function armFrame(depth) {
    if (frames.has(depth)) return frames.get(depth);
    const distance = sleeveStart + depth;
    const centre = distance <= upperLength
      ? joints.shoulder.clone().addScaledVector(upperAxis, distance)
      : joints.elbow.clone().addScaledVector(lowerAxis, distance - upperLength);
    const blend = fromSpan(upperLength - d.armLength * .10, upperLength + d.armLength * .10, distance);
    const axis = upperAxis.clone().lerp(lowerAxis, blend).normalize();
    const across = point(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
    const frame = {centre, across, forward: axis.cross(across)};
    frames.set(depth, frame);
    return frame;
  }
  for (const side of [-1, 1]) {
    const sideA = side * halfPi;
    tube(
      parent,
      sample(38, (u) => at(sideA, lerp(armhole / length, 1, u), 0.067)),
      0.069,
      pal.seam,
    );
    const capRoot = (b) => {
      const y = lerp(drop, armhole, (1 - Math.sin(b)) * 0.5);
      const angle = rootAngle(y);
      return atDepth(side * (Math.cos(b) >= 0 ? angle : Math.PI - angle), y);
    };
    // The shoulder join stops at the common bodice and sleeve-cap boundary.
    tube(
      parent,
      sample(26, (u) => atDepth(sideA, lerp(neckDepth(sideA), drop, u), 0.065)),
      0.061,
      pal.seam,
    );
    if (cut?.vest) {
      ring(parent, capRoot, pal.seam, 0.102);
      continue;
    }
    const firstSleevePart = parent.children.length;
    const capRadius = sleeveWidth / TAU,
      hemRadius = cuffCirc / TAU;
    const bicepDepth = Math.min(armhole - drop + 4, sleeveLength * 0.85);
    const cuffStart = 1 - cuffHeight / sleeveLength;
    const forearm = (depth) =>
      fromSpan(bicepDepth, sleeveLength - cuffHeight, depth);
    const arm = (b, t, lift = 0) => {
      const depth = sleeveLength * t,
        along = forearm(depth);
      const blend = clamp(depth / Math.max(2, bicepDepth), 0, 1);
      const shaping = fromSpan(0.4, 0.85, t),
        tightening = fromSpan(cuffStart - 0.15, cuffStart, t);
      const raw = lerp(capRadius, wristOpen / TAU, along);
      const rad = cuffHeight ? lerp(raw, hemRadius, tightening) : raw;
      const loose = clamp((wristOpen - cuffCirc) / TAU, 0.15, 2.6);
      const folds =
        (0.17 * Math.sin(5 * b + 2 * t) + 0.1 * Math.cos(7 * b - t)) *
        Math.sin(Math.PI * t);
      const gather =
        (gathers
          ? Math.cos(9 * b + 0.6 * Math.sin(t * 6))
          : Math.cos(4 * b + 0.5)) *
        Math.min(1.25, loose) *
        (gathers ? 1 : 0.5) *
        shaping *
        Math.sin(Math.PI * clamp((t - 0.46) / (cuffStart - 0.46), 0, 1));
      const radius = rad + folds + gather + lift;
      const {centre, across, forward} = armFrame(depth);
      const end = centre.clone()
        .addScaledVector(across, Math.sin(b) * radius * .92)
        .addScaledVector(forward, Math.cos(b) * radius * 1.06);
      end.x *= side;
      if (blend >= 1) return end;
      // Move continuously from the armhole ring into a free circular section.
      // A soft interpolation around the shoulder leaves the axilla in place.
      const root = capRoot(b);
      const bicep = armFrame(bicepDepth);
      const next = bicep.centre.clone()
        .addScaledVector(bicep.across, Math.sin(b) * radius * .92)
        .addScaledVector(bicep.forward, Math.cos(b) * radius * 1.06);
      next.x *= side;
      const p = root.lerp(next, blend);
      // A set-in sleeve leaves the armhole outwards before it hangs down
      // along the upper arm. This tangent keeps the axillary fold open.
      const round = capRadius * .85 * blend * (1 - blend) ** 2;
      p.x += side * round;
      p.z += Math.cos(b) * round * 1.05;
      return p;
    };
    const sleevePal = piecePalette(pal, cut ? "topsleeve" : "sleeve", "sleeves", layer);
    const bodyEnd = cuffHeight ? cuffStart : 1;
    if (cut) {
      for (const id of ["topsleeve", "undersleeve"]) {
        const cloth = piecePalette(pal, id, "sleeves", layer);
        const g = surfaceMesh((u, v) => {
          const t = (1 - v) * bodyEnd;
          const backSeam = 2.28 + .21 * Math.sin(t * Math.PI);
          const across = side === 1 ? u : 1 - u;
          return arm(id === "topsleeve" ? lerp(-halfPi, backSeam, across) :
            lerp(backSeam, TAU - halfPi, across), t);
        }, id === "topsleeve" ? 32 : 22, 38);
        const sleeveMesh = mesh(parent, g, layer === "lining" ? cloth.lining : cloth.fabric);
        bind(sleeveMesh, id, (u, v, paper) => paper.column(side === 1 ? u : 1 - u, 1 - v));
        sleeveMesh.userData.patternMaterial = layer;
      }
    } else {
      // Start the grid on the underarm stitching line so opposite edges map
      // to the separate left and right edges of the sleeve on paper.
      const g = surfaceMesh((u, v) => arm(-halfPi + (side === 1 ? u : 1 - u) * TAU, (1 - v) * bodyEnd), 60, 54);
      bind(mesh(parent, g, sleevePal.fabric), "sleeve", (u, v, paper) => {
        const across = side === 1 ? u : 1 - u;
        const crown = paper.column(across, 0);
        const wristDepth = paper.bottom;
        const wrist = paper.row(across, wristDepth);
        return [lerp(crown[0], wrist[0], 1 - v), lerp(crown[1], wristDepth, 1 - v)];
      });
    }
    ring(parent, (b) => capRoot(b), sleevePal.seam, 0.083);
    const under = -halfPi;
    tube(
      parent,
      sample(32, (v) => arm(under, lerp(0.02, bodyEnd, v), 0.07)),
      0.066,
      sleevePal.seam,
    );
    if (cuffHeight) {
      const cuffPal = piecePalette(pal, "cuff", "sleeves");
      const vent = 2.58;
      bind(mesh(
        parent,
        surfaceMesh(
          (u, v) => arm(vent + side * u * TAU, lerp(1, cuffStart, v), 0.12),
          48,
          4,
        ),
        cuffPal.belt,
      ), "cuff", (u, v, paper) => paper.column(side === 1 ? u : 1 - u, (1 - v) / 2));
      for (const t of [cuffStart + 0.001, 1 - 0.001])
        ring(parent, (b) => arm(b, t, 0.16), cuffPal.seam, 0.067);
      for (const t of [
        cuffStart + 0.35 / sleeveLength,
        1 - 0.35 / sleeveLength,
      ])
        ring(parent, (b) => arm(b, t, 0.15), cuffPal.thread, 0.049);
      // The sleeve opening sits towards the back, at the wrist edge.
      const binding = piecePalette(pal, "cuff-binding", "sleeves");
      bind(mesh(parent, surfaceMesh((u, v) =>
        arm(vent + (u - .5) * .65 / hemRadius,
          cuffStart - v * Math.min(.17, 6.8 / sleeveLength), .14), 4, 12), binding.fabric),
        "cuff-binding", (u, v, paper) => paper.column(.25 + u / 4, v / 2));
      tube(
        parent,
        sample(20, (u) =>
          arm(
            vent,
            lerp(cuffStart - Math.min(0.17, 6.8 / sleeveLength), 1, u),
            0.13,
          ),
        ),
        0.078,
        sleevePal.seam,
      );
      const hardware = mesh(
        parent,
        new SphereGeometry(0.48, 12, 8),
        sleevePal.button,
      );
      hardware.position.copy(arm(vent - 0.19, (cuffStart + 1) * 0.5, 0.26));
    } else {
      ring(parent, (b) => arm(b, 0.997, 0.05), sleevePal.seam);
      ring(
        parent,
        (b) => arm(b, 1 - cm(s.hem, 2) / sleeveLength, 0.055),
        sleevePal.thread,
      );
    }
    if (cut && !pal.liningView) jacketSleeve(parent, sleevePal, arm, sleeveLength, style);
    for (const piece of parent.children.slice(firstSleevePart)) {
      piece.traverse(obj => { obj.userData.mannequinRegion = "arm"; });
    }
  }
  const fabric = {
    at,
    atDepth,
    panels,
    top: yAtDepth(0),
    depthAtY,
    frontNeck,
    backNeck,
    hemDepth,
    chestLevel: armhole / length,
    hipLevel: clamp(hipY / length, 0.5, 0.965),
  };
  if (cut) {
    const collarLayers = [];
    finishTailoring(parent, d, pal, cut, atDepth, neckDepth, armhole, waistY, draft?.patchPocket, bind, depthAtY, collarLayers);
    return { ...fabric, collarLayers, tailored: true };
  }
  shirtCollar(parent, pal, bind, draft, atDepth, neckDepth, standHeight,
    (style.collar ?? (blouse ? "band" : "point")) === "band", overshirt);
  return fabric;
}
