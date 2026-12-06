import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Line, LineBasicMaterial, LineSegments, Mesh, Vector2, Vector3 } from "three";
import { studioMesh } from "./studio-mesh.js";
import { paperSampler, sampleAttribute } from "./studio-paper-anchor.js";
import { foldedEdge } from "./studio-folded-edge.js";
import { refinePocket } from "./studio-pocket-surface.js";

// Sew the boundary particles to the matching imprint, excluding the mouth.
// The other particles carry their own velocity and collide with the support.
export function patchPocket(surface, mark, bind, fabric, edge, thread, materialPoint=paperSampler(surface)) {
  const contour=mark.paths.find(p=>p.role==="outline")?.points;
  if (!contour || contour.length<4) return null;
  const seam=contour.slice(0,-1);
  const a=new Vector2(...seam[0]), b=new Vector2(...seam[1]);
  const width=a.distanceTo(b), across=b.clone().sub(a).normalize();
  const down=new Vector2(-across.y,across.x);
  if (new Vector2(...seam[2]).sub(a).dot(down)<0) down.negate();
  const spacing=Math.max(.6, Math.min(3,width/5));
  const {points,indices,edges}=studioMesh({seam},spacing);
  if (!indices.length) return null;
  const sewn=new Set(edges.slice(1).flatMap(path=>path.map(n=>n.index)));
  const display=refinePocket(points,indices,Math.max(.7,width/45));
  const anchors=display.paper.map(p=>bind([p.x,p.y]));
  const normals=points.map(()=>new Vector3()), support=points.map(()=>new Vector3());
  const current=points.map(()=>new Vector3()), previous=points.map(()=>new Vector3());
  const offsets=display.paper.map(()=>new Vector3());
  const contact=new Vector3(), faceNormal=new Vector3(), probePosition=new Vector3();
  const triA=new Vector3(), u=new Vector3(), v=new Vector3(), probe=new Vector3(), probeNormal=new Vector3();
  const delta=new Vector3(), uv=[], uv1=[], locals=[];
  for(const p of display.paper){
    const from=p.clone().sub(a), local=[from.dot(across),from.dot(down)];
    uv.push(local[0]/12,-local[1]/12); uv1.push(local[0],-local[1]); locals.push(local);
  }
  const geo=new BufferGeometry(), pos=new BufferAttribute(new Float32Array(display.paper.length*3),3).setUsage(DynamicDrawUsage);
  geo.setAttribute("position",pos);
  geo.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));
  geo.setAttribute("uv1",new BufferAttribute(new Float32Array(uv1),2));
  geo.setIndex(display.indices.slice().reverse());
  const mesh=new Mesh(geo,fabric); mesh.name="Poche plaquée"; mesh.frustumCulled=false; mesh.userData.finishPart=true;
  mesh.userData.mountedAtOrigin=true;
  const lengths=[], bends=[], seen=new Map();
  for(let i=0;i<indices.length;i+=3) for(let j=0;j<3;j++){
    const u=indices[i+j], v=indices[i+(j+1)%3], opposite=indices[i+(j+2)%3];
    const key=Math.min(u,v)*points.length+Math.max(u,v);
    if(seen.has(key)) {
      const other=seen.get(key);
      bends.push([other,opposite,points[other].distanceTo(points[opposite])]);
    } else {
      lengths.push([u,v,points[u].distanceTo(points[v])]); seen.set(key,opposite);
    }
  }
  const opening=edges[0].map(n=>n.index);
  const stitches=edges.slice(1).flatMap((nodes,i)=>nodes.slice(i ? 1 : 0).map(n=>n.index));
  // Keep the solver on the garment. An exploded assembly only translates
  // the displayed pocket and draws correspondence back to its sewn sides.
  let guides=null;
  const acrossSurface=new Vector3(), face=new Vector3(), towardsBase=new Vector3();
  const pocketBottom=stitches.reduce((best,n)=>locals[n][1]>locals[best][1] ? n : best,stitches[0]);
  const supportUV=surface.attributes.uv;
  let left=Infinity, right=-Infinity;
  for(let i=0;i<supportUV.count;i++){
    const x=12*supportUV.getX(i);left=Math.min(left,x);right=Math.max(right,x);
  }
  const lip=a.clone().lerp(b,.5), side=lip.x<(left+right)/2 ? -1 : 1;
  const lipLeft=bind([lip.x-.5,lip.y]), lipRight=bind([lip.x+.5,lip.y]);
  function updateGuides(){
    if(!guides?.visible)return;
    sampleAttribute(surface.attributes.position,lipRight,acrossSurface);
    sampleAttribute(surface.attributes.position,lipLeft,delta);
    acrossSurface.sub(delta).normalize();
    face.copy(normals[opening[0]]).add(normals[opening.at(-1)]).normalize();
    towardsBase.subVectors(support[pocketBottom],support[opening[Math.floor(opening.length/2)]])
      .projectOnPlane(face).addScaledVector(acrossSurface,-towardsBase.dot(acrossSurface)).normalize();
    mesh.position.copy(face).multiplyScalar(Math.min(14,width*.85))
      .addScaledVector(acrossSurface, side*Math.min(20,width*1.1))
      .addScaledVector(towardsBase, Math.min(9,locals[pocketBottom][1]*.45));
    const attr=guides.geometry.attributes.position;
    let k=0;
    function imprint(n) {
      delta.copy(support[n]).addScaledVector(normals[n],.09).sub(mesh.position);
      attr.setXYZ(k++,delta.x,delta.y,delta.z);
    }
    for(let i=0;i<stitches.length;i++) {
      const n=stitches[i];
      imprint(n);
      delta.fromBufferAttribute(pos,n).addScaledVector(normals[n],.04);
      attr.setXYZ(k++,delta.x,delta.y,delta.z);
      if(i) {imprint(stitches[i-1]);imprint(n);}
    }
    attr.needsUpdate=true;
  }
  function explode(enabled){
    if(enabled && !guides) {
      const g=new BufferGeometry(), material=new LineBasicMaterial({color:0x43d5d5,transparent:true,opacity:.9,depthWrite:false});
      g.setAttribute("position",new BufferAttribute(new Float32Array((stitches.length*4-2)*3),3).setUsage(DynamicDrawUsage));
      guides=new LineSegments(g,material);guides.name="Correspondances de montage de la poche";
      guides.frustumCulled=false;guides.userData.assemblyGuide=true;mesh.add(guides);
    }
    if(guides)guides.visible=enabled;
    if(enabled)updateGuides();
    else mesh.position.set(0,0,0);
  }
  const lines=[];
  function rail(nodes,material,name) {
    const g=new BufferGeometry(), linePos=new BufferAttribute(new Float32Array(nodes.length*3),3).setUsage(DynamicDrawUsage);
    let travel=0;
    g.setAttribute("position",linePos);
    g.setAttribute("lineDistance",new BufferAttribute(Float32Array.from(nodes,(n,i)=>i ? travel+=points[n].distanceTo(points[nodes[i-1]]) : 0),1));
    const line=new Line(g,material); line.name=name; line.frustumCulled=false; mesh.add(line);
    lines.push({g,pos:linePos,nodes});
  }
  rail(opening,edge,"Entrée libre"); rail(stitches,thread,"Couture des côtés et du fond");
  const liningDepth=mark.depth ?? 2;
  const turnback=foldedEdge(geo,{type:"hem",depth:liningDepth,paths:[{role:"fold",points:[[0,0],[width,0]]}],
    returnEdge:[[0,liningDepth],[width,liningDepth]]},paperSampler(geo),fabric,edge,thread);
  mesh.add(turnback.mesh);
  function distances(constraints,strength){
    for(const [u,v,rest] of constraints) {
      const freeU=sewn.has(u) ? 0 : 1, freeV=sewn.has(v) ? 0 : 1;
      if(!(freeU+freeV)) continue;
      delta.subVectors(current[v],current[u]);
      const run=delta.length();
      if(run<1e-6)continue;
      delta.multiplyScalar(strength*(1-rest/run)/(freeU+freeV));
      if(freeU)current[u].add(delta);
      if(freeV)current[v].sub(delta);
    }
  }
  const thickness=.17;
  // A free particle may slide tangentially. The surface below its new
  // position can be higher than the original contact plane on a bust or fold.
  function resolveContact(i,offset,out) {
    const along=offset.dot(faceNormal);
    out.copy(contact).add(offset);
    if(offset.lengthSq()-along*along<.01) {
      if(along<thickness)out.addScaledVector(faceNormal,thickness-along);
      return;
    }
    const [ia,ib,ic]=anchors[i].ids,{position,normal,uv}=surface.attributes;
    triA.fromBufferAttribute(position,ia);
    u.fromBufferAttribute(position,ib).sub(triA); v.fromBufferAttribute(position,ic).sub(triA);
    const uu=u.lengthSq(),vv=v.lengthSq(),uvDot=u.dot(v),det=uu*vv-uvDot*uvDot;
    if(det<1e-8)return;
    const ou=offset.dot(u),ov=offset.dot(v);
    const du=(ou*vv-ov*uvDot)/det, dv=(ov*uu-ou*uvDot)/det;
    const point=display.paper[i], s=uv.getX(ia),t=uv.getY(ia);
    const slipped=materialPoint([
      point.x+12*(du*(uv.getX(ib)-s)+dv*(uv.getX(ic)-s)),
      point.y-12*(du*(uv.getY(ib)-t)+dv*(uv.getY(ic)-t))
    ]);
    sampleAttribute(position,slipped,probe);
    sampleAttribute(normal,slipped,probeNormal).normalize();
    const clearance=delta.subVectors(out,probe).dot(probeNormal);
    if(clearance<thickness)out.addScaledVector(probeNormal,thickness-clearance);
  }
  function relax(){
    for(let i=0;i<current.length;i++){
      if(sewn.has(i)) continue;
      const p=current[i];
      delta.subVectors(p,previous[i]).multiplyScalar(.89);
      previous[i].copy(p); p.add(delta); p.y-=981/3600;
    }
    for(let pass=0;pass<6;pass++){
      distances(lengths,.88); distances(bends,.16);
      for(let i=0;i<current.length;i++){
        if(sewn.has(i))continue;
        const clearance=delta.subVectors(current[i],support[i]).dot(normals[i]);
        if(clearance<thickness)current[i].addScaledVector(normals[i],thickness-clearance);
      }
    }
  }
  let initialized=false, oriented=false;
  function update(steps) {
    const {position,normal}=surface.attributes;
    for(let i=0;i<points.length;i++){
      sampleAttribute(position,anchors[i],support[i]);
      sampleAttribute(normal,anchors[i],normals[i]).normalize();
      if(!initialized || steps===0 || sewn.has(i)){
        // Superimpose the pocket first, with enough separation to resolve the
        // free lip and its turned-back facing before gravity is applied.
        const [x,y]=locals[i], bow=sewn.has(i) ? 0 : Math.min(.7,width*.05)*Math.sin(Math.PI*x/width)*Math.exp(-y/3);
        current[i].copy(support[i]).addScaledVector(normals[i],thickness+bow);
        previous[i].copy(current[i]);
      }
    }
    initialized=true;
    for(let t=0;t<(steps ?? 0)*2;t++)relax();
    for(let i=0;i<display.paper.length;i++){
      const offset=offsets[i];
      if(i<current.length) {
        offset.subVectors(current[i],support[i]);
        contact.copy(support[i]);faceNormal.copy(normals[i]);
      } else {
        const [a,b]=display.parents[i-points.length];
        offset.copy(offsets[a]).lerp(offsets[b],.5);
        sampleAttribute(position,anchors[i],contact);
        sampleAttribute(normal,anchors[i],faceNormal).normalize();
      }
      resolveContact(i,offset,probePosition);
      probePosition.toArray(pos.array,i*3);
    }
    pos.needsUpdate=true; geo.computeVertexNormals();
    if(!oriented) {
      // The paper's handedness can change after a mirror or a rear placement.
      if(delta.fromBufferAttribute(geo.attributes.normal,0).dot(normals[0])<0) {
        geo.setIndex(display.indices);geo.computeVertexNormals();
      }
      oriented=true;
    }
    for(const line of lines){
      line.nodes.forEach((n,j)=>{delta.fromBufferAttribute(pos,n).addScaledVector(normals[n],.035);delta.toArray(line.pos.array,j*3);});
      line.pos.needsUpdate=true;
    }
    turnback.update();
    updateGuides();
  }
  return {mesh,update,explode,dispose(){
    geo.dispose();for(const line of lines)line.g.dispose();turnback.dispose();
    if(guides){guides.geometry.dispose();guides.material.dispose();}
  }};
}
