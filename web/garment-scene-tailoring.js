import { collarFall, fallDepth } from "./garment-scene-collar.js";
import { paperSheet } from "./pattern-surface.js";
import { sewnPatch } from "./garment-scene-pocket.js";
import { CylinderGeometry, Group, MathUtils } from "three";
import {
  clamp,
  formNeck,
  mesh,
  piecePalette,
  point,
  sample,
  smooth,
  surfaceMesh,
  tube,
} from "./garment-scene-geometry.js";

const { lerp } = MathUtils;
const halfPi = Math.PI / 2;

// Convert the width on a front elevation into a point on the bust. Rims,
// pocket flaps and lapels follow the cloth through every intermediate point.
function onBody(atDepth, x, depth, side, back = false, lift = 0) {
  const angle = (a) => side * (back ? Math.PI - a : a);
  let lo = 0,
    hi = halfPi;
  for (let i = 0; i < 13; i++) {
    const mid = (lo + hi) * 0.5;
    if (Math.abs(atDepth(angle(mid), depth).x) < Math.abs(x)) lo = mid;
    else hi = mid;
  }
  return atDepth(angle((lo + hi) / 2), depth, lift);
}

// Pattern measurements are taken on the flat front. Walk that distance on
// the sewn torso so an opening which reaches the side also does so in 3D.
function frontAngle(atDepth, width, depth, side) {
  let previous = atDepth(0, depth),
    distance = Math.abs(width);
  const delta = Math.PI / 60;
  for (let i = 1; i <= 38; i++) {
    const next = atDepth(side * i * delta, depth);
    const segment = next.distanceTo(previous);
    if (distance <= segment && segment > 0)
      return side * (i - 1 + distance / segment) * delta;
    distance -= segment;
    previous = next;
  }
  return side * 38 * delta;
}

function frontArc(atDepth, width, depth, side, lift) {
  return atDepth(frontAngle(atDepth, width, depth, side), depth, lift);
}

function stitched(parent, fn, material, radius = 0.075, count = 32) {
  return tube(parent, sample(count, fn), radius, material, count + 2);
}

