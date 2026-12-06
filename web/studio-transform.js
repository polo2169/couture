import { draftPartStroke, transformDraftEdge } from "./studio-sketch-stroke-edit.js";
import { curveControls, edgeCount, edgeOf, mapCurveControl, mapSketchExtras, measureDrawingEdge } from "./custom-drawing-geometry.js";
import { transformFinishes } from "./studio-finish-edit.js";
import { constrainSketchTransform } from "./studio-sketch-constraints.js";
import { referencePoints, sketchPoints } from "./studio-sketch-constraint-solver.js";

const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const round = n => Math.round(n * 1e5) / 1e5;

function bezierAt(values, t) {
  let row = values;
  while (row.length > 1) row = row.slice(1).map((next, i) => row[i] * (1-t) + next * t);
  return row[0];
}

// Endpoints and the derivative roots delimit the curve, including overshoots.
function extrema(values) {
  const valuesAt = [values[0], values.at(-1)];
  const delta = values.slice(1).map((v, i) => v - values[i]);
  if (delta.length < 2) return valuesAt;
  const [p, q, r] = delta;
  const a = r === undefined ? 0 : p - 2*q + r;
  const b = (q-p) * (r === undefined ? 1 : 2);
  const roots = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) roots.push(-p/b);
  } else {
    const determinant = b*b - 4*a*p;
    if (determinant >= 0) {
      // Avoid subtracting equal values when one of the extrema is near t=0.
      const k = -.5 * (b + (b < 0 ? -1 : 1)*Math.sqrt(determinant));
      roots.push(k/a);
      if (k) roots.push(p/k);
    }
  }
  for (const t of roots) if (t > 0 && t < 1) valuesAt.push(bezierAt(values,t));
  return valuesAt;
}

function pathBounds(points) {
  if (!points?.length || !points.every(point)) return null;
  const xs = extrema(points.map(p => p[0])), ys = extrema(points.map(p => p[1]));
  const x = Math.min(...xs), y = Math.min(...ys);
  return {x, y, width:Math.max(...xs)-x, height:Math.max(...ys)-y};
}

function isOval(mark) { return mark?.type === "circle" || mark?.type === "ellipse"; }
function radii(mark) { return mark.type === "circle" ? [mark.diameter/2, mark.diameter/2] : mark.radii; }

export function internalBounds(mark) {
  if (!isOval(mark)) return Array.isArray(mark) ? pathBounds(mark) : null;
  const radius = radii(mark);
  if (!point(mark.center) || !point(radius) || radius.some(r=>r<=0)) return null;
  const angle = (mark.angle ?? 0)*Math.PI/180;
  const dx = Math.hypot(radius[0]*Math.cos(angle),radius[1]*Math.sin(angle));
  const dy = Math.hypot(radius[0]*Math.sin(angle),radius[1]*Math.cos(angle));
  return {x:mark.center[0]-dx, y:mark.center[1]-dy, width:2*dx, height:2*dy};
}

function edgeBounds(piece, index) {
  const [a,c,b] = edgeOf(piece,index);
  return pathBounds([a,...curveControls(c),b]);
}

export function transformSubject(selection) {
  if(selection?.kind==="draftControl")return {...selection,kind:"draftEdge"};
  if (selection?.kind==="control") return {...selection,kind:"edge"};
  if (selection?.kind==="internalControl" || selection?.kind==="internalVertex")
    return {...selection,kind:"internal"};
  return selection;
}

export function selectionBounds(piece, selection) {
  if (!piece) return null;
  if(selection?.kind==="draftEdge"){const stroke=draftPartStroke(piece,selection);return stroke ? edgeBounds(stroke,selection.index) : null;}
  if (selection?.kind === "internal") return internalBounds(piece.internalLines?.[selection.index]);
  if (selection?.kind === "edge") return edgeBounds(piece,selection.index);
  if (selection?.kind && selection.kind !== "body") return null;
  const contours = [piece.sketchLoop ? {...piece,closed:true} : piece, ...(piece.sketchStrokes ?? []).map(stroke =>
    ({...stroke,closed:stroke.closed === true}))];
  const boxes = contours.flatMap(contour => edgeCount(contour)
    ? Array.from({length:edgeCount(contour)}, (_,i) => edgeBounds(contour,i))
    : pathBounds(contour.vertices) ?? []);
  // A note outside a finished panel does not change its pattern dimensions.
  if (!boxes.length) {
    for (const guide of piece.sketchGuides ?? []) {
      if (guide.vertices.length) boxes.push(guide.vertices.length === 1 ? pathBounds(guide.vertices) : edgeBounds(guide,0));
    }
    if (!boxes.length) return null;
  }
  const x = Math.min(...boxes.map(b=>b.x)), y = Math.min(...boxes.map(b=>b.y));
  return {x, y, width:Math.max(...boxes.map(b=>b.x+b.width))-x, height:Math.max(...boxes.map(b=>b.y+b.height))-y};
}

