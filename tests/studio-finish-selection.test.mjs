import assert from "node:assert/strict";
import test from "node:test";
import { BufferAttribute, BufferGeometry } from "three";
import { finishCutLayout, finishOwner, moveFinishMark, relatedFinishMarks, visibleFinishCuts } from "../web/studio-finish-selection.js";
import { finishSurface } from "../web/studio-finish-surface.js";

test("les repères en regard retrouvent leur propriétaire même si deux pièces réutilisent le même identifiant de finition",()=>{
  const project=[
    {id:"front",finishes:[{id:"b",type:"button",target:{pieceId:"back"}}]},
    {id:"back",finishes:[{id:"b",type:"button",target:{pieceId:"facing",holeId:"holes"}}]},
    {id:"facing",finishes:[{id:"holes",type:"buttonhole"}]},
  ];
  assert.deepEqual(finishOwner("back","front:b"),{pieceId:"front",finishId:"b"});
  const generated=relatedFinishMarks(project,finishOwner("back","front:b"));
  assert.deepEqual([...generated.get("back")],["front:b"]);
  const manual=relatedFinishMarks(project,{pieceId:"facing",finishId:"holes"});
  assert.deepEqual([...manual.get("back")],["b"]);
  assert.equal(manual.has("front"),false);
});

test("les trois sections d’un col complet sont rattachées à la finition du devant",()=>{
  const project=[{id:"front",finishes:[{id:"c",type:"collar",backNeck:{pieceId:"dos",edges:[3]}}]},
    {id:"dos",finishes:[{id:"c",type:"collar"}]}];
  const ref=finishOwner("dos","front:c"), marks=relatedFinishMarks(project,ref);
  assert.deepEqual(ref,{pieceId:"front",finishId:"c"});
  assert.deepEqual([...marks.get("dos")],["front:c"]);
  assert.deepEqual([...marks.get("front")],["c"]);
  const cloth=new BufferGeometry();
  cloth.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,-12,0]),3));
  cloth.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,-1]),2));
  cloth.setIndex([0,2,1]);cloth.computeVertexNormals();
  const cutId="front:c-collar", standCutId="front:c-stand";
  const halves=[1,5].map(x=>({id:"c",type:"collar",cutId,standCutId,height:1.5,
    inside:[[x,2],[x+3,2]],paths:[{role:"neckline",points:[[x,1],[x+3,1]]}]}));
  const details=finishSurface(cloth,halves,"front");
  const runs=details.pickables.filter(p=>p.isMesh);
  assert.equal(runs.length,2);
  const stand=details.covers.get(standCutId), fall=details.covers.get(cutId);
  assert.notEqual(stand,fall);
  for(const mesh of runs)assert.deepEqual(mesh.material,[stand,fall]);
  details.select(marks.get("front"));
  for(const mesh of runs)assert.notEqual(mesh.material[0],stand);
  details.select(null);
  for(const mesh of runs)assert.deepEqual(mesh.material,[stand,fall]);
  let releases=0;
  for(const fabric of [stand,fall])fabric.addEventListener("dispose",()=>releases++);
  details.dispose();cloth.dispose();assert.equal(releases,2);
});

test("les coupes du pied et du tombant occupent une place libre autour du patron",()=>{
  const rect=(w,h)=>[[0,0],[w,0],[w,h],[0,h]];
  const pieces=[
    {id:"shirt",points:rect(35,60)},{id:"sleeve",points:rect(40,25)},
    ...["stand","fall"].map((id,i)=>({id,finishSource:"shirt",finishId:"collar",points:rect(32,3+i)})),
  ];
  const result=finishCutLayout({pieces},new Map([["shirt",[0,0]],["sleeve",[0,-25]]]),
    {pieceId:"shirt",finishId:"collar"},{x:0,y:-25,w:40,h:85});
  assert.deepEqual(result.map(c=>c.cut.id),["stand","fall"]);
  assert.ok(result[0].origin[0]>35);
  assert.ok(result[1].origin[1]>result[0].origin[1]+3);
});

test("les cols restent sur le plan quand la sélection change, sans doubler leur coupe",()=>{
  const rect=(w,h)=>[[0,0],[w,0],[w,h],[0,h]];
  const panel={id:"front",points:rect(35,60)};
  const part=(id,finishId)=>({id,finishSource:"front",finishId,points:rect(32,5)});
  const draft={pieces:[panel,{...part("front:c-stand","c"),collarPaper:{role:"stand"}},
    {...part("front:c-collar","c"),collarPaper:{role:"leaf"}},part("front:p-pocket","p")]};
  const layouts=new Map([["front",[0,0]]]), box={x:0,y:0,w:35,h:60};
  const group=visibleFinishCuts(draft,layouts,null,box);
  assert.equal(group.length,1);
  assert.equal(group[0].cuts.length,2);
  const select=finishId=>visibleFinishCuts(draft,layouts,{pieceId:"front",finishId},box);
  assert.deepEqual(group,select("c"));
  const [collar,pocket]=select("p");
  assert.deepEqual(collar,group[0]);
  assert.equal(pocket.cuts[0].cut.id,"front:p-pocket");
  assert.notDeepEqual(pocket.cuts[0].origin,collar.cuts[0].origin);
});

test("glisser le second ruban modifie seulement son ancrage et conserve le curseur",()=>{
  const zip={id:"z",type:"fly",position:[2,3],target:{pieceId:"b",position:[6,5]},zipPosition:.45};
  const raw={id:"a",finishes:[zip]};
  const moved=moveFinishMark(raw,"z","b",[-1.28,2.4]).finishes[0];
  assert.deepEqual(moved.target.position,[4.72,7.4]);
  assert.deepEqual(moved.position,[2,3]);
  assert.equal(moved.zipPosition,.45);
  assert.deepEqual(zip.target.position,[6,5]);
  assert.deepEqual(moveFinishMark(raw,"z","a",[2,0]).finishes[0].position,[4,3]);
});

test("sélectionner un bouton préserve la couleur des autres boutons et le pas des surpiqûres",()=>{
  const cloth=new BufferGeometry();
  cloth.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,-12,0]),3));
  cloth.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,-1]),2));
  cloth.setIndex([0,2,1]);cloth.computeVertexNormals();
  const details=finishSurface(cloth,[
    ...["p","q"].map((id,i)=>({id,type:"button",center:[2+i*3,2],paths:[]})),
    {id:"thread",type:"topstitch",spacing:.5,color:"#2145ba",paths:[{role:"stitch",points:[[1,1],[9,1]]}]},
  ],"front");
  const get=id=>details.pickables.find(p=>p.userData.finishId===id);
  const p=get("p"), q=get("q"), thread=get("thread"), original=p.material, ink=thread.material;
  assert.equal(p.userData.pieceId,"front");
  assert.equal(original,q.material);
  details.select(new Set(["p","thread"]));
  assert.notEqual(p.material,original);
  assert.equal(q.material,original);
  assert.equal(thread.material.dashSize+thread.material.gapSize,.5);
  details.select(null);
  assert.equal(p.material,original);
  assert.equal(thread.material,ink);
  assert.equal(ink.color.getHexString(),"2145ba");
  details.dispose();cloth.dispose();
});
