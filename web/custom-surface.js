// Each custom template has its real paper coordinates and an initial position
// on the form. Corresponding sewn edges meet by arc length on that surface.
import { BufferGeometry, Float32BufferAttribute, MathUtils, ShapeUtils, Vector2 } from "three";
import { mesh, piecePalette, tube } from "./garment-scene-geometry.js";

const TAU = 2 * Math.PI;
export const DEFAULT_MOUNT = {face: "front", level: "shoulder", x: 0, y: 0, ease: 1};
const angles = {front: 0, right: -Math.PI/2, back: Math.PI, left: Math.PI/2};
const clamp = MathUtils.clamp;
const lerp = MathUtils.lerp;
const delta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function triangleMesh(contour) {
  const points = contour.map(([x,y]) => new Vector2(x,y));
  let triangles = ShapeUtils.triangulateShape(points, []);
  // Subdivide both sides of a shared edge at the same vertex. This retains
  // the drawn concavities when a once-flat triangle wraps around the body.
  for (let pass = 0; pass < 8 && triangles.length < 6500; pass++) {
    const added = new Map(), result = [];
    function mid(a,b) {
      if (points[a].distanceToSquared(points[b]) <= 3.2 ** 2) return -1;
      const key = Math.min(a,b) + "/" + Math.max(a,b);
      if (!added.has(key)) {
        added.set(key, points.length);
        points.push(points[a].clone().lerp(points[b], .5));
      }
      return added.get(key);
    }
    for (const tri of triangles) {
      const sides = tri.map((a,i) => mid(a,tri[(i+1)%3]));
      const count = sides.filter(i=>i>=0).length;
      if (!count) { result.push(tri); continue; }
      if (count === 3) {
        const [a,b,c] = tri, [ab,bc,ca] = sides;
        result.push([a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]);
        continue;
      }
      const k = count === 1 ? sides.findIndex(i=>i>=0) : (sides.indexOf(-1)+1)%3;
      const a=tri[k], b=tri[(k+1)%3], c=tri[(k+2)%3], ab=sides[k], bc=sides[(k+1)%3];
      if (count === 1) result.push([a,ab,c],[ab,b,c]);
      else result.push([a,ab,c],[ab,b,bc],[c,ab,bc]);
    }
    if (!added.size) break;
    triangles = result;
  }
  return {points, indices: triangles.flat()};
}

// Rotate material coordinates before wrapping the panel, preserving its registration at the centre.
export function rotatePanel(at,seam,degrees) {
  if (!degrees) return at;
  const xs=seam.map(p=>p[0]), ys=seam.map(p=>p[1]);
  const cx=(Math.min(...xs)+Math.max(...xs))/2, cy=(Math.min(...ys)+Math.max(...ys))/2;
  const angle=degrees*Math.PI/180, cos=Math.cos(angle), sin=Math.sin(angle);
  return ({x,y})=>at({x:cx+cos*(x-cx)-sin*(y-cy), y:cy+sin*(x-cx)+cos*(y-cy)});
}

export function measuredEdge(path) {
  let length = 0;
  const segments = [];
  for (let i=1; i<path.length; i++) {
    const [x,y]=path[i-1], dx=path[i][0]-x, dy=path[i][1]-y;
    const size=Math.hypot(dx,dy);
    if (size) {
      segments.push({x,y,dx,dy,size,start:length});
      length+=size;
    }
  }
  function at(t) {
    const wanted=clamp(t,0,1)*length;
    const s=segments.find(s=>s.start+s.size>=wanted) ?? segments.at(-1);
    if (!s) return path[0];
    const f=(wanted-s.start)/s.size;
    return [s.x+s.dx*f,s.y+s.dy*f];
  }
  function nearest(x,y) {
    let distance=Infinity, t=0;
    for (const s of segments) {
      const f=clamp(((x-s.x)*s.dx+(y-s.y)*s.dy)/(s.size*s.size),0,1);
      const dist=(x-s.x-f*s.dx)**2+(y-s.y-f*s.dy)**2;
      if (dist<distance) {distance=dist; t=(s.start+f*s.size)/length;}
    }
    return [Math.sqrt(distance),t];
  }
  return {at,nearest,length};
}

export function arcRows(body) {
  const rows = new Map(), count = 64;
  return (angle, y, offset, cm) => {
    // Quantizing only the arc-length table keeps the visible surface smooth.
    const row=Math.round(y*2)/2, key=row+"/"+offset;
    if (!rows.has(key)) {
      const lengths=[0];
      let previous=body.coords(0,row,offset);
      for (let i=1;i<=count;i++) {
        const next=body.coords(i*TAU/count,row,offset);
        lengths.push(lengths[i-1]+previous.distanceTo(next));
        previous=next;
      }
      rows.set(key,lengths);
    }
    const lengths=rows.get(key), total=lengths[count];
    const index=Math.round(((angle+TAU)%TAU)/TAU*count)%count;
    const wanted=((lengths[index]+cm)%total+total)%total;
    let lo=0, hi=count;
    while(hi-lo>1) {
      const mid=(lo+hi)>>1;
      if(lengths[mid]<=wanted) lo=mid; else hi=mid;
    }
    return TAU/count*(lo+(wanted-lengths[lo])/(lengths[hi]-lengths[lo]));
  };
}