export function tailoredCut(d, draft, neckWidth, armhole, waistY) {
  const style = draft?.style || {};
  const vest = d.garment === "waistcoat";
  const length = d.length;
  const first = clamp(
    style.buttonDepths?.[0] ?? waistY * (vest ? 0.63 : 0.96),
    armhole * 0.72,
    length - 2,
  );
  const opening = clamp(
    style.lapelBreakDepth ?? style.frontNeckDepth ?? first - (vest ? 3 : 0.6),
    7,
    length - 3,
  );
  const frontDrop =
    style.frontTipDrop ?? (vest ? Math.min(length * 0.11, 6.6) : 0);
  const vent = style.ventLength ?? (vest ? 0 : length * 0.25);
  const ventCenters =
    vent <= 0 || vest
      ? []
      : (style.backVents ?? 1) === 2
        ? [Math.PI * 0.75, Math.PI * 1.25]
        : (style.backVents ?? 1) === 1
          ? [Math.PI]
          : [];
  function openVent(a, depth, panelMiddle) {
    const spread =
      Math.max(0, (depth - length + vent) / Math.max(vent, 1)) ** 1.25;
    for (const center of ventCenters) {
      const delta = a - center;
      if (Math.abs(delta) > 0.36) continue;
      const sign =
        Math.abs(delta) < 0.00001
          ? Math.sign(panelMiddle - center)
          : Math.sign(delta);
      return a + sign * spread * 0.077 * (1 - smooth(Math.abs(delta) / 0.36));
    }
    return a;
  }
  const lapel = clamp(style.lapelWidth ?? d.chest * 0.083, 3, 15);
  const neckX = neckWidth * 1.02;
  const edgeX = (depth) => neckX * Math.max(0, 1 - depth / opening);
  function hem(a) {
    const angle = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    const sideLength = style.sideLength ?? length - frontDrop;
    const backLength = style.backLength ?? sideLength;
    if (angle >= halfPi)
      return lerp(sideLength, backLength, smooth((angle - halfPi) / halfPi));
    if (!vest)
      return (
        lerp(length, sideLength, smooth(angle / halfPi)) -
        Math.min(4, length * 0.055) * Math.exp(-((angle / 0.21) ** 2))
      );
    const tipAngle =
      ((style.hemTipWidth ?? d.waist * 0.072) * (2 * Math.PI)) /
      (draft?.finishedHip ?? d.hip);
    if (angle < tipAngle) return length - frontDrop * (1 - angle / tipAngle);
    return lerp(
      length,
      sideLength,
      smooth((angle - tipAngle) / (halfPi - tipAngle)),
    );
  }
  function frontLimit(depth, limit, atDepth) {
    if (depth >= opening) return 0;
    let lo = 0,
      hi = limit;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      if (atDepth(mid, depth).x < edgeX(depth)) lo = mid;
      else hi = mid;
    }
    return (lo + hi) * 0.5;
  }
  // The facing and the front share the same upstream drafting coordinates.
  // Their widths locate the facing/lining join at each level of the chest.
  const outline = id => {
    const piece = draft?.pieces?.find(part => part.id === id);
    return piece?.editSeam ?? piece?.seam ?? [];
  };
  const face = outline("frontFacing"), full = outline("front");
  const ratios = new Map();
  function outerX(points, y) {
    let right = 0;
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length];
      if (y1 !== y2 && (y1 <= y) !== (y2 <= y))
        right = Math.max(right, lerp(x1, x2, (y - y1) / (y2 - y1)));
    }
    return right;
  }
  function facingFraction(depth) {
    if (!ratios.has(depth)) {
      const width = outerX(full, depth), facing = outerX(face, depth);
      ratios.set(depth, width && facing ? clamp(facing / width, .05, .97) : .38);
    }
    return ratios.get(depth);
  }
  const sideOffset = ventCenters.length === 2 ? Math.PI / 4 : .95;
  const seamEnd = ventCenters.length === 2 ? length - vent : hem(Math.PI + sideOffset);
  const sideSeam = depth => lerp(1.27, sideOffset,
    smooth((depth - armhole * .85) / Math.max(1, (seamEnd - armhole * .85) * .55)));
  const collar = paperSheet(draft, "collar"), stand = paperSheet(draft, "collarStand");
  const centreHeight = (paper, fallback) => paper
    ? paper.column(.5, 1)[1] - paper.column(.5, 0)[1] : fallback;
  return {
    collarFall: centreHeight(collar, style.collarHeight ?? 4.6),
    collarStand: centreHeight(stand, 2),
    facingFraction,
    sideSeam,
    vest,
    style,
    first,
    opening,
    lapel,
    vent,
    neckX,
    edgeX,
    frontLimit,
    hem,
    ventCenters,
    openVent,
  };
}

function button(parent, pal, center, radius, normal) {
  const group = new Group();
  parent.add(group);
  group.position.copy(center);
  group.quaternion.setFromUnitVectors(point(0, 1, 0), normal);
  mesh(
    group,
    new CylinderGeometry(radius * 0.95, radius, 0.24, 20),
    pal.button,
  );
  for (const sign of [-1, 1]) {
    const hole = mesh(
      group,
      new CylinderGeometry(0.14 * radius, 0.14 * radius, 0.03, 8),
      pal.darkMetal,
    );
    hole.position.set(sign * 0.31 * radius, 0.126, 0);
  }
  tube(
    group,
    [point(-0.31 * radius, 0.14, 0), point(0.31 * radius, 0.14, 0)],
    0.04,
    pal.thread,
    4,
  );
}

export function jacketSleeve(parent, pal, arm, sleeveLength, style) {
  const vent = Math.min(
    style.sleeveVentLength ?? sleeveLength * 0.15,
    sleeveLength * 0.25,
  );
  const angle = 2.6;
  stitched(
    parent,
    (v) => arm(angle, 1 - (vent * (1 - v)) / sleeveLength, 0.16),
    pal.seam,
    0.095,
  );
  // The two-piece tailor's sleeve curves towards the elbow.
  stitched(
    parent,
    (v) => arm(2.28 + 0.21 * Math.sin(v * Math.PI), 0.03 + 0.96 * v, 0.08),
    pal.seam,
    0.074,
  );
  // Jaeger's instructions call for four sleeve buttons. The lower sleeve
  // carries a vent mark; space the finishing buttons along that actual vent.
  const count = style.sleeveButtons ?? 4;
  const run = Math.min(vent * 0.74, 1.45 * count);
  for (let i = 0; i < count; i++) {
    const t =
      1 - (Math.min(1.9, vent * 0.18) + (run * i) / count) / sleeveLength;
    const center = arm(angle - 0.16, t, 0.26);
    const normal = arm(angle - 0.16, t, 1.26)
      .sub(center)
      .normalize();
    button(parent, pal, center, 0.6, normal);
  }
}

