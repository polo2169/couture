import { garmentFasteners } from "./studio-fasteners.js";
import { clothGrip } from "./studio-cloth-grip.js";
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, MathUtils, Vector3 } from "three";
import { arrangedVertices, createPanelArrangement } from "./studio-arrangement.js";
import { stiffenedPanel } from "./studio-stiffen.js";
import { studioMesh } from "./studio-mesh.js";
import { mannequinLegLevels } from "./mannequin-measurements.js";
import fabrics from "../atelier/cloth_profiles.json" with {type: "json"};

const {clamp} = MathUtils;
const timestep = 1/60;

function edgeSample(nodes, t) {
  let lo = 0, hi = nodes.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].t > t) hi = mid;
    else lo = mid;
  }
  const a = nodes[lo], b = nodes[hi];
  const mix = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
  return [a.offset, b.offset, mix];
}

// A stitch can land between two particles. Constraining the interpolated
// material point on each hem avoids snapping many stitches to one vertex.
function sew(first, second, positions, stitches, pairs, reverse) {
  if (!first?.length || !second?.length) return;
  function separation(a, b) {
    return Math.hypot(...[0,1,2].map(k => positions[a.offset+k] - positions[b.offset+k]));
  }
  const ends = separation(first[0], second[0]) + separation(first.at(-1), second.at(-1));
  const crossed = separation(first[0], second.at(-1)) + separation(first.at(-1), second[0]);
  const flip = reverse ?? (crossed < ends);
  const fractions = [...first.map(p => p.t), ...second.map(p => flip ? 1-p.t : p.t)].sort((a,b) => a-b);
  for (let i = 0; i < fractions.length; i++) {
    const t = fractions[i];
    if (i && t - fractions[i-1] < .00001) continue;
    const [a,b,u] = edgeSample(first, t);
    const [c,d,v] = edgeSample(second, flip ? 1-t : t);
    // Folded darts can already share a particle at one end.
    const influence = new Map();
    for (const [offset, w] of [[a,1-u],[b,u],[c,v-1],[d,-v]])
      influence.set(offset, (influence.get(offset) ?? 0) + w);
    const norm = [...influence.values()].reduce((s,w) => s+w*w,0);
    if (norm <= .00001) continue;
    stitches.push(a,b,c,d,1-u,u,1-v,v,1/norm);
    if ((u < .00001 || u > .99999) && (v < .00001 || v > .99999))
      pairs.push([u < .5 ? a : b, v < .5 ? c : d]);
  }
  return flip;
}

function panelConstraints(points, indices, offset, springs, bends) {
  const edges = new Map();
  function constraint(a, b, array) {
    array.push(offset + 3*a, offset + 3*b, points[a].distanceTo(points[b]));
  }
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i+j], b = indices[i+(j+1)%3], opposite = indices[i+(j+2)%3];
      const key = Math.min(a,b)*points.length + Math.max(a,b);
      const neighbor = edges.get(key);
      if (neighbor !== undefined) {
        constraint(neighbor, opposite, bends);
      } else {
        edges.set(key, opposite);
        constraint(a,b,springs);
      }
    }
  }
}

function applyDistances(positions, constraints, stiffness, tensionOnly = false) {
  for (let i = 0; i < constraints.length; i += 3) {
    const a = constraints[i], b = constraints[i+1];
    const x = positions[b]-positions[a], y = positions[b+1]-positions[a+1], z = positions[b+2]-positions[a+2];
    const length = Math.sqrt(x*x+y*y+z*z);
    if (length < .00001 || (tensionOnly && length < constraints[i+2])) continue;
    const correction = .5 * stiffness * (1 - constraints[i+2]/length);
    positions[a] += x*correction; positions[b] -= x*correction;
    positions[a+1] += y*correction; positions[b+1] -= y*correction;
    positions[a+2] += z*correction; positions[b+2] -= z*correction;
  }
}

function applyStitches(positions, constraints) {
  for (let i = 0; i < constraints.length; i += 9) {
    const a = constraints[i], b = constraints[i+1], c = constraints[i+2], d = constraints[i+3];
    const wa = constraints[i+4], wb = constraints[i+5], wc = constraints[i+6], wd = constraints[i+7];
    for (let k = 0; k < 3; k++) {
      const gap = positions[a+k]*wa + positions[b+k]*wb - positions[c+k]*wc - positions[d+k]*wd;
      const correction = clamp(gap*constraints[i+8]*.9, -1.5, 1.5);
      positions[a+k] -= wa*correction; positions[b+k] -= wb*correction;
      positions[c+k] += wc*correction; positions[d+k] += wd*correction;
    }
  }
}

