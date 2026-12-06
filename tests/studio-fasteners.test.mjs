import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import { garmentFasteners } from "../web/studio-fasteners.js";
import { paperSampler, sampleAttribute } from "../web/studio-paper-anchor.js";
import { finishSurface } from "../web/studio-finish-surface.js";

function cloth() {
  const g=new BufferGeometry();
  g.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,-12,0,12,-12,0]),3));
  g.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,-1,1,-1]),2));
  g.setIndex([0,2,1,1,2,3]);g.computeVertexNormals();
  return g;
}

test("les détails suivent la déformation locale de la poche, du bouton et du col",()=>{
  const geometry=cloth(), pick=paperSampler(geometry), anchor=pick([9,6]);
  const pos=geometry.attributes.position;
  assert.deepEqual(sampleAttribute(pos,anchor,new Vector3()).toArray(),[9,-6,0]);
  const marks=[
    {type:"pocket",id:"p",paths:[{role:"outline",points:[[5,2],[9,2],[9,8],[5,8],[5,2]]}]},
    {type:"button",id:"b",center:[9,6],diameter:2},
    {type:"collar",id:"c",paths:[{role:"neckline",points:[[1,0],[11,0]]},{role:"fold",points:[[1,-2],[11,-2]]}]},
  ];
  const details=finishSurface(geometry,marks);
  assert.equal(details.covers.size,2);
  const button=details.group.children.find(c=>c.isGroup);
  const origin=button.position.clone();
  for(let i=0;i<pos.count;i++)pos.setZ(i,4);
  details.update();
  assert.ok(Math.abs(button.position.z-origin.z-4)<1e-6);
  assert.ok(Math.abs(button.position.x-9)<1e-6);
  const extended=sampleAttribute(pos,pick([6,-2],true),new Vector3());
  assert.equal(extended.y,2);
  details.dispose();geometry.dispose();
});

test("une liaison intérieure se ferme, se défait et se referme sur le même état du tissu",()=>{
  const g=cloth(), panels=[{id:"a",offset:0,geometry:g},{id:"b",offset:12,geometry:g}];
  const fixture={id:"col",type:"button",pieceId:"a",targetId:"b",points:[[7,3]],targetPoints:[[3,5]],closed:false};
  const points=new Float32Array(24);
  for(let i=0;i<4;i++)points[12+3*i+2]=8;
  const solver=garmentFasteners(panels,[fixture]);
  solver.constrain(points);assert.deepEqual(points[14],8);
  const set=closed=>solver.configure([{id:"a",finishes:[{id:"col",closed}]}]);
  set(true);
  for(let i=0;i<20;i++)solver.constrain(points);
  const weighted=(xy,offset)=>{const a=paperSampler(g)(xy);return a.ids.reduce((s,n,i)=>s+a.weights[i]*points[offset+3*n+2],0);};
  assert.ok(Math.abs(weighted([7,3],0)-weighted([3,5],12))<.0005);
  set(false);
  for(let i=0;i<4;i++)points[12+3*i+2]+=3;
  const released=points.slice();solver.constrain(points);assert.deepEqual(points,released);
  set(true);solver.constrain(points);assert.notDeepEqual(points,released);
  g.dispose();
});

test("le curseur suit la fermeture sur le tissu quand elle change d’état",()=>{
  const g=cloth();
  const details=finishSurface(g,[{type:"fly",id:"zip",paths:[{role:"zipper",points:[[6,2],[6,10]]}]}]);
  const slider=details.group.children.find(c=>c.isGroup);
  assert.ok(Math.abs(slider.position.y+2)<.001);
  details.fasten([{id:"zip",zipPosition:.375}]);
  assert.ok(Math.abs(slider.position.y+7)<.001);
  details.fasten([{id:"zip",closed:false}]);
  assert.ok(Math.abs(slider.position.y+10)<.001);
  for(let i=0;i<4;i++)g.attributes.position.setZ(i,3);
  details.update();
  assert.ok(slider.position.z>3);
  details.fasten([{id:"zip",closed:true}]);
  assert.ok(Math.abs(slider.position.y+2)<.001);
  details.dispose();g.dispose();
});

test("ouvrir le deuxième bouton libère uniquement sa paire, même après rechargement",()=>{
  const g=cloth(), panels=[{id:"a",offset:0,geometry:g},{id:"b",offset:12,geometry:g}];
  const points=[[0,0],[12,0],[0,12]], row={type:"button",id:"row",pieceId:"a",targetId:"b",
    points,targetPoints:points,buttonStates:[true,false,true]};
  const solver=garmentFasteners(panels,[row]), vertices=new Float32Array(24);
  for(let i=0;i<4;i++)vertices[14+3*i]=8;
  for(let i=0;i<25;i++)solver.constrain(vertices);
  assert.ok(Math.abs(vertices[2]-vertices[14])<.001);
  assert.equal(vertices[17]-vertices[5],8);
  assert.ok(Math.abs(vertices[8]-vertices[20])<.001);
  solver.configure([{id:"a",finishes:[{id:"row",buttonStates:[true,true,true]}]}]);
  solver.constrain(vertices);
  assert.ok(vertices[17]-vertices[5]<8);
  g.dispose();
});

test("une glissière à moitié fermée assemble ses stations de la base au curseur",()=>{
  const g=cloth(), panels=[{id:"a",offset:0,geometry:g},{id:"b",offset:12,geometry:g}];
  const points=[[0,0],[0,12]], zip={id:"z",type:"fly",pieceId:"a",targetId:"b",points,targetPoints:points,zipPosition:.5};
  const solver=garmentFasteners(panels,[zip]), vertices=new Float32Array(24);
  for(let i=0;i<4;i++)vertices[14+3*i]=8;
  solver.constrain(vertices);
  assert.equal(vertices[14]-vertices[2],8);
  assert.ok(vertices[20]-vertices[8]<8);
  solver.configure([{id:"a",finishes:[{id:"z",zipPosition:0}]}]);
  const released=vertices.slice(); solver.constrain(vertices); assert.deepEqual(vertices,released);
  g.dispose();
});
