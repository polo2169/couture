import { drawingControlPoints, mapCurveControl } from "./custom-drawing-geometry.js";

const tau = 2 * Math.PI;
const minSpan = .05;
const finitePoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const scale = (p, k) => [p[0] * k, p[1] * k];
const plus = (p, q) => [p[0] + q[0], p[1] + q[1]];
const diff = (p, q) => [p[0] - q[0], p[1] - q[1]];
const perpendicular = p => [-p[1], p[0]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
const length = p => Math.hypot(...p);
const angle = p => Math.atan2(p[1], p[0]);
const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
const positiveTurn = a => ((a % tau) + tau) % tau;
const round = n => Math.round(n * 1e5) / 1e5;
const tool = (label, steps) => ({label, steps});

export const sketchCreateTools = {
  "centerline": tool("Ligne centrale", ["Place le départ de l’axe.", "Place son extrémité."]),
  "sketch-point": tool("Point", ["Place le point de construction."]),
  "sketch-text": tool("Texte", ["Saisis le libellé et place son point d’ancrage."]),
  "rect-corners": tool("Rectangle par deux coins", ["Place le premier coin.", "Place le coin opposé."]),
  "rect-center": tool("Rectangle par le centre", ["Place le centre du rectangle.", "Place un coin du rectangle."]),
  "rect-three": tool("Rectangle par trois points", ["Place le premier coin.", "Place l’extrémité du premier côté.", "Place le côté opposé."]),
  "circle-radius": tool("Cercle centre et rayon", ["Place le centre du cercle.", "Place un point sur le cercle."]),
  "circle-diameter": tool("Cercle par diamètre", ["Place la première extrémité du diamètre.", "Place l’autre extrémité du diamètre."]),
  "circle-three": tool("Cercle par trois points", ["Place le premier point du cercle.", "Place le deuxième point du cercle.", "Place le troisième point du cercle."]),
  "arc-three": tool("Arc par trois points", ["Place le départ de l’arc.", "Place l’arrivée de l’arc.", "Place le point de passage de l’arc."]),
  "arc-center": tool("Arc par centre", ["Place le centre de l’arc.", "Place le départ de l’arc.", "Indique la direction de l’extrémité de l’arc."]),
  "conic-three": tool("Courbe conique parabolique", ["Place le départ de la parabole.", "Place son extrémité.", "Place le point de contrôle à l’intersection des tangentes."]),
  "spline-fit": {...tool("Spline par points", ["Place le premier point de la spline.", "Place le point de passage suivant."]), continuous:true},
  "polygon-inscribed": tool("Polygone inscrit", ["Place le centre du polygone.", "Place un sommet du polygone."]),
  "polygon-circumscribed": tool("Polygone circonscrit", ["Place le centre du polygone.", "Place le milieu d’un côté."]),
  "ellipse-axes": tool("Ellipse par axes", ["Place le centre de l’ellipse.", "Place l’extrémité du premier axe.", "Indique la longueur du second demi-axe."]),
  "slot-centers": tool("Rainure par centres", ["Place le centre du premier arrondi.", "Place le centre du second arrondi.", "Place un point sur le flanc de la rainure."])
};

function direction(a, b) {
  const v = diff(b, a), n = length(v);
  if (n < minSpan) throw new Error("Écarte les deux points d’au moins 0,05 cm.");
  return scale(v, 1 / n);
}

function circumcenter(a, b, c) {
  const u = diff(b, a), v = diff(c, a);
  const twiceCross = 2 * (u[0] * v[1] - u[1] * v[0]);
  if (Math.abs(twiceCross) <= 1e-8 * length(u) * length(v))
    throw new Error("Place le troisième point en dehors de la droite des deux premiers.");
  const u2 = dot(u, u), v2 = dot(v, v);
  return plus(a, [(u2 * v[1] - v2 * u[1]) / twiceCross, (u[0] * v2 - v[0] * u2) / twiceCross]);
}

// Tangent cubics follow the two ellipse axes. Each span covers at most 45°,
// keeping radial error below 0.00001 of the radius in the stored paper outline.
function arcSegments(center, u, v, start, sweep) {
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 4) - 1e-10));
  const step = sweep / count, handle = 4 / 3 * Math.tan(step / 4);
  const at = a => plus(center, plus(scale(u, Math.cos(a)), scale(v, Math.sin(a))));
  const tangent = a => plus(scale(u, -Math.sin(a)), scale(v, Math.cos(a)));
  return Array.from({length: count}, (_, i) => {
    const from = start + i * step, to = start + (i + 1) * step;
    const a = at(from), b = at(to);
    return {start:a, end:b, controls:[plus(a, scale(tangent(from), handle)), plus(b, scale(tangent(to), -handle))]};
  });
}