export function makeCustomGarment(group,d,pal,draft,body) {
  const templates=new Map(), around=arcRows(body);
  const levels={shoulder:d.top*.80, chest:d.top*.52, waist:0, hip:-d.hipDepth};
  const projectToForm=({angle,y,lift})=>body.coords(angle,Math.max(body.bottom,Math.min(d.top,y)),lift).setY(y);
  for (const piece of draft?.pieces ?? []) {
    if (piece.finishSource) continue;
    const mount={...DEFAULT_MOUNT,...d.s.customMounts?.[piece.id]};
    const path=piece.seam;
    const xs=path.map(p=>p[0]), ys=path.map(p=>p[1]);
    const center=(Math.min(...xs)+Math.max(...xs))/2, top=Math.min(...ys);
    const origin=levels[mount.level]-mount.y;
    const lift=.35+mount.ease;
    const positioned=rotatePanel(({x,y:py})=>{
      const y=origin-(py-top);
      return {angle:around(angles[mount.face],clamp(y,body.bottom,d.top),lift,x-center+mount.x),y,lift};
    },path,mount.rotation);
    const at=([x,y])=>positioned({x,y});
    templates.set(piece.id,{piece,at,bindings:[],edges:piece.edgePaths.map(measuredEdge)});
  }
  for (const seam of draft?.customSeams ?? []) {
    const a=templates.get(seam.a.pieceId), b=templates.get(seam.b.pieceId);
    const edge=a?.edges[seam.a.edge], other=b?.edges[seam.b.edge];
    if (!edge || !other) continue;
    const a0=projectToForm(a.at(edge.at(0))), a1=projectToForm(a.at(edge.at(1)));
    const b0=projectToForm(b.at(other.at(0))), b1=projectToForm(b.at(other.at(1)));
    const reverse=a0.distanceToSquared(b1)+a1.distanceToSquared(b0) < a0.distanceToSquared(b0)+a1.distanceToSquared(b1);
    const join=t=>{
      const p=a.at(edge.at(t)), q=b.at(other.at(reverse?1-t:t));
      return {angle:p.angle+delta(p.angle,q.angle)/2,y:(p.y+q.y)/2,lift:(p.lift+q.lift)/2};
    };
    a.bindings.push({edge,join});
    b.bindings.push({edge:other,join:t=>join(reverse?1-t:t)});
  }
  for (const {piece,at,bindings} of templates.values()) {
    const {points,indices}=triangleMesh(piece.seam);
    function worn(x,y) {
      const base=at([x,y]);
      let da=0,dy=0,dl=0,sum=0,strength=0;
      for (const {edge,join} of bindings) {
        const [dist,t]=edge.nearest(x,y);
        if (dist>=10) continue;
        const weight=(1-dist/10)**2, target=join(t);
        da+=weight*delta(base.angle,target.angle);
        dy+=weight*(target.y-base.y);
        dl+=weight*(target.lift-base.lift);
        sum+=weight; strength=Math.max(strength,weight);
      }
      const f=sum?strength/sum:0;
      return projectToForm({angle:base.angle+f*da,y:base.y+f*dy,lift:base.lift+f*dl});
    }
    const positions=[], uv=[], physical=[];
    for (const {x,y} of points) {
      positions.push(...worn(x,y).toArray());
      uv.push(x/12,-y/12);
      physical.push(x,-y);
    }
    const g=new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(positions,3));
    g.setAttribute("uv",new Float32BufferAttribute(uv,2));
    g.setAttribute("uv1",new Float32BufferAttribute(physical,2));
    // Paper y points down so the outward-facing winding is reversed.
    g.setIndex(indices.reverse());
    g.computeVertexNormals();
    const cloth=piecePalette(pal,piece.id);
    const sheet=mesh(group,g,cloth.fabric);
    sheet.userData.patternPiece=piece.id;
    for (const path of piece.edgePaths) {
      const trace=[];
      for (let i=1; i<path.length; i++) {
        const [x,y]=path[i-1],[ex,ey]=path[i], steps=Math.max(1,Math.ceil(Math.hypot(ex-x,ey-y)/2));
        for (let j=0;j<steps;j++) trace.push(worn(lerp(x,ex,j/steps),lerp(y,ey,j/steps)));
      }
      trace.push(worn(...path.at(-1)));
      if(trace.length>=2) tube(group,trace,.065,cloth.seam,trace.length);
    }
  }
  return {};
}