export function sizeTransform(box, width, height) {
  if (![width,height].every(Number.isFinite) || width<0 || height<0 ||
    (width===0)!==(box.width===0) || (height===0)!==(box.height===0))
    throw new Error("Indique une dimension positive pour chaque direction du tracé.");
  const sx = box.width ? width / box.width : 1, sy = box.height ? height / box.height : 1;
  const cx = box.x+box.width/2, cy = box.y+box.height/2;
  return {sx,sy,dx:(1-sx)*cx,dy:(1-sy)*cy};
}

export function mirrorTransform(axis, position) {
  if (!Number.isFinite(position)) throw new Error("Indique la position de l’axe en centimètres.");
  return axis === "vertical" ? {sx:-1,sy:1,dx:2*position,dy:0} : {sx:1,sy:-1,dx:0,dy:2*position};
}

export function mirrorThrough(a,b) {
  if (!point(a) || !point(b)) return null;
  const x=b[0]-a[0], y=b[1]-a[1], length=x*x+y*y;
  if (length<.0001) return null;
  const sx=(x*x-y*y)/length, sy=-sx, cross=2*x*y/length;
  return {sx,sy,cross,dx:(1-sx)*a[0]-cross*a[1],dy:(1-sy)*a[1]-cross*a[0]};
}

function mapPoint(p,{sx,sy,dx,dy,cross=0}) {
  if (!point(p)) throw new Error("Un point de ce tracé est illisible.");
  return [round(sx*p[0]+cross*p[1]+dx),round(cross*p[0]+sy*p[1]+dy)];
}

export function transformInternal(mark, transform) {
  if (!isOval(mark)) {
    if (!Array.isArray(mark) || ![2,3,4].includes(mark.length))
      throw new Error("Un tracé interne de cette pièce est illisible.");
    return mark.map(p=>mapPoint(p,transform));
  }
  const center = mapPoint(mark.center,transform), radius = radii(mark);
  const {sx,sy,cross=0} = transform, angle = (mark.angle ?? 0)*Math.PI/180;
  const c=Math.cos(angle), s=Math.sin(angle);
  const u=[radius[0]*(sx*c+cross*s),radius[0]*(cross*c+sy*s)];
  const v=[radius[1]*(-sx*s+cross*c),radius[1]*(-cross*s+sy*c)];
  const xx=u[0]**2+v[0]**2, yy=u[1]**2+v[1]**2, xy=u[0]*u[1]+v[0]*v[1];
  if (Math.abs(xy)<1e-10*Math.max(xx,yy)) {
    const rx=round(Math.sqrt(xx)), ry=round(Math.sqrt(yy));
    return rx===ry ? {type:"circle",center,diameter:round(2*rx)} : {type:"ellipse",center,radii:[rx,ry]};
  }
  // The eigenvectors of the transformed ellipse give its new principal axes.
  const spread=Math.hypot(xx-yy,2*xy);
  const rx=Math.sqrt((xx+yy+spread)/2), ry=Math.abs(u[0]*v[1]-u[1]*v[0])/rx;
  return {type:"ellipse",center,radii:[round(rx),round(ry)],angle:round(Math.atan2(2*xy,xx-yy)*90/Math.PI)};
}