// Layered hems resist short, sharp buckles. Span a few mesh edges with
// extra bending springs, leaving the fabric above the fold free to drape.
// A cuff must still curl around the forearm, so allow its circular chord.
function foldedBorders(panels,pieces) {
  const springs=[];
  const tapes=new Map();
  for(const piece of pieces ?? [])for(const f of piece.finishes ?? [])if(f.type==="zipper" && f.target){
    if(!tapes.has(f.target.pieceId))tapes.set(f.target.pieceId,[]);
    tapes.get(f.target.pieceId).push({...f,...f.target,edges:f.target.edges,edge:f.target.edge});
  }
  for(const panel of panels){
    const uv=panel.geometry.attributes.uv;
    const xy=i=>panel.offset+i*3;
    const span=(i,j)=>12*Math.hypot(uv.getX(i)-uv.getX(j),uv.getY(i)-uv.getY(j));
    const finishes=pieces?.find(piece=>piece.id===panel.id)?.finishes ?? [];
    for(const finish of finishes.concat(tapes.get(panel.id) ?? [])){
      const cuff=finish.type==="cuff";
      if(!cuff && finish.type!=="hem" && finish.type!=="zipper")continue;
      const edges=(finish.edges ?? [finish.edge]).map(i=>panel.edges[i] ?? []);
      const length=edges.reduce((total,edge)=>total+edge.reduce((d,node,i)=>
        i ? d+span(node.index,edge[i-1].index) : d,0),0);
      const width=cuff ? finish.height ?? 5 : finish.type==="zipper" ? 4 : finish.depth ?? 2;
      const reach=Math.min(11,4+width*(finish.style==="double" ? 2 : 1));
      for(const edge of edges)for(let i=2;i<edge.length;i++){
        const a=edge[i].index;
        for(let j=i-2;j>=Math.max(0,i-4);j--){
          const b=edge[j].index, d=span(a,b);
          if(d>reach && j<i-2)break;
          if(d<.05 || cuff && d>length*.4)continue;
          const rest=cuff ? length/Math.PI*Math.sin(Math.PI*d/length) : d;
          springs.push(xy(a),xy(b),rest);
        }
      }
    }
  }
  return new Float64Array(springs);
}

