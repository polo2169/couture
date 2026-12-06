import assert from "node:assert/strict";
import test from "node:test";
import { BufferAttribute, BufferGeometry, Vector3 } from "three";
import { finishSurface } from "../web/studio-finish-surface.js";
import { paperSampler, sampleAttribute } from "../web/studio-paper-anchor.js";

function panel() {
  const mesh=new BufferGeometry();
  mesh.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,-12,0,12,-12,0]),3));
  mesh.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,-1,1,-1]),2));
  mesh.setIndex([0,2,1,1,2,3]);mesh.computeVertexNormals();
  return mesh;
}

test("l’ourlet et la sous-patte restent du côté envers du support déplacé",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[
    {id:"hem",type:"hem",depth:3,returnEdge:[[0,9],[12,9]],paths:[{role:"fold",points:[[0,12],[12,12]]}]},
    {id:"a:zip",type:"fly",layer:{name:"Sous-patte repliée",cutId:"a:zip-shield",outline:[[9,1],[13,1],[13,10],[9,10]]},paths:[]},
  ]);
  const hem=trims.group.getObjectByName("Bord rentré").geometry.attributes.position;
  const shield=trims.group.getObjectByName("Sous-patte repliée").geometry.attributes.position;
  assert.ok(Math.abs(hem.getY(0)+9)<.001 && hem.getZ(0)<0);
  assert.ok(Array.from({length:shield.count},(_,i)=>shield.getX(i)).some(x=>x>12.5));
  assert.ok(trims.covers.has("a:zip-shield"));
  for(let i=0;i<4;i++)cloth.attributes.position.setZ(i,4);
  trims.update(1);
  assert.ok(Math.abs(shield.getZ(0)-3.8)<.001);
  trims.dispose();cloth.dispose();
});

test("la valeur de cassure incline le tombant autour du pied de col",()=>{
  const cloth=panel();
  const lip=foldAngle=>{
    const trims=finishSurface(cloth,[{id:"c",type:"collar",height:2,foldAngle,inside:[[1,3],[11,3]],
      paths:[{role:"neckline",points:[[1,2],[11,2]]}]}]);
    const pos=trims.group.getObjectByName("Bord du tombant").geometry.attributes.position;
    const result=[pos.getY(0),pos.getZ(0)];
    trims.dispose();return result;
  };
  assert.deepEqual(lip(0),[2,0]);
  const right=lip(90);assert.ok(Math.abs(right[0])<.001 && right[1]>2);
  const folded=lip(180);assert.ok(Math.abs(folded[0]+2)<.001 && folded[1]<.2);
  cloth.dispose();
});

test("les côtés et le fond de la poche suivent leurs points de couture pendant que la bouche reste libre",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[{id:"p",type:"pocket",depth:1.5,
    paths:[{role:"outline",points:[[2,1],[10,1],[10,10],[2,10],[2,1]]}]}]);
  const mouth=trims.group.getObjectByName("Entrée libre").geometry.attributes.position;
  const stitches=trims.group.getObjectByName("Couture des côtés et du fond").geometry.attributes.position;
  const middle=Math.floor(mouth.count/2), before=mouth.getY(middle);
  // Drawing down the host must carry each stitch by exactly the same distance.
  const pinned=stitches.getY(0);
  for(let i=0;i<4;i++)cloth.attributes.position.setY(i,cloth.attributes.position.getY(i)-2);
  trims.update(1);
  assert.ok(Math.abs(stitches.getY(0)-(pinned-2))<.001);
  assert.ok(Math.abs(mouth.getY(middle)-(before-2))>.001);
  for(let frame=0;frame<55;frame++)trims.update(1);
  assert.ok(mouth.getZ(middle)>.15);
  assert.ok(Number.isFinite(mouth.getY(middle)));
  trims.dispose();cloth.dispose();
});

test("la poche épouse la courbure du support entre les particules de couture",()=>{
  const cloth=new BufferGeometry(), xyz=[], uv=[], faces=[];
  for(let y=0;y<5;y++)for(let x=0;x<5;x++){
    xyz.push(3*x,-3*y,x===2 && y===2 ? 1.3 : 0);uv.push(x/4,-y/4);
    if(x && y){const i=5*y+x;faces.push(i-6,i-1,i,i-6,i,i-5);}
  }
  cloth.setAttribute("position",new BufferAttribute(Float32Array.from(xyz),3));
  cloth.setAttribute("uv",new BufferAttribute(Float32Array.from(uv),2));
  cloth.setIndex(faces);cloth.computeVertexNormals();
  const trims=finishSurface(cloth,[{id:"p",type:"pocket",paths:[
    {role:"outline",points:[[1,2],[11,2],[11,11],[1,11],[1,2]]}
  ]}]);
  const pocket=trims.group.getObjectByName("Poche plaquée").geometry;
  const center=sampleAttribute(pocket.attributes.position,paperSampler(pocket)([5,4]),new Vector3());
  assert.ok(center.z>1.3,`La poitrine traverse la poche à ${center.z} cm.`);
  trims.dispose();cloth.dispose();
});
