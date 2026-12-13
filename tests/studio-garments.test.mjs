import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { fitAnatomicalGeometry } from "../web/mannequin-fit.js";
import { avatarCollider } from "../web/studio-collider.js";
import { createStudioCloth } from "../web/studio-cloth.js";
import { armLandmarks } from "../web/mannequin-pose.js";
import { shirtSettings } from "../web/studio-shirt.js";
import { oppositeSleeve, matchSleeve } from "../web/studio-finish-pairs.js";
import { teeSettings } from "../web/studio-tee.js";
import { skirtSettings } from "../web/studio-skirt.js";

function paper(raw) {
  const edges = raw.vertices.map((_,i)=>measureDrawingEdge(raw,i));
  return {id:raw.id,edgePaths:edges.map(e=>e.points),edgeLengths:edges.map(e=>e.length),
    seam:edges.flatMap(e=>e.points.slice(0,-1))};
}

function materialEnd(panel,edge,last) {
  const index = panel.edges[edge].at(last ? -1 : 0).index;
  return new Vector3().fromBufferAttribute(panel.geometry.attributes.position,index);
}

test("un poignet ne se répercute que sur une manche compatible et garde son identifiant",()=>{
  const settings=shirtSettings(dimensions({profile:"femme"})), panels=settings.customPieces.map(paper);
  const left=panels.find(p=>p.id==="sleeve-left"), right=panels.find(p=>p.id==="sleeve-right");
  const finish={id:"choisi",type:"cuff",style:"rib",ratio:.8,height:6,edge:4};
  const find=()=>oppositeSleeve(settings,panels,left,finish);
  const {piece,existing}=find();
  assert.equal(piece.id,right.id);
  assert.deepEqual(matchSleeve(piece,existing,finish).finishes,[{...finish,id:existing.id,name:existing.name}]);
  assert.equal(existing.style,"buttoned");
  piece.finishes=[{type:"hem",edge:4,depth:1.5}];
  assert.equal(find(),null);
  piece.finishes=[];
  assert.deepEqual(matchSleeve(piece,find().existing,finish,"nouveau").finishes,[{...finish,id:"nouveau"}]);
  right.edgeLengths[4]+=2;
  assert.equal(find(),null);
});

for (const profile of ["femme","homme","enfant"]) {
  test("les deux poignets entourent les avant-bras après simulation · "+profile,()=>{
    const settings=shirtSettings(dimensions({profile})), d=dimensions({profile,settings}), body=modelBody(d);
    const {source,geometry}=createMannequinBase(profile);
    fitAnatomicalGeometry(geometry,source,d,body);
    const pieces=settings.customPieces.map(paper);
    const row=settings.customPieces.find(p=>p.id==="front").finishes.find(f=>f.type==="button");
    const points=Array.from({length:row.count},(_,i)=>[row.position[0],row.position[1]+row.spacing*i]);
    const finishLinks=[{...row,pieceId:"front",targetId:row.target.pieceId,points,targetPoints:points}];
    const sim=createStudioCloth({pieces,finishLinks},settings.customMounts,d,body,avatarCollider(geometry));
    for(let i=0;i<65;i++)sim.step();
    const {wrist,elbow}=armLandmarks(d);
    const at=wrist.lerp(elbow,4/wrist.distanceTo(elbow));
    for(const [id,sign] of [["sleeve-left",1],["sleeve-right",-1]]){
      const panel=sim.panels.find(p=>p.id===id), pos=panel.geometry.attributes.position;
      const dx=panel.edges[4].map(v=>sign*pos.getX(v.index)-at.x);
      assert.ok(Math.min(...dx)<-1 && Math.max(...dx)>1,id+" mal centré · "+dx);
    }
    const before=sim.panels[0].geometry.attributes.position.array.slice();
    sim.replaceFinishes(finishLinks,settings.customPieces);
    assert.ok(sim.draped);
    assert.deepEqual(sim.panels[0].geometry.attributes.position.array,before);
    sim.reset();
    assert.ok(!sim.draped);
    for(const p of sim.panels)p.geometry.dispose();
    geometry.dispose();
  });

  test("short sleeves and a supported waist fit the "+profile+" avatar from their paper seams", () => {
    const base=dimensions({profile}), body=modelBody(base);
    const {source,geometry}=createMannequinBase(profile);
    fitAnatomicalGeometry(geometry,source,base,body);
    const collide=avatarCollider(geometry);

    for (const [draw,count] of [[teeSettings,10],[skirtSettings,7]]) {
      const settings=draw(base), pieces=settings.customPieces.map(paper);
      const d=dimensions({profile,settings}), sim=createStudioCloth({pieces},settings.customMounts,d,body,collide);
      const panels=new Map(sim.panels.map(p=>[p.id,p]));
      assert.equal(sim.sewingGuides.length,count);
      // Long diagonal fans in the first triangulation used to survive on
      // tall (especially men's) bodices and cut across folds in the hem.
      if (draw===teeSettings) {
        const {index,attributes:{uv}}=panels.get("front").geometry;
        for (let i=0;i<index.count;i+=3) for (let j=0;j<3;j++) {
          const a=index.getX(i+j),b=index.getX(i+(j+1)%3);
          assert.ok(Math.hypot(uv.getX(a)-uv.getX(b),uv.getY(a)-uv.getY(b))*12<7);
        }
      }
      for (let frame=0;frame<100;frame++) sim.step();
      for (const {a,b,reverse} of sim.sewingGuides) {
        const length=({pieceId,edge})=>pieces.find(p=>p.id===pieceId).edgeLengths[edge];
        assert.ok(Math.abs(length(a)-length(b))<.1,"the two drawn stitching lines differ by more than 1 mm");
        for (const last of [false,true]) {
          const start=materialEnd(panels.get(a.pieceId),a.edge,last);
          const end=materialEnd(panels.get(b.pieceId),b.edge,reverse ? !last : last);
          assert.ok(start.distanceTo(end)<.15,"the worn seam opened");
        }
      }
      if (draw===teeSettings) {
        for (const [id,sign] of [["sleeve-left",1],["sleeve-right",-1]]) {
          const panel=panels.get(id);
          const crown=materialEnd(panel,2,false), cuff=materialEnd(panel,4,false);
          assert.ok(sign*crown.x>base.shoulder*.27 && sign*cuff.x>base.shoulder*.36);
          assert.ok(crown.y>body.underarm+4 && cuff.y<crown.y-base.armLength*.20);
        }
      } else {
        const band=panels.get("band"), pos=band.geometry.attributes.position;
        const waist=[...band.edges[1],...band.edges[2]].map(n=>pos.getY(n.index));
        assert.ok(Math.abs(waist.reduce((a,b)=>a+b)/waist.length)<2,"the waistband slid off the natural waist");
        assert.ok(Math.min(...waist)>-4,"the waistband folded below the waist");
      }
      for (const panel of sim.panels) panel.geometry.dispose();
    }
    geometry.dispose();
  });
}

test("a reinforced piece can still fall and its arrangement resets exactly", () => {
  const piece={id:"loose",closed:true,reinforced:true,vertices:[[-10,0],[10,0],[10,15],[-10,15]]};
  const d=dimensions({settings:{customPieces:[piece]}}),body=modelBody(d);
  const sim=createStudioCloth({pieces:[paper(piece)]},{},d,body);
  const p=sim.panels[0].geometry.attributes.position;
  const before=p.array.slice();
  for(let i=0;i<8;i++) sim.step();
  assert.ok(p.getY(0)<before[1]-8);
  sim.reset();
  assert.deepEqual(p.array,before);
  sim.panels[0].geometry.dispose();
});