export function finishTailoring(
  parent,
  d,
  pal,
  cut,
  atDepth,
  neckDepth,
  armhole,
  waistY,
  patchPocket,
  bind,
) {
  const { vest, style, first, opening, lapel, neckX, edgeX, vent, hem } = cut;
  const length = d.length;
  const front = (x, y, side, lift = 0) =>
    onBody(atDepth, x, y, side, false, lift);
  const back = (x, y, side, lift = 0) =>
    onBody(atDepth, x, y, side, true, lift);
  // A canvas bust inside the cut V and the open armholes stays below the
  // surface of the tailored pieces. The stand and finial are the shared form.
  const inset = clamp((d.s.ease ?? 8) / (2 * Math.PI), 0.8, 2.2);
  const top = d.top * 0.9;
  const neckJoin = top - d.top * 0.98;
  function linen(a, depth, lift = 0) {
    const transition = neckDepth(a);
    if (depth >= transition) {
      const pad = vest
        ? 1.36 *
          Math.abs(Math.sin(a)) ** 8 *
          Math.exp(-(((depth - armhole * 0.32) / (armhole * 0.26)) ** 2))
        : 0;
      return atDepth(a, depth, -inset + lift + pad);
    }
    const base = atDepth(a, transition, -inset + lift);
    const neck = formNeck(d, a, top - depth, lift);
    return neck
      .lerp(base, smooth((depth - neckJoin) / (transition - neckJoin)))
      .setY(top - depth);
  }
  const bottom = Math.min(length - 2, Math.max(opening, armhole) + 4);
  mesh(
    parent,
    surfaceMesh(
      (u, v) => linen(u * Math.PI * 2, lerp(bottom, neckJoin, v)),
      72,
      50,
    ),
    pal.body,
  );
  stitched(
    parent,
    (v) => linen(0, lerp(neckJoin, opening, v), 0.05),
    pal.linenSeam,
    0.06,
  );
  for (const side of [-1, 1]) {
    if (pal.liningView) {
      // Only the welt is visible on the inner face; the bag is between layers.
      const marks = cut.style.innerPocketOpening;
      if (side === 1 && marks?.length === 2) {
        const [[x1, y1], [x2, y2]] = marks;
        const welt = piecePalette(pal, "innerPocketWelt", "pockets");
        bind(mesh(parent, surfaceMesh((u, v) =>
          frontArc(atDepth, lerp(x1, x2, u), lerp(y1, y2, u) + (v - .5) * style.innerPocketHeight, side, .19),
          16, 3), welt.pocket), "innerPocketWelt", (u, v, paper) => paper.column(u, v));
      }
      continue;
    }
    if (vest) {
      // The inside of a front point is shaded by the back. The outside
      // back hem remains the separate, higher hem of the actual back piece.
      bind(mesh(
        parent,
        surfaceMesh(
          (u, v) => {
            const a = side * u * halfPi;
            return atDepth(a, hem(a) - 4 * v, -0.16);
          },
          40,
          5,
        ),
        piecePalette(pal, "frontLining", undefined, "lining").lining,
      ), "frontLining", (u, v, paper) => paper.row(1 - u, -(hem(side * u * halfPi) - 4 * v)));
      stitched(
        parent,
        (u) => {
          const a = side * lerp(halfPi, Math.PI, u);
          return atDepth(a, hem(a) - 0.18, 0.13);
        },
        pal.seam,
        0.11,
      );
    }
    stitched(
      parent,
      (u) => front(edgeX(opening * u), opening * u, side, 0.13),
      vest ? pal.thread : pal.seam,
    );
    const pocketPal = piecePalette(pal, vest ? "pocketWelt" : "pocket", "pockets");
    const [inner, outer] = style.waistPocket ?? [
      [d.chest * 0.062, waistY + (vest ? 0.2 : 3.7)],
      [d.chest * 0.2, waistY + (vest ? -1.5 : 3.2)],
    ];
    const pocketY = inner[1];
    const pocketHeight =
      style.waistPocketDepth ?? (vest ? 1 : Math.min(16, length - pocketY - 2));
    const pocket = (u, v, extra = 0) => {
      const corner = Math.max(0, (v - 0.76) / 0.24);
      const taper = vest ? 0 : 0.105 * (1 - Math.sqrt(1 - corner * corner));
      const x = lerp(inner[0], outer[0], lerp(taper, 1 - taper, u));
      const y = lerp(inner[1], outer[1], u) + v * pocketHeight;
      return frontArc(
        atDepth,
        x,
        y,
        side,
        0.18 + Math.sin(v * Math.PI) * (vest ? 0.22 : 0.35) + extra,
      );
    };
    if (patchPocket?.outline?.length) {
      sewnPatch(parent, patchPocket.outline, (x, y, lift) => frontArc(atDepth, x, y, side, lift), pocketPal);
    } else if (style.waistPocket || d.s.pocket !== false) {
      bind(mesh(
        parent,
        surfaceMesh((u, v) => pocket(u, v), 18, 8),
        pocketPal.pocket,
      ), vest ? "pocketWelt" : "pocket", (u, v, paper) => vest
        ? paper.column(1 - u, 1 - v) : paper.row(u, v * paper.bottom));
      stitched(parent, (u) => pocket(u, 0, 0.12), pocketPal.seam, 0.11);
      stitched(parent, (u) => pocket(u, 1, 0.09), pocketPal.seam, 0.075);
      for (const u of [0, 1])
        stitched(parent, (v) => pocket(u, v, 0.09), pocketPal.seam, 0.066, 7);
    }
    const dartX = d.chest * (vest ? 0.077 : 0.068);
    stitched(
      parent,
      (v) => {
        const y = lerp(armhole * 0.86, vest ? hem(0.4) - 1 : pocketY - 0.15, v);
        return front(dartX + Math.sin(v * Math.PI) * 0.65, y, side, 0.08);
      },
      pal.seam,
      0.07,
    );
    if (vest) {
      stitched(
        parent,
        (v) =>
          back(
            d.chest * 0.079,
            lerp(armhole + 1, length * 0.85, v),
            side,
            0.08,
          ),
        pal.seam,
        0.07,
      );
    } else {
      const sideOffset = cut.ventCenters.length === 2 ? Math.PI / 4 : 0.95;
      const seamAngle = Math.PI + side * sideOffset;
      // The narrow side body joins the back at a curved seam that starts
      // just behind the armhole, shapes the waist, then falls to the hem.
      const seamEnd =
        cut.ventCenters.length === 2 ? length - vent : hem(seamAngle);
      stitched(
        parent,
        (v) => {
          const depth = lerp(armhole * 0.85, seamEnd, v);
          return atDepth(Math.PI + side * cut.sideSeam(depth), depth, 0.105);
        },
        pal.seam,
        0.095,
        45,
      );
      // FreeSewing draws the front lying flat. Reflect the notch and tip
      // across the break line to reconstruct the lapel after folding.
      const gorgeY = clamp(style.notchDepth ?? armhole * 0.43, 4, opening - 4);
      const roll = style.shoulderRoll ?? [edgeX(gorgeY), gorgeY];
      const breakpoint = style.lapelBreakPoint ?? [0, opening];
      const dx = breakpoint[0] - roll[0],
        dy = breakpoint[1] - roll[1];
      function fold([x, y]) {
        const t =
          ((x - roll[0]) * dx + (y - roll[1]) * dy) / (dx * dx + dy * dy || 1);
        return [2 * (roll[0] + dx * t) - x, 2 * (roll[1] + dy * t) - y];
      }
      const gorge = style.gorgeNotch
        ? fold(style.gorgeNotch)
        : [neckX + lapel * 0.31, gorgeY + lapel * 0.2];
      const collarEnd = style.collarTip
        ? fold(style.collarTip)
        : [gorge[0] + lapel * 0.23, gorge[1] - lapel * 0.2];
      const topEdge = [
        roll,
        gorge,
        style.lapelTip
          ? fold(style.lapelTip)
          : [neckX + lapel * 0.76, gorgeY + lapel * 0.44],
      ];
      function lapelPoint(u, v) {
        const seg = u < 0.5 ? 0 : 1,
          ratio = u * 2 - seg;
        const x0 = lerp(topEdge[seg][0], topEdge[seg + 1][0], ratio);
        const y0 = lerp(topEdge[seg][1], topEdge[seg + 1][1], ratio);
        const y = lerp(y0, opening - 0.1, v);
        const x = lerp(x0, edgeX(opening) + 0.24, v);
        return [x, y];
      }
      const lapelLift = (across, down) => .15 + (1 - down) ** .75 *
        (.17 + .68 * Math.exp(-(((across - .16) / .24) ** 2)) + .17 * Math.sin(Math.PI * across));
      function lapelAt(u, v) {
        const [x, y] = lapelPoint(u, v);
        return frontArc(atDepth, x, y, side, lapelLift(u, v));
      }
      bind(mesh(parent, surfaceMesh(lapelAt, 24, 32), piecePalette(pal, "frontFacing").lapel),
        "frontFacing", (u, v, paper) => paper.onRow(...fold(lapelPoint(u, v))));
      stitched(parent, u => lapelAt(u, 0), pal.seam, .052, 40);
      stitched(parent, v => lapelAt(.993, v), pal.thread, .041, 38);

      const collarPal = piecePalette(pal, "collar", "collar");
      const standPal = piecePalette(pal, "collarStand", "collar");
      const under = piecePalette(pal, "underCollar", undefined, "specialty");
      const collarColumn = (along, v, paper) => paper.column(.5 + side * .5 * along, v);
      const sections = new Map();
      function crossSection(u) {
        if (sections.has(u)) return sections.get(u);
        const a = side * lerp(halfPi, Math.PI, u);
        const depth = neckDepth(a);
        const bend = atDepth(a, depth, .17);
        bend.y += cut.collarStand * lerp(.85, 1, smooth(u));
        const edge = fallDepth(atDepth, a, depth, bend, cut.collarFall);
        const section = {a, depth, bend, edge};
        sections.set(u,section);
        return section;
      }
      const collar = (u, v) => {
        const {a, bend, edge} = crossSection(u);
        return collarFall(atDepth, neckDepth, a, a, edge, bend, v, .42);
      };
      bind(mesh(parent, surfaceMesh((u, v) => {
        const {a, depth, bend} = crossSection(u);
        return atDepth(a, depth, .05).lerp(bend, v);
      }, 32, 5), standPal.belt), "collarStand", (u, v, paper) => collarColumn(1 - u, v, paper));
      bind(mesh(parent, surfaceMesh((u, v) => {
        const {a} = crossSection(u);
        return collar(u, v).add(point(-.055 * Math.sin(a), -.09, -.055 * Math.cos(a)));
      }, 32, 10), under.fabric), "underCollar", (u, v, paper) => collarColumn(.58 * (1 - u), v, paper));
      bind(mesh(parent, surfaceMesh(collar, 32, 10), collarPal.lapel), "collar",
        (u, v, paper) => collarColumn(.58 * (1 - u), v, paper));
      stitched(parent, u => collar(u, 1), collarPal.seam, .055, 40);

      // The gorge is an actual shared seam up to the notch. The short free
      // edge between the notch and collar point opens away from the lapel tip.
      const join = .60;
      const frontEdge = new Map();
      function atGorge(v) {
        if (frontEdge.has(v)) return frontEdge.get(v);
        const beforeNotch = v <= join;
        const t = beforeNotch ? v / join : (v - join) / (1 - join);
        const [first, last] = beforeNotch ? [roll, gorge] : [gorge, collarEnd];
        const x = lerp(first[0], last[0], t), depth = lerp(first[1], last[1], t);
        const a = frontAngle(atDepth, x, depth, side);
        const lift = beforeNotch ? lapelLift(t * .5, 0) : lerp(lapelLift(.5,0), .23, t);
        const sample = {a, depth, lift, edge: atDepth(a, depth, lift)};
        frontEdge.set(v, sample);
        return sample;
      }
      const shoulder = crossSection(0);
      function collarTip(u, v) {
        const gorge = atGorge(v);
        const a = lerp(shoulder.a, gorge.a, u);
        const t = smooth(u);
        const depth = neckDepth(a) + lerp(v * (shoulder.edge - shoulder.depth), gorge.depth - neckDepth(gorge.a), t);
        const p = atDepth(a, depth);
        const sideBase = atDepth(shoulder.a, shoulder.depth + v * (shoulder.edge - shoulder.depth));
        const crown = collar(0, v).sub(sideBase);
        const lift = lerp(side * crown.x, gorge.lift, t) + .18 * Math.sin(Math.PI * u) * (1 - v);
        p.x += Math.sin(a) * lift;
        p.z += Math.cos(a) * lift;
        p.y += crown.y * (1 - t);
        // The gorge is pressed. Between it and the shoulder keep the outer
        // edge taut and follow the front of the cloth beneath the collar.
        const flank = collar(0, v);
        p.x = lerp(flank.x, gorge.edge.x, u) + side * .21 * Math.sin(Math.PI * u);
        p.y = lerp(flank.y, gorge.edge.y, lerp(u, t, .2));
        if (u > 0 && u < 1) {
          const skin = front(Math.abs(p.x), top - p.y, side, .15);
          if (Math.abs(skin.y - p.y) < .2) p.z = Math.max(p.z, skin.z);
        }
        return p;
      }
      bind(mesh(parent, surfaceMesh(collarTip, 32, 15), collarPal.lapel), "collar",
        (u, v, paper) => collarColumn(.58 + .42 * u, v, paper));
      stitched(parent, v => collarTip(1, lerp(join, 1, v)), collarPal.seam, .055, 14);
      stitched(parent, u => collarTip(u, 1), collarPal.seam, .055, 35);
      if (side === 1 && (style.chestPocket || d.s.pocket !== false)) {
        const [a, b] = style.chestPocket ?? [
          [d.chest * 0.071, armhole * 0.99],
          [d.chest * 0.176, armhole * 0.99 - 1.8],
        ];
        const welt = (u, v) =>
          frontArc(
            atDepth,
            lerp(a[0], b[0], u),
            lerp(a[1], b[1], u) - v * 1.45,
            side,
            0.18 + Math.sin(v * Math.PI) * 0.12,
          );
        const chestPal = piecePalette(pal, "chestPocketWelt", "pockets");
        bind(mesh(parent, surfaceMesh(welt, 16, 5), chestPal.pocket), "chestPocketWelt",
          (u, v, paper) => paper.column(u, 1 - v));
        stitched(parent, (u) => welt(u, 1), chestPal.seam, 0.115);
      }
    }
  }
  if (pal.liningView) return;
  const count = clamp(style.buttonCount ?? (vest ? 6 : 2), 1, 12);
  const spacing =
    style.buttonSpacing ??
    (vest ? Math.min(6.5, (length - first - 3) / Math.max(1, count - 1)) : 8.7);
  const buttonRadius = style.buttonDiameter
    ? style.buttonDiameter / 2
    : vest
      ? 0.76
      : 1.0;
  const frontBottom = hem(0);
  stitched(
    parent,
    (v) =>
      front(
        style.frontOverlap ?? 0.95,
        lerp(first - 0.3, frontBottom, v),
        1,
        0.15,
      ),
    pal.seam,
    0.09,
  );
  for (const y of style.buttonDepths ??
    Array.from({ length: count }, (_, i) => first + spacing * i)) {
    if (y > frontBottom - 0.9) break;
    stitched(
      parent,
      (u) => front(lerp(0.1, 1.55 * buttonRadius, u), y, 1, 0.2),
      pal.darkMetal,
      0.075,
      5,
    );
    const center = front(0, y, 1, 0.38);
    const normal = front(0, y, 1, 1.38).sub(center).normalize();
    button(parent, pal, center, buttonRadius, normal);
  }
  stitched(
    parent,
    (v) =>
      back(
        0,
        lerp(
          neckDepth(Math.PI),
          hem(Math.PI) - (cut.ventCenters.length === 1 ? vent : 0),
          v,
        ),
        1,
        0.082,
      ),
    pal.seam,
    0.08,
    64,
  );
  for (const center of cut.ventCenters) {
    const ventTop = hem(center) - vent;
    const underlap = (u, v) =>
      atDepth(center + (u - 0.5) * 0.22, ventTop + v * (vent - 0.3), -0.65);
    mesh(parent, surfaceMesh(underlap, 8, 22), piecePalette(pal, "back", undefined, "lining").lining);
    for (const hand of [-1, 1]) {
      stitched(
        parent,
        (v) =>
          atDepth(
            cut.openVent(center, length - vent + vent * v, center + hand),
            ventTop + vent * v,
            0.12,
          ),
        hand < 0 ? pal.seam : pal.thread,
        0.082,
        27,
      );
    }
  }
}
