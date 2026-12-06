import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, Line,
  LineBasicMaterial, LineDashedMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, ShapeUtils, TorusGeometry, Vector2, Vector3 } from "three";
import { paperSampler, sampleAttribute } from "./studio-paper-anchor.js";
import { foldedEdge } from "./studio-folded-edge.js";
import { patchPocket } from "./studio-patch-pocket.js";
import { zipperPosition } from "./studio-closure-state.js";

const between=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function sampled(path,step=1.6) {
  const out=[path[0]];
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],n=Math.max(1,Math.ceil(distance(a,b)/step));
    for(let k=1;k<=n;k++) out.push(between(a,b,k/n));
  }
  return out;
}

// Finishing details use material coordinates. Their anchors continue to follow the cloth after draping.
export function finishSurface(surface, marks) {
  const group=new Group(), bindings=[], buttons=[], sliders=[], cache=new Map(), covers=new Map(), sewn=[];
  const bind=paperSampler(surface), n=new Vector3(), p=new Vector3(), axis=new Vector3(0,1,0);
  const thread=new LineDashedMaterial({color:0x806344,dashSize:.28,gapSize:.17});
  const edge=new LineBasicMaterial({color:0x514638});
  const metal=new LineBasicMaterial({color:0xb39c71});
  const hardware=new MeshStandardMaterial({color:0x655346,roughness:.38});
  const holes=new MeshStandardMaterial({color:0x241d19,roughness:.9});
  const disk=new CylinderGeometry(.5,.53,.14,24), hole=new CylinderGeometry(.052,.052,.006,8);
  const runnerMaterial=new MeshStandardMaterial({color:0xbba581,metalness:.50,roughness:.36});
  const runnerBody=new BoxGeometry(.64,.86,.21), pull=new TorusGeometry(.24,.065,6,14);
  function runner(id,tape) {
    const object=new Group(), ring=new Mesh(pull,runnerMaterial);
    ring.scale.set(.74,1.55,1);ring.position.set(0,-.55,.14);
    object.add(new Mesh(runnerBody,runnerMaterial),ring);
    object.userData.finishPart=true;group.add(object);
    const stations=[0];
    for(let i=1;i<tape.length;i++) stations.push(stations[i-1]+distance(tape[i-1],tape[i]));
    sliders.push({id,object,fraction:1,anchors:tape.map(pt=>anchor(pt)),stations});
  }
  function anchor(xy,extend) {
    const key=xy.join()+"/"+Boolean(extend);
    if (!cache.has(key)) cache.set(key,bind(xy,extend));
    return cache.get(key);
  }
  function geometry(points,height,extend=false) {
    const g=new BufferGeometry(), attr=new BufferAttribute(new Float32Array(points.length*3),3).setUsage(DynamicDrawUsage);
    g.setAttribute("position",attr);
    bindings.push({g,attr,anchors:points.map(pt=>anchor(pt,extend)),height});
    return g;
  }
  function stroke(path,material,height,extend) {
    if(path.length<2)return;
    const points=sampled(path), g=geometry(points,height,extend);
    if(material===thread) {
      let d=0;
      g.setAttribute("lineDistance",new BufferAttribute(Float32Array.from(points,(pt,i)=>i ? d+=distance(pt,points[i-1]) : 0),1));
    }
    const l=new Line(g,material);l.frustumCulled=false;group.add(l);
  }
  function flyLayer({outline,cutId,name}) {
    if(outline.length<3)return;
    const pts=outline.slice();
    if(distance(pts[0],pts.at(-1))<.001)pts.pop();
    const triangles=ShapeUtils.triangulateShape(pts.map(([x,y])=>new Vector2(x,y)),[]);
    const faces=[];
    function split(a,b,c,depth) {
      if(depth<6 && Math.max(distance(a,b),distance(b,c),distance(c,a))>3){
        const ab=between(a,b,.5),bc=between(b,c,.5),ca=between(c,a,.5);
        split(a,ab,ca,depth+1);split(ab,b,bc,depth+1);split(ca,bc,c,depth+1);split(ab,bc,ca,depth+1);
      }else faces.push(a,b,c);
    }
    for(const [a,b,c] of triangles) split(pts[a],pts[b],pts[c],0);
    if(!faces.length)return;
    const g=geometry(faces,-.20,true);
    g.setAttribute("uv",new BufferAttribute(new Float32Array(faces.flatMap(([x,y])=>[x/12,-y/12])),2));
    g.setAttribute("uv1",new BufferAttribute(new Float32Array(faces.flatMap(([x,y])=>[x,-y])),2));
    const material=new MeshStandardMaterial({side:DoubleSide,roughness:.86,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
    covers.set(cutId,material);
    const mesh=new Mesh(g,material);mesh.name=name;mesh.frustumCulled=false;mesh.userData.finishPart=true;group.add(mesh);
  }
  function button(center,diameter) {
    const b=new Group(),cap=new Mesh(disk,hardware);b.add(cap);b.scale.setScalar(diameter);
    for(const x of [-.135,.135])for(const z of [-.135,.135]) {
      const pin=new Mesh(hole,holes);pin.position.set(x,.072,z);b.add(pin);
    }
    b.userData.finishPart=true;group.add(b);
    buttons.push({b,anchor:anchor(center),height:.10+diameter*.07});
  }
  for(const mark of marks) {
    if(mark.type==="lining")continue;
    const paths=mark.paths??[], path=role=>paths.find(p=>p.role===role)?.points;
    if(mark.type==="button") {
      for(const pt of mark.centers ?? (mark.center ? [mark.center] : [])) button(pt,mark.diameter ?? 1.6);
      continue;
    }
    if(["hem","pocket","collar"].includes(mark.type)) {
      const cloth=new MeshStandardMaterial({side:DoubleSide,roughness:.88});
      const create=mark.type==="pocket" ? patchPocket : foldedEdge;
      const assembly=create(surface,mark,anchor,cloth,edge,thread,bind);
      if(assembly){
        covers.set(mark.cutId ?? mark.id,cloth); sewn.push(assembly); group.add(assembly.mesh);
        if(mark.type==="hem" && path("stitch"))stroke(path("stitch"),thread,.035);
        continue;
      }
      cloth.dispose();
    }
    if(mark.type==="fly" && mark.layer)flyLayer(mark.layer);
    for(const {role,points} of paths) {
      if(!points?.length)continue;
      stroke(points,role==="stitch" ? thread : role==="zipper" ? metal : edge,
        mark.type==="pocket" || mark.type==="collar" ? .22 : .095,mark.type==="collar");
      if(role==="zipper" && points.length>=2) {
        const tape=sampled(points,.52), teeth=[];
        for(let i=1;i<tape.length;i++) {
          const a=tape[i-1],b=tape[i],d=distance(a,b);
          if(d<.05)continue;
          const nx=(b[1]-a[1])*.18/d,ny=(a[0]-b[0])*.18/d;
          teeth.push([b[0]-nx,b[1]-ny],[b[0]+nx,b[1]+ny]);
        }
        if(teeth.length){
          const teethMesh=new LineSegments(geometry(teeth,.15),metal);
          teethMesh.frustumCulled=false;group.add(teethMesh);
          if(mark.type==="fly" && !mark.id.includes(":"))runner(mark.id,tape);
        }
      }
    }
  }
  function read(a,h) {
    sampleAttribute(surface.attributes.normal,a,n).normalize();
    return sampleAttribute(surface.attributes.position,a,p).addScaledVector(n,h);
  }
  const along=new Vector3(),across=new Vector3(),normal=new Vector3(),basis=new Matrix4();
  function updateRunners(){
    for(const slider of sliders) {
      const {object,stations,anchors}=slider, distanceOnTape=(1-slider.fraction)*stations.at(-1);
      let end=1;
      while(end<stations.length-1 && stations[end]<distanceOnTape)end++;
      const span=stations[end]-stations[end-1], ratio=span ? (distanceOnTape-stations[end-1])/span : 0;
      object.position.copy(read(anchors[end-1],.27));normal.copy(n);
      along.copy(read(anchors[end],.27)).sub(object.position);
      object.position.addScaledVector(along,ratio);
      normal.lerp(n,ratio).normalize();
      along.projectOnPlane(normal).normalize();
      if(along.lengthSq()<.5)continue;
      across.crossVectors(along,normal).normalize();
      object.quaternion.setFromRotationMatrix(basis.makeBasis(across,along,normal));
    }
  }
  function fasten(finishes){
    for(const slider of sliders)slider.fraction=zipperPosition(finishes?.find(f=>f.id===slider.id));
    updateRunners();
  }
  function update(steps){
    for (const assembly of sewn) assembly.update(steps);
    for(const {g,attr,anchors,height} of bindings) {
      anchors.forEach((a,i)=>{read(a,height);attr.setXYZ(i,p.x,p.y,p.z);});
      attr.needsUpdate=true;
      if(g.hasAttribute("uv"))g.computeVertexNormals();
    }
    updateRunners();
    for(const {b,anchor:a,height} of buttons){b.position.copy(read(a,height));b.quaternion.setFromUnitVectors(axis,n);}
  }
  function dispose(){
    for (const assembly of sewn) assembly.dispose();
    for(const {g} of bindings)g.dispose();
    for(const material of covers.values()){material.map?.dispose();material.dispose();}
    for(const resource of [thread,edge,metal,hardware,holes,disk,hole,runnerMaterial,runnerBody,pull])resource.dispose();
  }
  update();
  return {group,update,covers,fasten,dispose};
}