// All lengths here are pattern centimetres. The lengths of warp, weft and
// diagonal edges are taken from the paper, never from their arranged 3D pose.
export function createStudioCloth(draft, mounts, d, body, collide, getLegGuides) {
  const panels = [], edges = new Map(), rest = [], stretches = [], diagonals = [], stitches = [], spans = [], pairs = [], triangles = [];
  const reinforced = new Set((d.s?.customPieces ?? []).filter(piece=>piece.reinforced === true).map(piece=>piece.id));
  const stiffened = [];
  const clearances = new Map(), closureMates = new Map();
  for (const link of draft?.finishLinks ?? []) {
    if (!collide || !["button","zipper"].includes(link.type) || link.pieceId===link.targetId ||
      !link.points.length || link.points.length!==link.targetPoints?.length) continue;
    for (const [id,mate,here,there] of [[link.pieceId,link.targetId,link.points,link.targetPoints],
      [link.targetId,link.pieceId,link.targetPoints,link.points]]) {
      if(!closureMates.has(id))closureMates.set(id,[]);
      closureMates.get(id).push({mate,here,there});
    }
  }
  // Front panels arranged together need one clearance from the avatar: lifting
  // each independently can put the buttonhole placket underneath its buttons.
  function additionalLift(id, chart, lift) {
    if (chart.pelvic || chart.limb || chart.registered) return 0;
    let required=lift;
    for(const {mate,here,there} of closureMates.get(id) ?? []){
      const peer=clearances.get(mate);
      if(!peer || chart.radial.dot(peer.chart.radial)<.999)continue;
      const aligned=here.every(([x,y],i)=>chart.at({x,y}).distanceToSquared(peer.chart.at({x:there[i][0],y:there[i][1]}))<1);
      if(aligned)required=Math.max(required,peer.lift);
    }
    return required-lift;
  }
  const floor = mannequinLegLevels(d).floor + .2;
  const pieces = (draft?.pieces ?? []).filter(piece=>!piece.finishSource);
  // Coarsen the mesh for very large assemblies while retaining all corners
  // and curved sewing contours from the paper pattern.
  const extent = pieces.reduce((area,piece) => {
    const outline = piece.seam;
    let twiceArea = 0;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i+1)%outline.length];
      twiceArea += a[0]*b[1] - a[1]*b[0];
    }
    return area + Math.abs(twiceArea)*.5;
  }, 0);
  const spacing = Math.max(2.6, Math.sqrt(extent / 1800));

  for (const piece of pieces) {
    if (piece.seam.length < 3) continue;
    const placement = createPanelArrangement(piece, mounts?.[piece.id], d, body,getLegGuides);
    const {radial,across,down} = placement;
    const {points, indices, edges: boundaryEdges, spans: paperSpans} = studioMesh(piece, spacing);
    if (!indices.length) continue;
    const offset = rest.length, uv = [];
    const pose = (chart,mount)=>arrangedVertices(points,indices,chart,mount?.ease ?? 1,d,collide);
    const placed=pose(placement,mounts?.[piece.id]);
    const liftFrom=(chart,values)=>values[0].clone().sub(chart.at(points[0])).dot(chart.radial);
    if(closureMates.has(piece.id) && !placement.limb && !placement.pelvic && !placement.registered)
      clearances.set(piece.id,{chart:placement,lift:liftFrom(placement,placed),offset,end:offset+3*placed.length});
    for (const v of placed) rest.push(v.x,v.y,v.z);
    for (const p of points) uv.push(p.x/12,-p.y/12);
    if (reinforced.has(piece.id)) stiffened.push(stiffenedPanel(rest,offset,rest.length));
    panelConstraints(points,indices,offset,stretches,diagonals);
    for (const index of indices) triangles.push(offset+3*index);
    for (const [a,b,len] of paperSpans) spans.push(offset+3*a,offset+3*b,len);
    edges.set(piece.id,boundaryEdges.map(nodes=>nodes.map(({t,index})=>({t,offset:offset+3*index}))));
    const geometry = new BufferGeometry();
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    geometry.setIndex(indices.reverse());
    function previewMount(mount) {
      const positions=geometry.attributes.position;
      const chart=createPanelArrangement(piece,mount,d,body,getLegGuides);
      const values=pose(chart,mount);
      if(closureMates.has(piece.id)){
        const extra=additionalLift(piece.id,chart,liftFrom(chart,values));
        if(extra)for(const v of values)v.addScaledVector(chart.radial,extra);
      }
      for (let i=0;i<values.length;i++) positions.setXYZ(i,values[i].x,values[i].y,values[i].z);
      positions.needsUpdate=true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
    panels.push({id:piece.id, piece, previewMount, geometry, offset, end:rest.length, tangentX:across.x, tangentZ:across.z,
      placementAxes:{across,down}, edges:boundaryEdges});
  }

  for(const [id,{chart,lift,offset,end}] of clearances){
    const extra=additionalLift(id,chart,lift);
    if(extra)for(let k=offset;k<end;k+=3){
      rest[k]+=extra*chart.radial.x; rest[k+1]+=extra*chart.radial.y; rest[k+2]+=extra*chart.radial.z;
    }
  }
  let fasteners=garmentFasteners(panels,draft?.finishLinks,rest);
  let folds=foldedBorders(panels,d.s?.customPieces);
  const sewingGuides = [];
  for (const seam of d.s?.customSeams ?? draft?.customSeams ?? []) {
    const reverse = sew(edges.get(seam.a.pieceId)?.[seam.a.edge], edges.get(seam.b.pieceId)?.[seam.b.edge],
      rest, stitches, pairs, seam.reverse);
    if (reverse !== undefined) sewingGuides.push({a:seam.a,b:seam.b,reverse});
  }

  const initial = new Float32Array(rest), positions = initial.slice(), previous = initial.slice();
  const lengths = new Float64Array(stretches), bends = new Float64Array(diagonals), seams = new Float64Array(stitches);
  const longRange = new Float64Array(spans);
  const settings = d.s?.clothPhysics;
  const fabric = {...(fabrics[settings?.preset] ?? fabrics.cotton), ...settings};
  const stretchStiffness = 1 / (1 + clamp(fabric.stretch, 0, 30) * .028);
  const bendStiffness = .055 * 1.8 ** (3 - clamp(fabric.suppleness, 1, 5));
  const damping = 1 - .025 * Math.sqrt(165 / clamp(fabric.weight, 45, 600));
  let time = 0;
  const substepStart = positions.slice();
  const joined = new Uint8Array(pairs.length);
  const openPaired = new Uint16Array(positions.length/3);
  const support = new Float32Array(positions.length), supportNormal = new Float32Array(positions.length);
  const point = new Vector3(), last = new Vector3(), normal = new Vector3(), velocity = new Vector3();
  const grip = clothGrip(panels,positions,previous,supportNormal);
  function surfaceContact(a,b,c,count) {
    point.set((positions[a]+positions[b]+(count===3 ? positions[c] : 0))/count,
      (positions[a+1]+positions[b+1]+(count===3 ? positions[c+1] : 0))/count,
      (positions[a+2]+positions[b+2]+(count===3 ? positions[c+2] : 0))/count);
    last.copy(point);
    const projected = collide(point);
    if (projected && projected !== point) point.copy(projected);
    normal.subVectors(point,last);
    if (normal.lengthSq() < 1e-8) return;
    for (let k=0;k<count;k++) {
      const i=k===0?a:k===1?b:c;
      positions[i] += normal.x; positions[i+1] += normal.y; positions[i+2] += normal.z;
    }
  }
  function surfaceContacts() {
    if (!collide) return;
    for(let i=0;i<triangles.length;i+=3) surfaceContact(triangles[i],triangles[i+1],triangles[i+2],3);
    for(let i=0;i<lengths.length;i+=3) surfaceContact(lengths[i],lengths[i+1],0,2);
  }
  for (const {geometry,offset,end} of panels) {
    geometry.setAttribute("position", new BufferAttribute(positions.subarray(offset,end), 3).setUsage(DynamicDrawUsage));
  }
  function updateGeometry() {
    for (const {geometry} of panels) {
      geometry.attributes.position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
  }
  function contacts() {
    for (let i = 0; i < positions.length; i += 3) {
      point.fromArray(positions,i); last.fromArray(substepStart,i);
      if (supportNormal[i+1]) {
        normal.fromArray(supportNormal,i);
        velocity.fromArray(support,i);
        velocity.subVectors(point,velocity);
        const lift = velocity.dot(normal);
        velocity.addScaledVector(normal,-lift);
        // A resting contact sticks until the panel lifts or overcomes its
        // static friction. Sub-cell motion below the collision margin must
        // not let fine triangle edges ratchet off a supporting surface.
        if (lift < .85 && velocity.lengthSq() < 3**2) {
          point.fromArray(support,i).addScaledVector(normal,Math.max(0,lift));
          point.toArray(positions,i); point.toArray(previous,i);
          continue;
        }
        supportNormal[i+1] = 0;
      }
      if (collide) {
        const projected = collide(point, last);
        if (projected && projected !== point) point.copy(projected);
      }
      point.y = Math.max(floor, point.y);
      normal.set(point.x-positions[i], point.y-positions[i+1], point.z-positions[i+2]);
      const penetration = normal.length();
      if (penetration < .00001) continue;
      normal.divideScalar(penetration);
      // Coulomb friction acts on tangential displacement during the constraint
      // sweep as well as on incoming velocity. Otherwise loaded seams creep
      // off even when resting against an upward-facing shoulder.
      velocity.subVectors(point,last);
      velocity.addScaledVector(normal,-velocity.dot(normal));
      const slide = velocity.length();
      if (slide > .00001) point.addScaledVector(velocity, -Math.min(1, .85*penetration/slide));
      point.toArray(positions,i);
      // The hips offer a much shallower ledge than the shoulders. Along
      // near-vertical skin a snug waistband can also rest if its tangential
      // load stays within the friction generated by contact pressure.
      if ((normal.y > .12 || (normal.y > -.6 && slide < penetration*.85)) && !openPaired[i/3]) {
        point.toArray(support,i);
        normal.toArray(supportNormal,i);
      }
      velocity.multiplyScalar(.62);
      last.subVectors(point,velocity).toArray(previous,i);
    }
  }
  function closeStitches() {
    // Once two material particles have actually met, they share one contact
    // and one velocity. Separate friction anchors on opposite sides of a
    // stitch would pull apart an already closed shoulder seam.
    for (let j = 0; j < pairs.length; j++) {
      const [a,b] = pairs[j];
      point.fromArray(positions,a); last.fromArray(positions,b);
      if (!joined[j] && point.distanceToSquared(last) > 1.5**2) continue;
      if (!joined[j]) { joined[j] = 1; openPaired[a/3]--; openPaired[b/3]--; }
      point.lerp(last,.5);
      if (collide) {
        last.fromArray(substepStart,a);
        const projected = collide(point,last);
        if (projected && projected !== point) point.copy(projected);
      }
      point.toArray(positions,a); point.toArray(positions,b);
      for (let k = 0; k < 3; k++) previous[a+k] = previous[b+k] = (previous[a+k]+previous[b+k])*.5;
      const contact = supportNormal[a+1] ? a : b;
      if (supportNormal[contact+1]) {
        normal.fromArray(supportNormal,contact);
        normal.toArray(supportNormal,a); normal.toArray(supportNormal,b);
        point.toArray(support,a); point.toArray(support,b);
      }
    }
  }
  function reset() {
    grip.release();
    time = 0;
    supportNormal.fill(0);
    for (const panel of stiffened) panel.reset();
    fasteners.reset();
    joined.fill(0);
    openPaired.fill(0);
    for (const [a,b] of pairs) { openPaired[a/3]++; openPaired[b/3]++; }
    positions.set(initial);
    previous.set(initial);
    updateGeometry();
  }
  function savePose(){
    const savedTime=time;
    const saved=[positions,previous,joined,openPaired,support,supportNormal].map(data=>[data,data.slice()]);
    return ()=>{
      for(const [data,values] of saved)data.set(values);
      time=savedTime;
      updateGeometry();
    };
  }
  function step(settling=false) {
    // One 30 Hz display tick, split into fixed physical steps.
    for (let sub = 0; sub < 2; sub++) {
      // Draw the sewing lines together before releasing the arrangement.
      // Their initial separation must not become a ballistic velocity.
      const release = seams.length || fasteners.closed ? MathUtils.smoothstep(time, .20, .58) : 1;
      time += timestep;
      substepStart.set(positions);
      for (let i = 0; i < positions.length; i++) {
        const p = positions[i], v = (p-previous[i])*(settling ? .28 : damping)*release;
        previous[i] = p;
        positions[i] = p + v;
      }
      if(!settling)for (let i = 1; i < positions.length; i += 3) positions[i] -= release*981*timestep*timestep;
      for (let pass = 0; pass < 6; pass++) {
        applyDistances(positions,longRange,stretchStiffness,true);
        applyDistances(positions,lengths,stretchStiffness);
        applyDistances(positions,bends,bendStiffness);
        applyDistances(positions,folds,Math.min(.55,bendStiffness*6));
        for (const panel of stiffened) panel.constrain(positions);
        applyStitches(positions,seams);
        if (release < 1) {
          // Support each panel in its original vertical plane while distant
          // seams close along the arrangement normal. Release the supports
          // gradually so a strap cannot be pulled through the neck.
          const hold = .22*(1-release);
          for (const {offset,end,placementAxes:{across,down}} of panels) {
            for(let i=offset;i<end;i+=3) {
              const x=initial[i]-positions[i], y=initial[i+1]-positions[i+1], z=initial[i+2]-positions[i+2];
              const h=(x*across.x + y*across.y + z*across.z)*hold;
              const v=(x*down.x + y*down.y + z*down.z)*hold;
              positions[i] += h*across.x + v*down.x;
              positions[i+1] += h*across.y + v*down.y;
              positions[i+2] += h*across.z + v*down.z;
            }
          }
        }
        grip.apply();
        if (pass === 5) surfaceContacts();
        if (pass === 2 || pass === 5) { contacts(); closeStitches(); }
        fasteners.constrain(positions,supportNormal);
      }
    }
    updateGeometry();
  }
  reset();
  return {panels,sewingGuides,step,reset,savePose,get draped(){return time>0;},
    replaceFinishes(links,pieces){
      fasteners=garmentFasteners(panels,links,rest);
      folds=foldedBorders(panels,pieces);
    },
    fasten:pieces=>fasteners.configure(pieces),grab:grip.grab,moveGrab:grip.move,releaseGrab:grip.release};
}
