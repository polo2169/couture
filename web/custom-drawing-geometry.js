import { followBackNeckVertices, followFinishTargets, relinkFinishes, remapFinishEdges } from "./studio-finish-edit.js";
import { cleanSketchConstraints, constrainSketchDrag, remapSketchConstraints } from "./studio-sketch-constraints.js";
// A curve belongs to its starting vertex, including the closing edge.
export const isDrawingClosed = piece => Boolean(piece && piece.closed !== false);
export const edgeCount = piece => Math.max(0, piece.vertices.length - (isDrawingClosed(piece) ? 0 : 1));

export function canCloseDrawing(piece, curvedClosingEdge=false) {
  const count = piece?.vertices.length ?? 0;
  return count>=3 || count===2 && (curvedClosingEdge || Boolean(piece.curves?.[0]));
}

export function edgeOf(piece, index) {
  return [piece.vertices[index], piece.curves?.[index], piece.vertices[(index + 1) % piece.vertices.length]];
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export function curveControls(value) {
  return value ? (Array.isArray(value[0]) ? value : [value]) : [];
}

export function mapCurveControl(value, fn) {
  return Array.isArray(value[0]) ? value.map(fn) : fn(value);
}

export function mapSketchExtras(piece, mapPoint) {
  const mapped = {};
  for (const key of ["sketchStrokes", "sketchGuides"]) {
    if (piece[key]) mapped[key] = piece[key].map(stroke => ({
      ...stroke, vertices:stroke.vertices.map(mapPoint),
      ...(stroke.curves && {curves:Object.fromEntries(Object.entries(stroke.curves).map(([edge,control]) =>
        [edge,mapCurveControl(control,mapPoint)]))}),
    }));
  }
  return mapped;
}

export function drawingControlPoints(piece) {
  return [piece,...(piece.sketchStrokes ?? []),...(piece.sketchGuides ?? [])].flatMap(stroke =>
    [...stroke.vertices, ...Object.values(stroke.curves ?? {}).flatMap(curveControls)]);
}

export function curveAt(start, control, end, t) {
  const [c,d] = curveControls(control);
  if (!c) return mix(start,end,t);
  if (!d) return mix(mix(start,c,t),mix(c,end,t),t);
  const middle = mix(c,d,t);
  return mix(mix(mix(start,c,t),middle,t),mix(middle,mix(d,end,t),t),t);
}

export function asCubic(start, control, end) {
  const [c,d] = curveControls(control);
  if (d) return [c,d];
  return c ? [mix(start,c,2/3),mix(end,c,2/3)] : [mix(start,end,1/3),mix(start,end,2/3)];
}

export function moveCurveControl(value, slot, xy) {
  return Array.isArray(value[0]) ? value.map((p,i)=>i===slot ? xy : p) : xy;
}

export function moveDrawingHandle(piece,index,slot,xy) {
  const next={...piece,curves:{...piece.curves,[index]:moveCurveControl(piece.curves[index],slot,xy)}};
  return constrainSketchDrag(piece,next,{kind:"control",index,slot});
}

export function moveDrawingVertex(piece, index, xy) {
  const delta = xy.map((v,k)=>v-piece.vertices[index][k]);
  const curves = {...piece.curves};
  // A cubic handle belongs to its anchor. Translate the two incident tangents
  // together with that anchor, including the closing edge of a closed panel.
  const previous = (index+piece.vertices.length-1)%piece.vertices.length;
  for (const [edge,slot] of [[previous,1],[index,0]]) {
    const control = curves[edge];
    if (curveControls(control).length===2)
      curves[edge] = moveCurveControl(control,slot,control[slot].map((v,k)=>v+delta[k]));
  }
  const next = {...piece, curves, vertices:piece.vertices.map((p,i)=>i===index ? xy : p)};
  return constrainSketchDrag(piece,next,{kind:"vertex",index});
}

// Bound chord error by max|B''|/(8 n²), as in the printable tracing.
export function measureDrawingEdge(piece, index) {
  const [a, control, b] = edgeOf(piece, index);
  const [c,d] = curveControls(control);
  const secondDiff = (p,q,r) => Math.hypot(...p.map((v,i)=>v-2*q[i]+r[i]));
  const curvature = d ? 3*Math.max(secondDiff(a,c,d),secondDiff(c,d,b)) : c ? secondDiff(a,c,b) : 0;
  const steps = Math.max(1,Math.ceil(Math.sqrt(curvature/.08)));
  const stations = [0], points = [a];
  let prev = a;
  for (let j = 1; j <= steps; j++) {
    const t = j/steps, p = j < steps
      ? curveAt(a,control,b,t).map(v=>Math.round(v*1e5)/1e5) : b;
    stations.push(stations[j-1] + Math.hypot(p[0]-prev[0], p[1]-prev[1]));
    points.push(p);
    prev = p;
  }
  const length = stations.at(-1);
  function parameter(fraction) {
    const wanted = fraction * length;
    const hi = stations.findIndex((value, i) => i > 0 && value >= wanted);
    if (hi < 0) return 1;
    return (hi-1 + (wanted - stations[hi-1]) / (stations[hi] - stations[hi-1] || 1)) / steps;
  }
  function fraction(t) {
    const n = Math.min(steps-1, Math.floor(t * steps));
    return (stations[n] + (stations[n+1]-stations[n]) * (t*steps-n)) / (length || 1);
  }
  return {length, points, parameter, fraction};
}

function edgeCommand(piece, i) {
  const [,control,end] = edgeOf(piece,i), [c,d] = curveControls(control);
  if (d) return ' C'+c.join(' ')+' '+d.join(' ')+' '+end.join(' ');
  return (c ? ' Q'+c.join(' ')+' ' : ' L')+end.join(' ');
}

export function edgePath(piece, i) {
  return 'M'+piece.vertices[i].join(' ')+edgeCommand(piece,i);
}

export function piecePath(piece) {
  const first = piece.vertices[0];
  if (!first) return '';
  let path = 'M' + first.join(' ');
  for (let i = 0; i < edgeCount(piece); i++) {
    path += edgeCommand(piece,i);
  }
  return path + (isDrawingClosed(piece) ? ' Z' : '');
}

export function splitDrawingEdge(piece, index, t = .5) {
  const [a, control, b] = edgeOf(piece, index);
  const curves = {};
  for (const [key, xy] of Object.entries(piece.curves || {})) {
    const i = Number(key);
    if (i !== index) curves[i > index ? i + 1 : i] = xy;
  }
  let vertex = mix(a, b, t);
  const [c,d] = curveControls(control);
  if (d) {
    const left = mix(a,c,t), mid = mix(c,d,t), right = mix(d,b,t);
    curves[index] = [left,mix(left,mid,t)];
    curves[index+1] = [mix(mid,right,t),right];
    vertex = mix(curves[index][1],curves[index+1][0],t);
  } else if (c) {
    curves[index] = mix(a, c, t);
    curves[index + 1] = mix(c, b, t);
    vertex = mix(curves[index], curves[index + 1], t);
  }
  const vertices = [...piece.vertices];
  vertices.splice(index + 1, 0, vertex);
  const next = {...piece, vertices, curves};
  if (piece.sketchConstraints) next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
    if (ref.kind!=="edge" && ref.kind!=="vertex") return [ref];
    if (ref.kind==="edge" && ref.index===index) return [ref,{...ref,index:index+1}];
    return [{...ref,index:ref.index+Number(ref.index>index)}];
  });
  if (piece.finishes) next.finishes = remapFinishEdges(piece.finishes, edge=>
    edge===index ? [index,index+1] : [edge+Number(edge>index)]);
  if (piece.notches?.length) {
    const split = measureDrawingEdge(piece, index).fraction(t);
    next.notches = piece.notches.map(n => {
      if (n.edge !== index) return {...n, edge:n.edge + Number(n.edge > index)};
      return n.fraction < split ? {...n, fraction:n.fraction/split}
        : {...n, edge:index+1, fraction:(n.fraction-split)/(1-split)};
    });
  }
  if (piece.paper) {
    const times = [...(piece.paperPositions || piece.paper.vertices.map((_,i) => i))];
    const end = times[index+1] ?? (times[0]+piece.paper.vertices.length);
    times.splice(index+1, 0, times[index] + (end-times[index])*t);
    next.paperPositions = times;
  }
  return cleanSketchConstraints(next);
}

