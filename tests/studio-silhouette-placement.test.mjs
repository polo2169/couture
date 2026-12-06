import test from "node:test";
import assert from "node:assert/strict";
import { Group,MeshBasicMaterial } from "three";
import { makeAnatomicalMannequin } from "../web/mannequin-anatomical.js";
import { dimensions,modelBody } from "../web/mannequin-measurements.js";
import { DEFAULT_MOUNT } from "../web/custom-surface.js";
import { paperPlacementAnchor,paperBodyHit } from "../web/studio-avatar-outline.js";
import { mountAtBodyPoint } from "../web/studio-place-on-body.js";
import { createPanelArrangement } from "../web/studio-arrangement.js";

test("le repère de dépôt suit le tissu d’une pièce concave et le point saisi quand seul son bord couvre le corps",()=>{
  const seam=[[0,0],[12,0],[12,14],[9,14],[9,3],[3,3],[3,14],[0,14]];
  const center=paperPlacementAnchor(seam,[10,20],null,()=>true);
  assert.deepEqual(center,{anchor:[1.5,7],point:[11.5,27]});
  const edge=paperPlacementAnchor(seam,[10,20],[11,8],p=>p[0]>18);
  assert.deepEqual(edge,{anchor:[11,8],point:[21,28]});
  assert.equal(paperPlacementAnchor(seam,[10,20],[1,1],p=>p[0]>30),null);
});

test("le dépôt de face et de dos enregistre le point du patron sur la peau aux bonnes hauteur, profondeur et latéralité",()=>{
  const d=dimensions({profile:"femme",settings:{}}), body=modelBody(d);
  const skin=makeAnatomicalMannequin(new Group(),d,{body:new MeshBasicMaterial()},body);
  skin.geometry.computeBoundingBox();
  const piece={id:"p",seam:[[0,0],[12,0],[12,20],[0,20]]}, anchor={x:7,y:11};
  const current={...DEFAULT_MOUNT,ease:1,rotation:12,flatAt:{x:0,y:0,ease:1},surfaceDepth:8};
  for(const [x,y,face,zone] of [
    [24,22,"front","torso"],[24,22,"back","torso"],[34,47,"front","torso"],
    [31,105,"front","leftLeg"],[31,105,"back","rightLeg"],
    [56,45,"front","leftArm"],[56,45,"back","rightArm"],
  ]){
    const hit=paperBodyHit(skin,body.neckBase,[x,y],face);
    assert.ok(hit,face+" "+zone);
    const region=skin.geometry.attributes.region;
    const arm=[hit.face.a,hit.face.b,hit.face.c].filter(i=>region.getX(i)===1).length>=2;
    const mount=mountAtBodyPoint(piece,current,hit.point,arm,d,body,null,hit.normal,{face,anchor});
    assert.equal(mount.zone,zone);assert.equal(mount.face,face);assert.equal(mount.flatAt,null);
    const at=createPanelArrangement(piece,{...current,...mount},d,body).at(anchor);
    assert.ok(Math.hypot(at.x-hit.point.x,at.y-hit.point.y)<.2,zone+" "+face);
    assert.ok(Math.abs((at.z-hit.point.z)*(face==="back" ? -1 : 1)-1.6)<.15,zone+" profondeur");
  }
  assert.equal(paperBodyHit(skin,body.neckBase,[24,105],"front"),null);
  assert.equal(paperBodyHit(skin,body.neckBase,[90,20],"back"),null);
  skin.geometry.dispose();skin.material.dispose();
});
