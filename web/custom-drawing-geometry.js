// A curve belongs to its starting vertex, including the closing edge.
export const edgeCount = piece => Math.max(0, piece.vertices.length - (piece.closed ? 0 : 1));

export function edgeOf(piece, index) {
  return [piece.vertices[index], piece.curves?.[index], piece.vertices[(index + 1) % piece.vertices.length]];
}

const midpoint = (a, b) => a.map((v, i) => (v + b[i]) / 2);

export function edgePath(piece, i) {
  const [start, control, end] = edgeOf(piece, i);
  return 'M' + start.join(' ') + (control ? ' Q' + control.join(' ') + ' ' : ' L') + end.join(' ');
}

export function piecePath(piece) {
  const first = piece.vertices[0];
  if (!first) return '';
  let path = 'M' + first.join(' ');
  for (let i = 0; i < edgeCount(piece); i++) {
    const [, control, end] = edgeOf(piece, i);
    path += (control ? ' Q' + control.join(' ') + ' ' : ' L') + end.join(' ');
  }
  return path + (piece.closed ? ' Z' : '');
}

export function splitDrawingEdge(piece, index) {
  const [a, control, b] = edgeOf(piece, index);
  const curves = {};
  for (const [key, xy] of Object.entries(piece.curves || {})) {
    const i = Number(key);
    if (i !== index) curves[i > index ? i + 1 : i] = xy;
  }
  let vertex = midpoint(a, b);
  if (control) {
    curves[index] = midpoint(a, control);
    curves[index + 1] = midpoint(control, b);
    vertex = midpoint(curves[index], curves[index + 1]);
  }
  const vertices = [...piece.vertices];
  vertices.splice(index + 1, 0, vertex);
  if (piece.paper) {
    const times = [...(piece.paperPositions || piece.paper.vertices.map((_,i) => i))];
    const end = times[index+1] ?? (times[0]+piece.paper.vertices.length);
    times.splice(index+1, 0, (times[index]+end)/2);
    return {...piece, vertices, curves, paperPositions:times};
  }
  return {...piece, vertices, curves};
}

export function removeDrawingVertex(piece, index) {
  const curves = {};
  for (const [key, xy] of Object.entries(piece.curves || {})) {
    const i = Number(key);
    if (i !== index && (i + 1) % piece.vertices.length !== index)
      curves[i > index ? i - 1 : i] = xy;
  }
  const lineage = piece.paper ? {paperPositions:(piece.paperPositions || piece.paper.vertices.map((_,i)=>i)).filter((_,i)=>i!==index)} : {};
  return {...piece, ...lineage, vertices:piece.vertices.filter((_, i) => i !== index), curves};
}

export function drawingProject(project, prior, next) {
  const pieces = project.settings.customPieces || [];
  const exists = pieces.some(p => p.id === prior.id);
  const customPieces = exists
    ? pieces.flatMap(p => p.id === prior.id ? next ? [next] : [] : [p])
    : next ? [...pieces, next] : pieces;
  const settings = {...project.settings, customPieces};
  if (settings.customSeams && (!next || prior.closed !== next.closed || prior.vertices.length !== next.vertices.length))
    settings.customSeams = settings.customSeams.filter(s => s.a.pieceId !== prior.id && s.b.pieceId !== prior.id);
  if (!next && settings.pieceFabrics) {
    settings.pieceFabrics = Object.fromEntries(Object.entries(settings.pieceFabrics).filter(([key]) => key.split('/')[1] !== prior.id));
  }
  if (!next && settings.customMounts) {
    settings.customMounts = {...settings.customMounts};
    delete settings.customMounts[prior.id];
  }
  return {...project, settings};
}

// Keep corners while removing the sampling jitter of a stylus stroke. Work
// in pattern centimetres, so zooming does not change the size of the pattern.
export function simplifyStroke(samples, tolerance) {
  const moved = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
  const length = samples.slice(1).reduce((sum, point, i) => sum + moved(point,samples[i]), 0);
  if (samples.length < 2 || length < 2) return [];
  function simplify(maxDistance) {
    const last = samples.length - 1;
    const keep = new Set([0,last]), work = [[0,last]];
    while (work.length) {
      const [lo,hi] = work.pop();
      const a = samples[lo], b = samples[hi], dx = b[0]-a[0], dy = b[1]-a[1];
      const norm = dx*dx + dy*dy;
      let threshold = maxDistance * maxDistance, split = -1;
      for (let i=lo+1; i<hi; i++) {
        const x = samples[i][0]-a[0], y = samples[i][1]-a[1];
        const t = norm ? Math.min(1,Math.max(0,(x*dx+y*dy)/norm)) : 0;
        const distance = (x-t*dx)**2 + (y-t*dy)**2;
        if (distance > threshold) {threshold=distance; split=i;}
      }
      if (split < 0) continue;
      keep.add(split);
      work.push([lo,split], [split,hi]);
    }
    return [...keep].sort((a,b)=>a-b).map(i => samples[i]);
  }
  let distance = Math.max(.15,tolerance), vertices = simplify(distance);
  while (vertices.length > 128) {
    distance *= 1.45;
    vertices = simplify(distance);
  }
  if (vertices.length > 3 && moved(vertices[0],vertices.at(-1)) <= Math.max(.45,2*distance))
    vertices.pop();
  return vertices;
}
