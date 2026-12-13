import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Matrix4,
  Mesh, MeshStandardMaterial, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { sampleAttribute } from "./studio-paper-anchor.js";
import { zipperSlider, zipperTeeth } from "./studio-hardware-geometry.js";
import { zipperPosition } from "./studio-closure-state.js";
import { weave } from "./scene-textile.js";

const lerp=(a,b,t)=>a.map((v,j)=>v+(b[j]-v)*t);

// A tape carries its own stops, cord and teeth. Only the owner carries
// a slider. All hardware follows the paper distance, even on a curved zip.
export function mountZipper(surface,mark,bind,group) {
  const path=role=>mark.paths.find(p=>p.role===role)?.points;
  const chain=path("zipper"), inside=mark.tapeEdge ?? (mark.type==="zipper" && path("stitch"));
  if(!chain || chain.length<2)return;
  const mate=mark.id.includes(":"), hidden=mark.zipStyle==="invisible";
  const hasTape=inside?.length===chain.length;
  const size=(mark.chainWidth ?? .5)/.5, lift=.145+.125*size;
  const metal=!mark.zipStyle || mark.zipStyle==="metal";
  const parts=[], materials=[];
  function material(color,props) {
    const m=new MeshStandardMaterial({color,side:DoubleSide,...props});
    materials.push(m);
    return m;
  }
  function add(object,name,parent=group){
    object.name=name;
    object.frustumCulled=false;
    object.userData.finishPart=true;
    object.userData.zipPart=true;
    parent.add(object);
    parts.push(object);
    return object;
  }
  const hardware=material(mark.sliderColor ?? "#c6b392",{metalness:.47,roughness:.28});
  const finish=material(mark.teethColor ?? "#c6b392",{metalness:metal ? .45 : .02,roughness:metal ? .3 : .58,flatShading:true});
  const teeth=zipperTeeth(surface,chain,inside,mate,bind,finish,mark);
  if(!teeth){materials.forEach(m=>m.dispose());return;}
  add(teeth.mesh,"Dents de la glissière");
  // Sample across the width too. Interpolating only the two edges
  // would cut through the middle of a fold in the garment.
  const section=[[0,.065],[.14,.075],[.22,.117],[.30,.092],[.38,.064],[.55,.063],[.72,.060],[.88,.055],[1,.035]];
  const stations=[];
  let length=0;
  function station(i,t,at){
    const a=lerp(chain[i-1],chain[i],t),b=hasTape && lerp(inside[i-1],inside[i],t);
    const cross=b && section.map(([u])=>bind(lerp(a,b,u)));
    stations.push({at,anchor:bind(a),cross,center:new Vector3(),normal:new Vector3(),inward:new Vector3()});
  }
  station(1,0,0);
  for(let i=1;i<chain.length;i++){
    const a=chain[i-1], b=chain[i], span=Math.hypot(a[0]-b[0],a[1]-b[1]);
    if(!span)continue;
    const n=Math.max(1,Math.ceil(span/.25));
    for(let j=1;j<=n;j++)station(i,j/n,length+span*j/n);
    length+=span;
  }
  let tape,positions;
  if(hasTape){
    const fabric=material(mark.tapeColor ?? "#414956",{roughness:.89});
    if(typeof document!=="undefined"){
      fabric.map=weave("twill");fabric.map.repeat.set(1,1);
    }
    const geometry=new BufferGeometry(),indices=[],uv=[];
    const stride=section.length;
    positions=new BufferAttribute(new Float32Array(stride*stations.length*3),3).setUsage(DynamicDrawUsage);
    for(let i=0;i<stations.length;i++)for(let j=0;j<stride;j++){
      uv.push(section[j][0]*(mark.tapeWidth ?? 1)/2,stations[i].at/2);
      if(!i || !j)continue;
      const k=i*stride+j;
      indices.push(k-stride-1,k-stride,k,k-stride-1,k,k-1);
    }
    geometry.setAttribute("position",positions);geometry.setIndex(indices);
    geometry.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));
    tape=add(new Mesh(geometry,fabric),"Ruban de fermeture");
  }
  const runner=mate ? null : new Group();
  if(runner){
    runner.name="Curseur de fermeture";runner.userData.finishPart=true;group.add(runner);
    const scale=.45+size*.55;
    runner.scale.set(scale,scale,scale);
    const shape=zipperSlider(mark.zipPull);
    for(const [key,name] of [["body","Corps du curseur"],["pull","Tirette"],["bridge","Pont du curseur"]]){
      const part=add(new Mesh(shape[key],hardware),name,runner);
      part.userData.zipRunner=true;
    }
  }
  const bottomBox=mark.separable && !mate;
  const stop=(name,w,h)=>add(new Mesh(new RoundedBoxGeometry(w*size,h*size,.16*size,2,.038*size),hardware),name);
  const top=stop("Arrêt supérieur",.20,.29);
  const base=stop(mark.separable ? mate ? "Manchon du zip" : "Boîtier du zip" : "Arrêt inférieur",
    bottomBox ? .34 : .21,mark.separable ? .64 : .31);
  let fraction=zipperPosition(mark);
  const axis=new Vector3(),normal=new Vector3(),across=new Vector3(),basis=new Matrix4(),p=new Vector3();
  function place(object,at,lift,side=0){
    let i=1;
    while(i<stations.length-1 && stations[i].at<at)i++;
    const a=stations[i-1],b=stations[i], t=(at-a.at)/(b.at-a.at);
    normal.lerpVectors(a.normal,b.normal,t).normalize();
    axis.subVectors(b.center,a.center).projectOnPlane(normal).normalize();
    across.crossVectors(axis,normal).normalize();
    object.position.lerpVectors(a.center,b.center,t).addScaledVector(normal,lift);
    if(side)object.position.addScaledVector(p.lerpVectors(a.inward,b.inward,t).normalize(),side);
    if(across.lengthSq()>.5)object.quaternion.setFromRotationMatrix(basis.makeBasis(across,axis,normal));
  }
  function fasten(finish){
    fraction=zipperPosition(finish ?? mark);
    if(!runner)return;
    place(runner,(1-fraction)*length,lift);
    // Keep the slider housing inside the two end stops at full travel.
    const pad=Math.min(.48*runner.scale.x,length*.25), d=(1-fraction)*length;
    const offset=(Math.max(pad,Math.min(length-pad,d))-d)/runner.scale.x;
    for(const child of runner.children)child.position.y=offset;
  }
  function update(){
    const {position,normal:n}=surface.attributes;
    for(let i=0;i<stations.length;i++){
      const s=stations[i];
      sampleAttribute(position,s.anchor,s.center);
      sampleAttribute(n,s.anchor,s.normal).normalize();
      if(!s.cross)continue;
      sampleAttribute(position,s.cross.at(-1),s.inward).sub(s.center);
      for(let j=0;j<section.length;j++){
        const h=section[j][1];
        sampleAttribute(n,s.cross[j],normal).normalize();
        sampleAttribute(position,s.cross[j],p).addScaledVector(normal,hidden ? -h : h);
        positions.setXYZ(i*section.length+j,p.x,p.y,p.z);
      }
    }
    if(tape){positions.needsUpdate=true;tape.geometry.computeVertexNormals();}
    teeth.update();
    place(top,Math.min(.15*size,length/4),hidden?-.16:lift-.11,.14*size);
    place(base,length-Math.min((mark.separable ? .32 : .16)*size,length/4),hidden?-.16:lift-.11,.14*size);
    if(runner)fasten({zipPosition:fraction});
  }
  return {id:mark.id,runner,update,fasten,
    rail:()=>stations.map(s=>({point:s.center.clone().addScaledVector(s.normal,lift),fraction:1-s.at/length})),
    dispose(){
      for(const part of parts)part.geometry.dispose();
      for(const material of materials){material.map?.dispose();material.dispose();}
    }};
}

// Project onto each visible segment instead of assuming a vertical zip.
// The pointer may be above or below either end of the drawn segment.
export function projectZipper(rail,x,y){
  let best=Infinity,value;
  for(let i=1;i<rail.length;i++){
    const a=rail[i-1],b=rail[i],dx=b.x-a.x,dy=b.y-a.y;
    const square=dx*dx+dy*dy;
    if(square<1e-8)continue;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/square));
    const delta=(a.x+dx*t-x)**2+(a.y+dy*t-y)**2;
    if(delta<best){best=delta;value=a.fraction+(b.fraction-a.fraction)*t;}
  }
  return value===undefined ? null : Math.round(value*100)/100;
}