function pathFromSegments(segments, closed, area) {
  const vertices = segments.map(s => s.start), curves = {};
  if (!closed) vertices.push(segments.at(-1).end);
  segments.forEach((s, i) => {if (s.controls) curves[i] = s.controls;});
  return {vertices, curves, closed, area};
}

function polygon(vertices) {
  // Translate to the first point before summing to keep the result independent of sheet position.
  const rel = vertices.map(p => diff(p, vertices[0]));
  const area = Math.abs(rel.reduce((sum, p, i) => {
    const q = rel[(i + 1) % rel.length];
    return sum + p[0] * q[1] - p[1] * q[0];
  }, 0)) / 2;
  return {vertices, curves:{}, closed:true, area};
}

function rectangle(id, a, b, c) {
  if (id === "rect-three") {
    const normal = perpendicular(direction(a, b));
    const offset = scale(normal, dot(diff(c, a), normal));
    return polygon([a, b, plus(b, offset), plus(a, offset)]);
  }
  const corner = id === "rect-center" ? diff(scale(a, 2), b) : a;
  return polygon([corner, [b[0], corner[1]], b, [corner[0], b[1]]]);
}

function ellipse(center, u, v, start = 0) {
  const rx = length(u), ry = length(v);
  if (Math.min(rx, ry) < minSpan) throw new Error("Chaque demi-axe doit mesurer au moins 0,05 cm.");
  return pathFromSegments(arcSegments(center, u, v, start, tau), true, Math.PI * rx * ry);
}

function circle(id, a, b, c) {
  const center = id === "circle-three" ? circumcenter(a, b, c) :
    id === "circle-diameter" ? plus(a, scale(diff(b, a), .5)) : a;
  const u = diff(id === "circle-radius" ? b : a, center);
  return ellipse(center, u, perpendicular(u));
}

function paperArc(id, a, b, c, clockwise) {
  const byCenter = id === "arc-center";
  const center = byCenter ? a : circumcenter(a, b, c), start = byCenter ? b : a;
  const u = diff(start, center), v = perpendicular(u);
  const dirAngle = p => positiveTurn(angle(diff(p, center)) - angle(u));
  const end = byCenter ? c : b;
  direction(center, end);
  const endAngle = dirAngle(end);
  if (endAngle < 1e-9 || tau - endAngle < 1e-9) throw new Error("Écarte le départ et l’arrivée de l’arc.");
  const through = byCenter ? null : dirAngle(c);
  const positive = byCenter ? clockwise : through < endAngle;
  const sweep = positive ? endAngle : endAngle - tau;
  // Split at the clicked through-point so it remains a selectable sketch vertex.
  const middle = byCenter ? sweep : positive ? through : through - tau;
  const segments = arcSegments(center, u, v, 0, middle);
  if (!byCenter) segments.push(...arcSegments(center, u, v, middle, sweep - middle));
  return pathFromSegments(segments, false, 0);
}

