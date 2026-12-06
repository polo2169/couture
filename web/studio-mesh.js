import { ShapeUtils, Vector2 } from "three";
import { measuredEdge } from "./custom-surface.js";

function turn(a,b,c) { return (b.x-a.x)*(c.y-a.y) - (b.y-a.y)*(c.x-a.x); }

function contains(outline,x,y) {
  let inside = false;
  for (let i=0, j=outline.length-1; i<outline.length; j=i++) {
    const a=outline[i], b=outline[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) inside = !inside;
  }
  return inside;
}

function insert(points, faces, index) {
  const p = points[index];
  // Split both adjacent faces if an inserted vertex is on their common edge.
  const appended = [];
  for (let i = 0; i < faces.length; i++) {
    const tri = faces[i];
    const sides = tri.map((a,j) => turn(points[a],points[tri[(j+1)%3]],p));
    if (sides.some(s => s < -1e-8)) continue;
    const edge = sides.findIndex(s => s <= 1e-8);
    if (edge < 0) {
      const [a,b,c] = tri;
      faces[i] = [a,b,index]; faces.push([b,c,index],[c,a,index]);
      return;
    }
    const a=tri[edge], b=tri[(edge+1)%3], c=tri[(edge+2)%3];
    faces[i] = [a,index,c]; appended.push([index,b,c]);
  }
  faces.push(...appended);
}

function quality(a,b,c) {
  return turn(a,b,c) / (a.distanceToSquared(b) + b.distanceToSquared(c) + c.distanceToSquared(a));
}

function regularize(points, faces) {
  // Flip interior diagonals while both triangles improve their worst aspect
  // ratio. Sewing contours, convex corners and concave armholes stay fixed.
  // A diagonal can travel only one triangle per sweep. Give tall panels
  // enough sweeps to replace the long fans of the initial triangulation.
  const maxPasses = Math.max(35, Math.ceil(3*Math.sqrt(points.length)));
  for (let pass = 0; pass < maxPasses; pass++) {
    const edges = new Map(), changed = new Set();
    for (let i=0; i<faces.length; i++) {
      const tri=faces[i];
      for (let j=0; j<3; j++) {
        const a=tri[j], b=tri[(j+1)%3], c=tri[(j+2)%3];
        const key = Math.min(a,b)*points.length+Math.max(a,b);
        const other = edges.get(key);
        if (!other) { edges.set(key,{face:i,opp:c}); continue; }
        if (changed.has(other.face)) continue;
        const d=other.opp, pa=points[a], pb=points[b], pc=points[c], pd=points[d];
        const old = Math.min(quality(pa,pb,pc),quality(pb,pa,pd));
        if (Math.min(quality(pc,pd,pb),quality(pd,pc,pa)) <= old + 1e-7) continue;
        faces[i] = [c,d,b]; faces[other.face] = [d,c,a];
        changed.add(i); changed.add(other.face);
        break;
      }
    }
    if (!changed.size) break;
  }
}

export function studioMesh(piece, spacing) {
  const paths = piece.edgePaths ?? piece.seam.map((p,i) => [p,piece.seam[(i+1)%piece.seam.length]]);
  const points=[], edges=[];
  for (const path of paths) {
    const edge = measuredEdge(path), count = Math.max(1,Math.ceil(edge.length/spacing));
    const nodes=[];
    // Include sharp interior corners of multi-segment edges in imported patterns.
    const fractions=Array.from({length:count},(_,i)=>i/count);
    let at = 0;
    for (let j=1; j+1<path.length; j++) {
      const a=path[j-1], b=path[j], c=path[j+1];
      const dx=b[0]-a[0], dy=b[1]-a[1], ex=c[0]-b[0], ey=c[1]-b[1];
      const h=Math.hypot(dx,dy), k=Math.hypot(ex,ey);
      at += h;
      if (h*k && dx*ex+dy*ey < .94*h*k) fractions.push(at/edge.length);
    }
    fractions.sort((a,b)=>a-b);
    for (const t of fractions) {
      if (nodes.length && t-nodes.at(-1).t < .00001) continue;
      nodes.push({t,index:points.length});
      points.push(new Vector2(...edge.at(t)));
    }
    edges.push(nodes);
  }
  for (let i=0; i<edges.length; i++) {
    edges[i].push({t:1,index:edges[(i+1)%edges.length][0].index});
  }
  const boundary = points.slice();
  const faces = ShapeUtils.triangulateShape(boundary.slice(), []);
  for (const tri of faces) if (turn(...tri.map(i=>points[i])) < 0) tri.reverse();
  const included = new Set(faces.flat());
  for (let i=0; i<boundary.length; i++) if (!included.has(i)) insert(points,faces,i);

  const segments = boundary.map((a,i) => [a,boundary[(i+1)%boundary.length]]);
  function nearBoundary(x,y) {
    return segments.some(([a,b]) => {
      const dx=b.x-a.x, dy=b.y-a.y, t=Math.min(1,Math.max(0,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy)));
      return (x-a.x-t*dx)**2 + (y-a.y-t*dy)**2 < (.58*spacing)**2;
    });
  }
  const xs=boundary.map(p=>p.x), ys=boundary.map(p=>p.y);
  const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
  let row=0;
  for(let y=y0+spacing*.43; y<y1; y+=spacing*Math.sqrt(3)/2,row++) {
    for(let x=x0+spacing*(.33+(row%2)*.5); x<x1; x+=spacing) {
      if (!contains(boundary,x,y) || nearBoundary(x,y)) continue;
      const i=points.length;
      points.push(new Vector2(x,y));
      insert(points,faces,i);
    }
  }
  regularize(points,faces);
  const spans=[];
  // Long straight paths in the paper resist extension while still allowing
  // buckling. Exclude chords across a neckline or armhole.
  const anchorIds = [...new Set(edges.map(nodes=>nodes[0].index))];
  const stride = Math.max(1,Math.ceil(anchorIds.length/12));
  for (let j=0;j<anchorIds.length;j+=stride) {
    const i=anchorIds[j], a=points[i];
    for (let k=0;k<points.length;k++) {
      const b=points[k], distance=a.distanceTo(b);
      if (distance < 2*spacing || !contains(boundary,(a.x+b.x)/2,(a.y+b.y)/2)) continue;
      const crosses = segments.some(([p,q]) => turn(a,b,p)*turn(a,b,q) < -1e-8 && turn(p,q,a)*turn(p,q,b) < -1e-8);
      if (!crosses) spans.push([i,k,distance]);
    }
  }
  return {points, indices:faces.flat(), edges, spans};
}
