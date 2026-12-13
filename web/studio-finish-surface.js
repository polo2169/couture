import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Line,
  LineBasicMaterial, LineDashedMaterial, Matrix4, Mesh, MeshStandardMaterial, ShapeUtils, Vector2, Vector3 } from "three";
import { paperSampler, sampleAttribute } from "./studio-paper-anchor.js";
import { foldedEdge } from "./studio-folded-edge.js";
import { patchPocket } from "./studio-patch-pocket.js";
import { buttonFastened, zipperPosition } from "./studio-closure-state.js";
import { classicButtonColor } from "./studio-finish-types.js";
import { sleeveCuff } from "./studio-cuff.js";
import { stitchTrack } from "./studio-thread.js";
import { buttonFinish, sewingButton, zipperSlider, zipperTeeth } from "./studio-hardware-geometry.js";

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
export function finishSurface(surface, marks, pieceId, collider) {
  const group=new Group(), bindings=[], buttons=[], sliders=[], cache=new Map(), covers=new Map(), sewn=[];
  const pockets=new Map();
  const pickables=[], savedMaterials=new Map(), stitchMaterials=[], selectedStitches=new Map();
  const selectedCloth=new MeshStandardMaterial({color:0xffdd76,side:DoubleSide,roughness:.82});
  const selectedLine=new LineBasicMaterial({color:0xefad19});
  const bind=paperSampler(surface), n=new Vector3(), p=new Vector3(), axis=new Vector3(0,1,0);
  const thread=new LineDashedMaterial({color:0x806344,dashSize:.28,gapSize:.17});
  const edge=new LineBasicMaterial({color:0x514638});
  const tapeMaterial=new MeshStandardMaterial({color:0x57534c,roughness:.92,side:DoubleSide});
  const buttonMaterials=new Map(), selectedHardware=new Map();
  const buttonShapes=new Map();
  const threads=new Map();
  function threadFor(color){
    if(!threads.has(color))threads.set(color,new MeshStandardMaterial({color:color ?? 0x806344,side:DoubleSide,roughness:.79}));
    return threads.get(color);
  }
  const embroidery=new MeshStandardMaterial({color:0xb5a98e,roughness:.84,side:DoubleSide});
  const slit=new MeshStandardMaterial({color:0x322d29,roughness:.97,side:DoubleSide});
  const teethMetal=new MeshStandardMaterial({color:0xc2b7a3,metalness:.38,roughness:.35,flatShading:true,side:DoubleSide});
  const runnerMaterial=new MeshStandardMaterial({color:0xbba581,metalness:.50,roughness:.36});
  let sliderShape;
  function runner(id,tape) {
    sliderShape ??= zipperSlider();
    const object=new Group();
    object.add(new Mesh(sliderShape.body,runnerMaterial),new Mesh(sliderShape.pull,runnerMaterial));
    object.name="Curseur de fermeture";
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
  function geometry(points,height,extend=false,target) {
    const g=new BufferGeometry(), attr=new BufferAttribute(new Float32Array(points.length*3),3).setUsage(DynamicDrawUsage);
    g.setAttribute("position",attr);
    const at=target?.bind ?? anchor;
    bindings.push({g,attr,anchors:points.map(pt=>at(pt,extend)),height,support:target?.mesh.geometry});
    return g;
  }
  function stroke(path,material,height,extend) {
    if(path.length<2)return;
    const points=sampled(path), g=geometry(points,height,extend);
    if(material.isLineDashedMaterial) {
      let d=0;
      g.setAttribute("lineDistance",new BufferAttribute(Float32Array.from(points,(pt,i)=>i ? d+=distance(pt,points[i-1]) : 0),1));
    }
    const l=new Line(g,material);l.frustumCulled=false;group.add(l);
  }
  function surfaceStitches(path,pitch,color,target) {
    const at=target?.bind ?? anchor, support=target?.mesh.geometry;
    const points=sampled(path,target ? .16 : .45), anchors=points.map(pt=>at(pt)), distances=[0];
    for(let i=1;i<points.length;i++)distances.push(distances[i-1]+distance(points[i-1],points[i]));
    const track=stitchTrack(distances,pitch ?? .3,threadFor(color),(i,j,t,point,normal)=>{
      point.copy(read(anchors[i],0,support));normal.copy(n);
      point.lerp(read(anchors[j],0,support),t);normal.lerp(n,t).normalize();
    });
    if(track){(target?.mesh ?? group).add(track.mesh);sewn.push(track);}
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
  function zipperTape(chain,inside) {
    if(!chain || chain.length<2 || inside?.length!==chain.length)return;
    const strip=[chain[0],inside[0]], triangles=[];
    for(let i=1;i<chain.length;i++){
      const count=Math.max(1,Math.ceil(distance(chain[i-1],chain[i])/1.5));
      for(let j=1;j<=count;j++){
        const k=strip.length;
        strip.push(between(chain[i-1],chain[i],j/count),between(inside[i-1],inside[i],j/count));
        triangles.push(k-2,k-1,k,k,k-1,k+1);
      }
    }
    const g=geometry(strip,.055);
    g.setIndex(triangles);g.computeVertexNormals();
    const mesh=new Mesh(g,tapeMaterial);
    mesh.name="Ruban de fermeture";mesh.frustumCulled=false;mesh.userData.finishPart=true;group.add(mesh);
  }
  function buttonhole(points,target){
    if(!points || points.length<2)return;
    const [a,b]=[points[0],points.at(-1)], span=distance(a,b);
    if(!span)return;
    const ux=(b[0]-a[0])/span,uy=(b[1]-a[1])/span;
    const xy=(u,v)=>[a[0]+u*ux-v*uy,a[1]+u*uy+v*ux];
    const count=Math.max(2,Math.ceil(span/.16));
    const stations=[-.055,0,...Array.from({length:count},(_,i)=>(i+1)*span/count),span+.055];
    const width=Math.min(.14,span*.18), rail=[-1,-.60,-.18,.18,.60,1];
    const locations=[], heights=[], cloth=[], opening=[];
    for(let i=0;i<stations.length;i++){
      const end=i===0 || i===stations.length-1, bar=end || i===1 || i===stations.length-2;
      for(let j=0;j<rail.length;j++){
        locations.push(xy(stations[i],rail[j]*width*(bar?1.12:1)));
        heights.push(end ? .032 : bar ? .081 : [.025,.082,.061,.061,.082,.025][j]);
        if(!i || !j)continue;
        const k=i*rail.length+j;
        const indices=j===3 && i>1 && i<stations.length-1 ? opening : cloth;
        indices.push(k-7,k-6,k,k-7,k,k-1);
      }
    }
    const g=geometry(locations,heights,false,target);g.setIndex([...cloth,...opening]);
    g.addGroup(0,cloth.length,0);g.addGroup(cloth.length,opening.length,1);g.computeVertexNormals();
    const mesh=new Mesh(g,[embroidery,slit]);mesh.name="Boutonnière brodée";mesh.frustumCulled=false;
    mesh.userData.finishPart=true;(target?.mesh ?? group).add(mesh);
  }
  function buttonMesh(mark) {
    const diameter=mark.diameter ?? 1.6, color=mark.color ?? classicButtonColor;
    const finish=color+mark.buttonMaterial, thickness=mark.thickness ?? diameter*.135;
    if(!buttonMaterials.has(finish))buttonMaterials.set(finish,buttonFinish(color,mark.buttonMaterial));
    const count=mark.holes===2 ? 2 : 4, key=count+":"+(mark.sewing ?? "parallel");
    if(!buttonShapes.has(key))buttonShapes.set(key,sewingButton(count,mark.sewing));
    const shape=buttonShapes.get(key), b=new Group(),cap=new Mesh(shape.shell,buttonMaterials.get(finish));
    cap.userData.buttonCap=true;b.add(cap);b.scale.set(diameter,thickness/.135,diameter);
    cap.name="Bouton à "+count+" trous";
    const stitched=new Mesh(shape.thread,threadFor(mark.threadColor ?? "#e4ddca"));stitched.name="Fil du bouton";stitched.userData.buttonThread=true;b.add(stitched);
    b.userData.finishPart=true;
    return {b,height:.075+thickness/3};
  }
  function button(center,mark) {
    const {b,height}=buttonMesh(mark);
    group.add(b);
    buttons.push({id:mark.id,b,anchor:anchor(center),direction:mark.axis && anchor(mark.axis),height});
  }
  function build(mark) {
    if(mark.type==="lining")return;
    const paths=mark.paths??[], path=role=>paths.find(p=>p.role===role)?.points;
    if(mark.type==="button") {
      for(const pt of mark.centers ?? (mark.center ? [mark.center] : [])) button(pt,mark);
      return;
    }
    if(mark.type==="buttonhole"){buttonhole(path("slit"));return;}
    if(["hem","pocket","collar","cuff"].includes(mark.type)) {
      // Separate front runs of a full collar use the same material for each
      // physical cut, including after selection and changes in the fabric dock.
      const cutId=mark.cutId ?? mark.id, existing=covers.get(cutId);
      const cloth=existing ?? new MeshStandardMaterial({side:DoubleSide,roughness:.88,polygonOffset:true,polygonOffsetFactor:.5,polygonOffsetUnits:1});
      const assembly=mark.type==="pocket" ? patchPocket(surface,mark,anchor,cloth,edge,thread,bind)
        : mark.type==="cuff" ? sleeveCuff(surface,mark,anchor,cloth,threadFor(mark.threadColor),collider,mark.button && buttonMesh(mark.button))
        : foldedEdge(surface,mark,anchor,cloth,edge,thread,covers.get(mark.standCutId),collider,threadFor(mark.threadColor));
      if(assembly){
        covers.set(cutId,cloth); sewn.push(assembly); group.add(assembly.mesh);
        // The tab and the sleeve have distinct UVs. Bind the embroidered
        // slit and perimeter to the folded band after its geometry updates.
        if(mark.type==="cuff" && mark.button){
          const target={mesh:assembly.mesh,bind:paperSampler(assembly.mesh.geometry)};
          buttonhole(mark.slit,target);
          for(const path of mark.cuffStitches ?? [])surfaceStitches(path,mark.stitchLength,mark.threadColor,target);
        }
        if(assembly.standMaterial)covers.set(mark.standCutId,assembly.standMaterial);
        if(assembly.explode)pockets.set(mark.id,assembly);
        if(mark.type==="hem" && mark.style!=="turnup"){
          for(const {role,points} of paths)if(role==="stitch")surfaceStitches(points,mark.stitchLength,mark.threadColor);
        }
        return;
      }
      if(!existing)cloth.dispose();
    }
    if(mark.type==="fly" && mark.layer)flyLayer(mark.layer);
    if(mark.type==="zipper")zipperTape(path("zipper"),path("stitch"));
    let stitch=thread;
    if(mark.type==="topstitch"){
      const length=mark.spacing ?? .3;
      stitch=new LineDashedMaterial({color:mark.color ?? 0x806344,dashSize:length*.72,gapSize:length*.28});
      stitchMaterials.push(stitch);
    }
    for(const {role,points} of paths) {
      if(!points?.length)continue;
      if(role==="zipper" && points.length>=2) {
        const mate=mark.id.includes(":");
        const teeth=zipperTeeth(surface,points,mark.type==="zipper" ? path("stitch") : null,mate,anchor,teethMetal);
        if(teeth){group.add(teeth.mesh);sewn.push(teeth);}
        if(!mate)runner(mark.id,sampled(points,1.3));
      }else{
        stroke(points,role==="stitch" ? stitch : edge,mark.type==="pocket" || mark.type==="collar" ? .22 : .095,mark.type==="collar");
        if(mark.type==="topstitch" && role==="stitch")surfaceStitches(points,mark.spacing,mark.color);
      }
    }
  }
  for(const mark of marks){
    const first=group.children.length;
    build(mark);
    for(const part of group.children.slice(first)) part.traverse(object=>{
      if(!object.isMesh && !object.isLine)return;
      Object.assign(object.userData,{pieceId,finishId:mark.id});
      if(object.isMesh){
        object.receiveShadow=true;
        object.castShadow=object.name!=="Points de surpiqûre";
      }
      pickables.push(object);
    });
  }
  function highlightedHardware(material){
    if(!selectedHardware.has(material)){
      const selected=material.clone();
      selected.emissive.setHex(0xffcc66);selected.emissiveIntensity=.20;
      selectedHardware.set(material,selected);
    }
    return selectedHardware.get(material);
  }
  function select(ids) {
    for(const [object,material] of savedMaterials)object.material=material;
    savedMaterials.clear();
    if(!ids?.size)return;
    for(const object of pickables){
      if(!ids.has(object.userData.finishId) || object.userData.buttonThread)continue;
      const original=object.material;
      let ink=object.isLine ? selectedLine : selectedCloth;
      if(object.userData.buttonCap || original===teethMetal || original===runnerMaterial || original===tapeMaterial){
        ink=highlightedHardware(original);
      }else if(original.isLineDashedMaterial){
        if(!selectedStitches.has(original)){
          const dash=original.clone();
          if(!stitchMaterials.includes(original))dash.color.copy(selectedLine.color);
          else dash.color.lerp(selectedLine.color,.12);
          selectedStitches.set(original,dash);
        }
        ink=selectedStitches.get(original);
      }
      savedMaterials.set(object,original);
      object.material=Array.isArray(original) ? original.map(m=>m===slit ? m : m===embroidery ? highlightedHardware(m) : ink) : ink;
    }
  }
  function read(a,h,support=surface) {
    sampleAttribute(support.attributes.normal,a,n).normalize();
    return sampleAttribute(support.attributes.position,a,p).addScaledVector(n,h);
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
    for(const entry of buttons)if(entry.hole){
      entry.closed=buttonFastened(finishes?.find(f=>f.id===entry.id) ?? entry.link,entry.index);
    }
    updateRunners();
  }
  function bindButtonholes(link,mate){
    buttons.filter(entry=>entry.id===link.id).forEach((entry,index)=>{
      if(!link.targetPoints[index])return;
      entry.link=link;entry.index=index;
      entry.hole=mate.fabricPoint(link.targetPoints[index]);
      entry.closed=buttonFastened(link,index);
    });
  }
  function fabricPoint(xy){
    const a=anchor(xy);
    return (position,facing)=>{
      sampleAttribute(surface.attributes.position,a,position);
      sampleAttribute(surface.attributes.normal,a,facing).normalize();
    };
  }
  const holeCenter=new Vector3(),holeNormal=new Vector3();
  function updateButtons(){
    for(const {b,anchor:a,direction,height,hole,closed} of buttons){
      read(a,0);
      if(hole && closed){
        hole(holeCenter,holeNormal);
        // The shank stays sewn to its panel. Once the plackets meet, the head
        // sits on the embroidered face of the other panel.
        if(p.distanceToSquared(holeCenter)<(b.scale.x*.5)**2 && holeNormal.lengthSq()>.5){
          p.copy(holeCenter);n.copy(holeNormal);
        }
      }
      b.position.copy(p).addScaledVector(n,height);b.quaternion.setFromUnitVectors(axis,n);
      if(direction){
        sampleAttribute(surface.attributes.position,a,along);
        sampleAttribute(surface.attributes.position,direction,across).sub(along).projectOnPlane(n).normalize();
        if(across.lengthSq()>.5)b.quaternion.setFromRotationMatrix(basis.makeBasis(across,n,along.crossVectors(across,n)));
      }
    }
  }
  function explode(id){
    for(const [key,pocket] of pockets)pocket.explode(key===id);
  }
  function update(steps,deferButtons=false){
    for (const assembly of sewn) assembly.update(steps);
    for(const {g,attr,anchors,height,support} of bindings) {
      const varying=Array.isArray(height);
      anchors.forEach((a,i)=>{read(a,varying ? height[i] : height,support);attr.setXYZ(i,p.x,p.y,p.z);});
      attr.needsUpdate=true;
      if(g.hasAttribute("uv") || g.hasAttribute("normal"))g.computeVertexNormals();
    }
    updateRunners();
    if(!deferButtons)updateButtons();
  }
  function dispose(){
    for (const assembly of sewn) assembly.dispose();
    for(const {g} of bindings)g.dispose();
    for(const material of covers.values()){material.map?.dispose();material.dispose();}
    for(const shape of buttonShapes.values()){shape.shell.dispose();shape.thread.dispose();}
    sliderShape?.body.dispose();sliderShape?.pull.dispose();
    for(const material of buttonMaterials.values())material.map?.dispose();
    for(const resource of [thread,edge,slit,embroidery,...threads.values(),teethMetal,tapeMaterial,...buttonMaterials.values(),...selectedHardware.values(),runnerMaterial,
      selectedCloth,selectedLine,...stitchMaterials,...selectedStitches.values()])resource.dispose();
  }
  update();
  function threadColor(color){
    embroidery.color.set(color).multiplyScalar(.77);
    selectedHardware.get(embroidery)?.color.copy(embroidery.color);
    thread.color.set(color).multiplyScalar(.55);
    threads.get(undefined)?.color.set(color).multiplyScalar(.57);
  }
  return {group,update,covers,fasten,select,pickables,explode,dispose,threadColor,bindButtonholes,fabricPoint,updateButtons,
    collarJoins:sewn.flatMap(a=>a.collarJoins ?? [])};
}
