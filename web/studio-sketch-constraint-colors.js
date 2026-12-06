import { validSketchRules } from "./studio-sketch-constraint-solver.js";

export const constraintLabels = {free:"Libre", constrained:"Contraint", fixed:"Fixé"};

// Each end has two coordinate freedoms. Axis alignment shares one of them
// and coincidence shares both. Only an actual lock can pin a coordinate.
export function sketchConstraintColors(piece) {
  const strokes = [{...piece,closed:piece.sketchLoop || piece.closed !== false}, ...(piece.sketchStrokes ?? [])];
  const points = [], links = new Map(), locked = new Set();
  function point() {
    const p = {id:points.length, state:"free"};
    points.push(p);
    return p;
  }
  const line = (a,b,curved) => ({ends:[a,b], curved, state:"free"});
  const contours = strokes.map(stroke => {
    const vertices = stroke.vertices.map(point);
    const edges = vertices.slice(0,stroke.closed ? vertices.length : -1).map((a,i) =>
      line(a,vertices[(i+1)%vertices.length],Boolean(stroke.curves?.[i])));
    return {vertices,edges};
  });
  const internals = (piece.internalLines ?? []).map(trace =>
    Array.isArray(trace) ? line(point(),point(),trace.length !== 2) : null);
  function resolve(ref,stroke) {
    const contour = contours[ref.stroke ?? stroke];
    if (ref.kind === "edge") return contour?.edges[ref.index];
    if (ref.kind === "vertex") return contour?.vertices[ref.index];
    if (ref.kind === "internal") return internals[ref.index];
    if (ref.kind === "internalVertex") return internals[ref.index]?.ends[ref.slot];
  }
  function connect(a,b,axis) {
    const i=2*a.id+axis, j=2*b.id+axis;
    if (!links.has(i)) links.set(i,[]);
    if (!links.has(j)) links.set(j,[]);
    links.get(i).push(j);
    links.get(j).push(i);
  }
  function apply(rule,stroke) {
    if (!Array.isArray(rule?.refs) || !rule.refs.length || rule.refs.some(ref=>!ref)) return;
    const refs=rule.refs.map(ref=>resolve(ref,stroke));
    if (refs.some(ref=>!ref)) return;
    if (rule.type === "fix") {
      if (refs.length!==1 || refs[0].ends) return;
      locked.add(2*refs[0].id);
      locked.add(2*refs[0].id+1);
    } else if (["horizontal","vertical","coincident"].includes(rule.type)) {
      const ends=refs.length===1 ? refs[0].ends : refs;
      if (ends?.length!==2 || ends.some(p=>p.ends)) return;
      const [a,b]=ends;
      if (rule.type !== "horizontal") connect(a,b,0);
      if (rule.type !== "vertical") connect(a,b,1);
    } else if (!["tangent","parallel","perpendicular"].includes(rule.type) ||
      refs.length!==2 || refs.some(ref=>!ref.ends)) return;
    for (const ref of refs) ref.state="constrained";
  }
  strokes.forEach((stroke,i)=>validSketchRules(stroke).forEach(rule=>apply(rule,i)));
  // Splitting a trace can leave a relationship joining two separate strokes.
  for (const rule of piece.sketchRelations ?? []) apply(rule,0);
  for (const coordinate of locked) {
    for (const next of links.get(coordinate) ?? []) locked.add(next);
  }
  for (const p of points) {
    const x=locked.has(2*p.id), y=locked.has(2*p.id+1);
    if (x && y) p.state="fixed";
    else if (x || y) p.state="constrained";
  }
  function ink(edge) {
    if (!edge) return "free";
    if (!edge.curved && edge.ends.every(p=>p.state==="fixed")) return "fixed";
    if (edge.ends.some(p=>p.state!=="free")) return "constrained";
    return edge.state;
  }
  return {
    strokes:contours.map(({vertices,edges})=>({vertices:vertices.map(p=>p.state),edges:edges.map(ink)})),
    internals:internals.map(ink),
    internalVertices:internals.map(edge=>edge?.ends.map(p=>p.state) ?? []),
  };
}