function transformStrokeRelations(piece,matrix) {
  const strokes=[{...piece,closed:Boolean(piece.sketchLoop)},...(piece.sketchStrokes ?? [])];
  const swapsAxes=matrix.cross && Math.abs(matrix.sx)+Math.abs(matrix.sy)<1e-8;
  return piece.sketchRelations.map(rule=>{
    if(!["horizontal","vertical","perpendicular"].includes(rule.type))return rule;
    const type=swapsAxes && rule.type!=="perpendicular" ? rule.type==="vertical" ? "horizontal" : "vertical" : rule.type;
    const positions=rule.refs.flatMap(ref=>{
      const stroke=strokes[ref.stroke];
      return stroke ? referencePoints(stroke,ref).map(i=>sketchPoints(stroke)[i]) : [];
    });
    const [a,b,c,d]=positions;
    let error=0;
    if(type==="perpendicular" && positions.length===4){
      const x=b[0]-a[0], y=b[1]-a[1], u=d[0]-c[0], v=d[1]-c[1];
      error=Math.abs(x*u+y*v)/Math.max(.00001,Math.hypot(x,y),Math.hypot(u,v));
    }else if(type!=="perpendicular" && positions.length===2){
      const k=Number(type==="horizontal");
      error=Math.abs(a[k]-b[k]);
    }
    if(error>.0001)throw new Error("Cette transformation déplacerait une contrainte entre deux tracés de la pièce.");
    return type===rule.type ? rule : {...rule,type};
  });
}

export function transformSelection(piece, selection, transform) {
  if(selection?.kind==="draftEdge")return transformDraftEdge(piece,selection,transform);
  if (selection?.kind === "internal") {
    const next={...piece, internalLines:piece.internalLines.map((mark,i)=>i === selection.index ? transformInternal(mark,transform) : mark)};
    return constrainSketchTransform(piece,next,selection,transform);
  }
  const edge = selection?.kind === "edge" ? selection.index : null;
  const next = {...piece, vertices:piece.vertices.map((p,i)=>
    edge === null || i === edge || i === (edge+1)%piece.vertices.length ? mapPoint(p,transform) : p)};
  if (piece.curves) next.curves = Object.fromEntries(Object.entries(piece.curves).map(([i,c])=>
    [i, edge !== null && Number(i)!==edge ? c : mapCurveControl(c,p=>mapPoint(p,transform))]));
  if (edge === null) Object.assign(next,mapSketchExtras(piece,p=>mapPoint(p,transform)));
  if (edge === null && piece.internalLines?.length)
    next.internalLines = piece.internalLines.map(mark=>transformInternal(mark,transform));
  if (edge === null && piece.finishes?.length)
    next.finishes = transformFinishes(piece.finishes,p=>mapPoint(p,transform));
  if (edge === null && piece.paper && Math.abs(transform.sx)===1 && Math.abs(transform.sy)===1) {
    // A rigid reflection also reflects the paper master. The exact native cut
    // corners, grain and marks survive without rebuilding an offset contour.
    const mapped = points => points.map(p=>mapPoint(p,transform));
    const paper = piece.paper;
    next.paper = {...paper, vertices:mapped(paper.vertices), points:mapped(paper.points), grain:mapped(paper.grain),
      marks:paper.marks.map(m=>({...m,points:mapped(m.points),
        ...(m.guides && {guides:m.guides.map(g=>({...g,points:mapped(g.points)}))})}))};
    if (transform.sx*transform.sy<0 && paper.materialCuts?.some(c=>c.bias))
      next.paper.materialCuts = paper.materialCuts.map(c=>c.bias ? {...c,bias:-c.bias} : c);
  }
  // Seam endpoints retain their indices. A notch on a curved transformed
  // edge retains its Bézier parameter even when arc length changes unevenly.
  if (piece.notches?.length && (edge !== null || Math.abs(transform.sx)!==Math.abs(transform.sy))) {
    next.notches = piece.notches.map(n => {
      if (!piece.curves?.[n.edge]) return n;
      const t = measureDrawingEdge(piece,n.edge).parameter(n.fraction);
      return {...n,fraction:measureDrawingEdge(next,n.edge).fraction(t)};
    });
  }
  if(edge===null && next.sketchStrokes?.length)next.sketchStrokes=next.sketchStrokes.map((stroke,i)=>
    constrainSketchTransform(piece.sketchStrokes[i],stroke,selection,transform));
  if(edge===null && next.sketchRelations?.length)next.sketchRelations=transformStrokeRelations(next,transform);
  if(piece.sketchLoop) {
    const solved=constrainSketchTransform({...piece,closed:true},{...next,closed:true},selection,transform);
    return {...solved,closed:false};
  }
  return constrainSketchTransform(piece,next,selection,transform);
}
