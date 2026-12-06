import test from "node:test";
import assert from "node:assert/strict";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { createStudioCloth } from "../web/studio-cloth.js";
import { createPanelArrangement } from "../web/studio-arrangement.js";
import { followPlacement, wrappedDegrees } from "../web/studio-placement-drag.js";
import { mountAtBodyPoint } from "../web/studio-place-on-body.js";

const panel={id:"p",seam:[[-6,0],[6,0],[6,20],[-6,20]]};
const d=dimensions({profile:"femme",settings:{}}), body=modelBody(d);
const near=(a,b,tol=.001)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);

test("le point de tissu saisi suit la souris sur un cylindre et reste fini au profil",()=>{
  const proj=({x,y})=>({x:60*Math.sin(x/18),y:4*y});
  const initial={x:0,y:0};
  const reached=followPlacement(proj,initial,{x:proj({x:15,y:0}).x,y:20});
  near(reached.x,15,.2); near(reached.y,5);
  const turned=followPlacement(proj,reached,{x:7,y:-16},reached);
  near(turned.y,1);
  const edge=followPlacement(proj,{x:Math.PI*9,y:0},{x:30,y:8});
  near(edge.y,2); assert.ok(Math.abs(edge.x-Math.PI*9)<1);
});

test("l’aperçu de rotation a le même centre et les mêmes sommets que l’arrangement validé",()=>{
  const mount={face:"back",zone:"torso",level:"chest",ease:2,x:3,y:7};
  const turned={...mount,rotation:90};
  const first=createPanelArrangement(panel,mount,d,body), second=createPanelArrangement(panel,turned,d,body);
  const mid={x:0,y:10};
  near(first.at(mid).distanceTo(second.at(mid)),0);
  near(second.at({x:4,y:10}).distanceTo(first.at({x:0,y:14})),0);
  const from=createStudioCloth({pieces:[panel]},{p:mount},d,body).panels[0];
  const saved=createStudioCloth({pieces:[panel]},{p:turned},d,body).panels[0];
  from.previewMount(turned);
  assert.deepEqual(from.geometry.attributes.position.array,saved.geometry.attributes.position.array);
  from.geometry.dispose(); saved.geometry.dispose();
  assert.equal(wrappedDegrees(375),15);
});

test("poser le centre de la pièce choisit la face visible et le côté anatomique du bras",()=>{
  const current={face:"front",zone:"torso",level:"waist",x:7,y:3,ease:0,rotation:30};
  for (const [zone,face,level] of [["torso","back","chest"],["rightArm","right","shoulder"]]) {
    const centre={x:0,y:10};
    const target=createPanelArrangement(panel,{...current,zone,face,level,x:0,y:0},d,body).at(centre);
    const placed=mountAtBodyPoint(panel,current,target,zone==="rightArm",d,body);
    assert.equal(placed.zone,zone);assert.equal(placed.face,face);
    const actual=createPanelArrangement(panel,{...current,...placed},d,body).at(centre);
    assert.ok(actual.distanceTo(target)<2,`${zone} éloigné de ${actual.distanceTo(target)} cm`);
  }
});