export function removeDrawingVertex(piece, index) {
  const curves = {};
  for (const [key, xy] of Object.entries(piece.curves || {})) {
    const i = Number(key);
    if (i !== index && (i + 1) % piece.vertices.length !== index)
      curves[i > index ? i - 1 : i] = xy;
  }
  const lineage = piece.paper ? {paperPositions:(piece.paperPositions || piece.paper.vertices.map((_,i)=>i)).filter((_,i)=>i!==index)} : {};
  const next = {...piece, ...lineage, vertices:piece.vertices.filter((_, i) => i !== index), curves};
  if (piece.sketchConstraints) next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
    if (ref.kind!=="edge" && ref.kind!=="vertex") return [ref];
    if (ref.index===index || ref.kind==="edge" && (ref.index+1)%piece.vertices.length===index) return [];
    return [{...ref,index:ref.index-Number(ref.index>index)}];
  });
  if (piece.finishes) {
    const count=piece.vertices.length, previous=(index+count-1)%count;
    const merged=isDrawingClosed(piece) || (index>0 && index<count-1);
    next.finishes=remapFinishEdges(piece.finishes,edge=>edge===index || edge===previous
      ? merged ? [index===0 ? count-2 : previous] : [] : [edge-Number(edge>index)]);
  }
  if (piece.notches?.length) {
    const count = piece.vertices.length, before = (index+count-1)%count;
    const merge = isDrawingClosed(piece) || (index > 0 && index < count-1);
    const left = merge ? measureDrawingEdge(piece,before).length : 0;
    const right = merge ? measureDrawingEdge(piece,index).length : 0;
    next.notches = piece.notches.flatMap(n => {
      if (n.edge !== before && n.edge !== index) return [{...n, edge:n.edge-Number(n.edge>index)}];
      if (!merge) return [];
      return [{...n, edge:index === 0 ? count-2 : before,
        fraction:((n.edge === before ? 0 : left) + n.fraction*(n.edge === before ? left : right))/(left+right)}];
    });
  }
  return next;
}