function regularPolygon(id, a, b, sides) {
  if (!Number.isInteger(sides) || sides < 3 || sides > 64)
    throw new Error("Le nombre de côtés doit être un entier de 3 à 64.");
  const u = diff(b, a), turn = tau / sides;
  const circumscribed = id === "polygon-circumscribed";
  const radius = length(u) / (circumscribed ? Math.cos(turn / 2) : 1);
  const start = angle(u) - (circumscribed ? turn / 2 : 0);
  return polygon(Array.from({length:sides}, (_, i) => plus(a, polar(radius, start + turn * i))));
}

function slot(a, b, c) {
  const axis = direction(a, b), normal = perpendicular(axis);
  const r = Math.abs(dot(diff(c, a), normal));
  if (r < minSpan) throw new Error("Éloigne le flanc de l’axe de la rainure.");
  const u = scale(axis, r), v = scale(normal, r);
  const near = arcSegments(a, u, v, Math.PI / 2, Math.PI), far = arcSegments(b, u, v, -Math.PI / 2, Math.PI);
  return pathFromSegments([
    ...near, {start:near.at(-1).end, end:far[0].start},
    ...far, {start:far.at(-1).end, end:near[0].start}
  ], true, 2 * r * length(diff(a, b)) + Math.PI * r * r);
}

// Centripetal Catmull–Rom interpolation spaces knots by the square root of
// chord length. This keeps short intervals from inheriting huge tangent handles
// when consecutive pattern points are unevenly spaced.
function fitSpline(points) {
  const chords = points.slice(1).map((p, i) => length(diff(p, points[i])));
  if (chords.some(h => h < minSpan))
    throw new Error("Écarte les points de passage successifs d’au moins 0,05 cm.");
  const intervals = chords.map(Math.sqrt);
  const tangents = points.map((p, i) => {
    if (!i) return scale(diff(points[1], p), 1 / intervals[0]);
    if (i === points.length-1) return scale(diff(p, points[i-1]), 1 / intervals[i-1]);
    const h = intervals[i-1], k = intervals[i];
    return scale(plus(scale(diff(p, points[i-1]), k / h), scale(diff(points[i+1], p), h / k)), 1 / (h+k));
  });
  const curves = Object.fromEntries(intervals.map((h, i) => [i, [
    plus(points[i], scale(tangents[i], h/3)),
    plus(points[i+1], scale(tangents[i+1], -h/3))
  ]]));
  return {vertices:points, curves, closed:false};
}

export function buildSketchShape(id, points, {sides = 6, clockwise = true, text = "Repère"} = {}) {
  const definition = sketchCreateTools[id];
  if (!definition || !points.every(finitePoint))
    throw new Error("Renseigne tous les points de la forme en centimètres.");
  if (definition.continuous && (points.length < 2 || points.length > 128))
    throw new Error("Une spline se trace avec 2 à 128 points de passage.");
  if (!definition.continuous && points.length !== definition.steps.length)
    throw new Error("Renseigne tous les points de la forme en centimètres.");
  const [a, b, c] = points;
  if (id === "sketch-point" || id === "sketch-text") {
    const annotation = id === "sketch-text";
    const label = String(text).trim().replace(/\p{Zs}/gu, " ");
    if (annotation && (!label || [...label].length > 120 || /[\p{C}\p{Zl}\p{Zp}]/u.test(label)))
      throw new Error("Saisis un texte de 1 à 120 caractères sur une ligne.");
    return {name:definition.label, vertices:[[0, 0]], curves:{}, sheetOrigin:a.map(round), closed:false,
      sketchRole:annotation ? "text" : "point", ...(annotation && {sketchText:label})};
  }
  direction(a, b);
  let outline;
  if (id === "centerline") outline = {vertices:[a,b], curves:{}, closed:false};
  else if (id === "conic-three") {
    if (Math.abs(dot(diff(c, a), perpendicular(direction(a, b)))) < .00001)
      throw new Error("Écarte le point de contrôle de la droite des extrémités.");
    outline = {vertices:[a,b], curves:{0:c}, closed:false};
  }
  else if (id === "spline-fit") outline = fitSpline(points);
  else if (id.startsWith("rect-")) outline = rectangle(id, a, b, c);
  else if (id.startsWith("circle-")) outline = circle(id, a, b, c);
  else if (id.startsWith("arc-")) outline = paperArc(id, a, b, c, clockwise);
  else if (id.startsWith("polygon-")) outline = regularPolygon(id, a, b, sides);
  else if (id === "slot-centers") outline = slot(a, b, c);
  else {
    const u = diff(b, a), normal = perpendicular(direction(a, b));
    outline = ellipse(a, u, scale(normal, Math.abs(dot(diff(c, a), normal))));
  }
  if (outline.closed && outline.area < .25) throw new Error("La pièce doit entourer au moins 0,25 cm².");
  const controls = drawingControlPoints(outline);
  const sheetOrigin = [0, 1].map(k => {
    const values = controls.map(p => p[k]);
    return round((Math.min(...values) + Math.max(...values)) / 2);
  });
  const local = p => diff(p, sheetOrigin).map(round);
  if (controls.some(p => !local(p).every(v => Number.isFinite(v) && Math.abs(v) <= 250)))
    throw new Error("La forme dépasse la limite de 250 cm de part et d’autre de son origine.");
  const vertices = outline.vertices.map(local);
  if (outline.closed && vertices.some((p,i) => length(diff(p, vertices[(i+1) % vertices.length])) < minSpan))
    throw new Error("Deux sommets sont distants de moins de 0,05 cm.");
  return {name:definition.label, vertices, curves:Object.fromEntries(Object.entries(outline.curves)
    .map(([i, controls]) => [i, mapCurveControl(controls, local)])), closed:outline.closed, sheetOrigin,
    ...(id === "centerline" && {sketchRole:"axis"})};
}

