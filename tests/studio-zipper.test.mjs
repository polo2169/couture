import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import { finishSurface } from "../web/studio-finish-surface.js";
import { projectZipper } from "../web/studio-zipper.js";
import { jacketSettings } from "../web/studio-shirt.js";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { fitAnatomicalGeometry } from "../web/mannequin-fit.js";
import { avatarCollider } from "../web/studio-collider.js";
import { measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { paperSampler, sampleAttribute } from "../web/studio-paper-anchor.js";
import { createStudioCloth } from "../web/studio-cloth.js";

test("la tirette suit la projection d’un ruban coudé dans les deux sens",()=>{
  const path=[{x:8,y:0,fraction:1},{x:8,y:80,fraction:.4},{x:38,y:80,fraction:0}];
  assert.equal(projectZipper(path,12,40),.7);
  assert.equal(projectZipper(path,23,79),.2);
  assert.equal(projectZipper(path,8,-5),1);
  assert.equal(projectZipper(path,55,80),0);
  assert.equal(projectZipper(path.slice().reverse(),23,79),.2);
  assert.equal(projectZipper([path[0],path[0]],8,0),null);
});

test("les quatre chaînes suivent le tissu, avec les dents invisibles sur l’envers",()=>{
  const cloth=new BufferGeometry();
  cloth.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,-12,0,12,-12,0]),3));
  cloth.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,-1,1,-1]),2));
  cloth.setIndex([0,2,1,1,2,3]);cloth.computeVertexNormals();
  for(const [i,zipStyle] of ["metal","molded","coil","invisible"].entries()){
    const mark={id:"fermeture",type:"zipper",zipStyle,chainWidth:.6,zipPull:i===1 ? "ring" : "classic",
      sliderColor:"#cda988",separable:i!==3,teethColor:"#ac6443",tapeColor:"#1e2034",
      tapeEdge:[[5,0],[5,12]],paths:[{role:"zipper",points:[[6,0],[6,12]]}]};
    const trims=finishSurface(cloth,[mark],"a");
    const look=name=>trims.group.getObjectByName(name);
    const teeth=look("Dents de la glissière"), fabric=look("Ruban de fermeture");
    assert.equal(teeth.material.color.getHexString(),"ac6443");
    assert.equal(fabric.material.color.getHexString(),"1e2034");
    assert.equal(look("Tirette").material.color.getHexString(),"cda988");
    assert.ok(look("Arrêt supérieur") && look(i===3 ? "Arrêt inférieur" : "Boîtier du zip"));
    for(const mesh of [teeth,fabric]){
      const pos=mesh.geometry.attributes.position;
      assert.ok(pos.array.every(Number.isFinite));
      assert.equal(pos.getZ(0)<0,zipStyle==="invisible");
    }
    const [slider]=trims.sliders;
    trims.fasten([{id:mark.id,zipPosition:.25}]);
    assert.ok(Math.abs(slider.runner.position.y+9)<1e-4);
    const old=teeth.geometry.attributes.position.getZ(0);
    for(let k=0;k<4;k++)cloth.attributes.position.setZ(k,2);
    trims.update();
    assert.ok(Math.abs(teeth.geometry.attributes.position.getZ(0)-old-2)<1e-5);
    assert.ok(slider.runner.position.z>2);
    for(let k=0;k<4;k++)cloth.attributes.position.setZ(k,0);
    trims.dispose();
  }
  cloth.dispose();
});

function paper(piece){
  const edges=piece.vertices.map((_,i)=>measureDrawingEdge(piece,i));
  return {id:piece.id,seam:edges.flatMap(e=>e.points.slice(0,-1)),
    edgePaths:edges.map(e=>e.points),edgeLengths:edges.map(e=>e.length)};
}

for(const profile of ["femme","homme","enfant"])test("la veste s’ouvre jusqu’au curseur et se referme · "+profile,()=>{
  const settings=jacketSettings(dimensions({profile})),d=dimensions({profile,settings,garment:"custom"}),body=modelBody(d);
  const {source,geometry}=createMannequinBase(profile);
  fitAnatomicalGeometry(geometry,source,d,body);
  const pieces=settings.customPieces.map(paper), front=settings.customPieces[0];
  const zip=front.finishes.find(f=>f.type==="zipper");
  const [top,bottom]=pieces[0].edgePaths[zip.edges[0]].slice().sort((p,q)=>p[1]-q[1]);
  const length=bottom[1]-top[1], n=Math.ceil(length/1.5);
  const stations=x=>Array.from({length:n+1},(_,k)=>[x,top[1]+k*length/n]);
  const link={...zip,pieceId:front.id,targetId:zip.target.pieceId,
    points:stations(0),targetPoints:stations(0),tapePoints:stations(-zip.tapeWidth),targetTapePoints:stations(zip.tapeWidth)};
  const sim=createStudioCloth({pieces,finishLinks:[link]},settings.customMounts,d,body,avatarCollider(geometry));
  const read=[link.pieceId,link.targetId].map(id=>{
    const panel=sim.panels.find(p=>p.id===id),sample=paperSampler(panel.geometry);
    const points=link.points.map(p=>sample(p));
    return i=>sampleAttribute(panel.geometry.attributes.position,points[i],new Vector3());
  });
  const gap=i=>read[0](i).distanceTo(read[1](i));
  function slide(value,settling=true,steps=12){
    zip.zipPosition=value;sim.fasten(settings.customPieces);
    for(let i=0;i<steps;i++)sim.step(settling);
  }
  slide(1,false,60);
  const before=sim.panels[0].geometry.attributes.position.array.slice(),undo=sim.savePose();
  slide(.5);
  assert.ok(gap(Math.floor(n*.18))>2);
  assert.ok(gap(Math.ceil(n*.65))<.25);
  undo();
  assert.deepEqual(sim.panels[0].geometry.attributes.position.array,before);
  slide(0);
  assert.ok(gap(n)>.55);
  zip.separable=false;
  slide(0);
  assert.ok(gap(n)<.25);
  slide(1,false,40);
  assert.ok(Math.max(...link.points.map((_,i)=>gap(i)))<.45);
  for(const panel of sim.panels)panel.geometry.dispose();
  geometry.dispose();
});