export function drawingProject(project, prior, next) {
  next = cleanSketchConstraints(next);
  const pieces = project.settings.customPieces || [];
  const exists = pieces.some(p => p.id === prior.id);
  const customPieces = exists
    ? pieces.flatMap(p => p.id === prior.id ? next ? [next] : [] : [p])
    : next ? [...pieces, next] : pieces;
  const settings = {...project.settings, customPieces:exists ? followFinishTargets(customPieces,prior,next) : customPieces};
  if(exists)settings.customPieces=followBackNeckVertices(settings.customPieces,prior,next);
  if (settings.customSeams && (!next || isDrawingClosed(prior) !== isDrawingClosed(next) || prior.vertices.length !== next.vertices.length))
    settings.customSeams = settings.customSeams.filter(s => s.a.pieceId !== prior.id && s.b.pieceId !== prior.id);
  if (!next) {
    settings.customPieces = settings.customPieces.map(p=>p.finishes?.some(f=>f.target?.pieceId===prior.id || f.backNeck?.pieceId===prior.id || f.otherFront?.pieceId===prior.id)
      ? {...p,finishes:relinkFinishes(p.finishes,id=>id===prior.id ? null : id)} : p);
    // A cut instance is "piece:1" or "lining/piece:1" on a shared bolt.
    const belongsToPiece = key => key.split("/").at(-1).split(":")[0] === prior.id;
    const withoutPiece = entries => Object.fromEntries(Object.entries(entries).filter(([key])=>!belongsToPiece(key)));
    if (settings.pieceFabrics) settings.pieceFabrics = withoutPiece(settings.pieceFabrics);
    if (settings.customMounts) {
      settings.customMounts = {...settings.customMounts};
      delete settings.customMounts[prior.id];
    }
    if (settings.motifMatches) settings.motifMatches = Object.fromEntries(Object.entries(settings.motifMatches).map(([key,record])=>
      [key,{...record,pairs:record.pairs.filter(p=>![p.reference.id,p.target.id].some(belongsToPiece))}]));
    const clearMoves = plan => ({...plan,moves:withoutPiece(plan.moves)});
    if (settings.placement) settings.placement = clearMoves(settings.placement);
    if (settings.materialPlacements) settings.materialPlacements = Object.fromEntries(
      Object.entries(settings.materialPlacements).map(([key,plan])=>[key,clearMoves(plan)]));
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