const xy = [{label:"X", unit:"cm"}, {label:"Y", unit:"cm"}];
export function numericFields(id, stage) {
  if (stage === 0 || ["circle-three", "arc-three", "conic-three", "spline-fit"].includes(id)) return xy;
  if (["rect-center", "rect-corners"].includes(id)) return [{label:"Largeur", unit:"cm"}, {label:"Hauteur", unit:"cm"}];
  if (stage === 2) {
    if (id === "arc-center") return [{label:"Angle balayé", unit:"°", min:.00001, max:359.99999}];
    const label = id === "rect-three" ? "Hauteur signée" : id === "slot-centers" ? "Largeur" : "Second demi-axe";
    return [{label, unit:"cm", min:id === "rect-three" ? undefined : minSpan}];
  }
  const lengths = {"centerline":"Longueur", "rect-three":"Longueur", "circle-radius":"Rayon", "circle-diameter":"Diamètre", "arc-center":"Rayon",
    "ellipse-axes":"Premier demi-axe", "polygon-inscribed":"Rayon", "polygon-circumscribed":"Apothème", "slot-centers":"Entraxe"};
  return [{label:lengths[id], unit:"cm", min:minSpan}, {label:"Angle", unit:"°", initial:0}];
}

export function pointFromSketchValues(id, anchors, values, {clockwise = true} = {}) {
  const fields = numericFields(id, anchors.length);
  if (values.length !== fields.length || !values.every((n,i) => Number.isFinite(n) &&
    (fields[i].min == null || n >= fields[i].min) && (fields[i].max == null || n <= fields[i].max)))
    throw new Error("Vérifie les valeurs de la saisie précise.");
  const [a,b] = anchors, [first,second] = values;
  if (fields === xy) return [first, second];
  if (id === "rect-center" || id === "rect-corners") return plus(a, scale(values, id === "rect-center" ? .5 : 1));
  if (!b) return plus(a, polar(first, second * Math.PI / 180));
  if (id === "arc-center") return plus(a, polar(length(diff(b, a)), angle(diff(b, a)) + (clockwise ? 1 : -1) * first * Math.PI / 180));
  return plus(a, scale(perpendicular(direction(a, b)), id === "slot-centers" ? first / 2 : first));
}
