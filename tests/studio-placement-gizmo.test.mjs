import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { createStudioCloth } from "../web/studio-cloth.js";
import { createPanelArrangement } from "../web/studio-arrangement.js";
import { mountAtBodyPoint } from "../web/studio-place-on-body.js";
import { axisValue, placementAnchor, placementFrame, projectedHandles } from "../web/studio-placement-gizmo.js";

test("les axes suivent la pièce sur le corps, avec une commande utilisable dans l’axe de la caméra",()=>{
  const piece={id:"p",seam:[[-6,0],[6,0],[6,20],[-6,20]]};
  const d=dimensions({profile:"femme",settings:{}}), body=modelBody(d);
  for (const [face,sign] of [["front",1],["back",-1]]) {
    const mount={face,zone:"torso",level:"chest",ease:2,x:0,y:0};
    const panel=createStudioCloth({pieces:[piece]},{p:mount},d,body).panels[0];
    const anchor=placementAnchor(panel);
    const {origin,tips}=placementFrame(panel,anchor,mount,d,body);
    assert.deepEqual(origin,new Vector3().fromBufferAttribute(panel.geometry.attributes.position,anchor.index));
    const project=p=>({x:4*p.x,y:-4*p.y});
    const projected=Object.fromEntries(Object.entries(tips).map(([key,v])=>[key,project(v)]));
    const handles=projectedHandles(project(origin),projected,4);
    assert.ok(sign*Math.cos(handles.x.angle)>.99);
    assert.ok(Math.sin(handles.y.angle)>.99);
    assert.equal(handles.ease.endOn,true);
    assert.equal(handles.ease.scale,4);
    for(const [a,b] of [["x","y"],["x","ease"],["y","ease"]]) {
      assert.ok(Math.abs(Math.cos(handles[a].angle-handles[b].angle))<.8);
    }
    const next={...mount,y:mount.y+2};
    panel.previewMount(next);
    const moved=placementFrame(panel,anchor,next,d,body).origin;
    assert.ok(Math.abs(origin.y-moved.y-2)<1e-4);
    panel.geometry.dispose();
  }
});

test("l’axe masqué garde une poignée distincte quand deux déplacements se projettent dans la même direction",()=>{
  const handles=projectedHandles({x:0,y:0},{x:{x:4,y:0},y:{x:0,y:4},ease:{x:-2,y:0}},4);
  assert.equal(handles.ease.endOn,true);
  assert.ok(Math.cos(handles.ease.angle)<0);
  assert.ok(Math.abs(Math.sin(handles.ease.angle))>.6);
  assert.equal(axisValue("ease",.2,-2),0);
  assert.equal(axisValue("ease",29.7,2),30);
  assert.equal(axisValue("y",149,2),150);
  assert.equal(axisValue("x",-5,-.34),-5.3);
});

test("une pièce à plat se déplace hors du corps en conservant ses cotes puis se repose sur le mannequin",()=>{
  const piece={id:"p",seam:[[-6,0],[6,0],[6,20],[-6,20]]};
  const d=dimensions({profile:"femme",settings:{}}), body=modelBody(d);
  const mount={face:"front",zone:"torso",level:"chest",ease:2,x:3,y:4};
  const initial=createPanelArrangement(piece,mount,d,body), centre={x:0,y:10};
  const flat={...mount,flatAt:{x:3,y:4,ease:2}};
  const unrolled=createPanelArrangement(piece,flat,d,body);
  assert.ok(unrolled.at(centre).distanceTo(initial.at(centre))<1e-8);
  const away=createPanelArrangement(piece,{...flat,x:63},d,body);
  assert.ok(Math.abs(away.at(centre).distanceTo(initial.at(centre))-60)<1e-6);
  const corners=piece.seam.map(([x,y])=>away.at({x,y}));
  assert.ok(Math.abs(corners[0].distanceTo(corners[1])-12)<1e-6);
  assert.ok(Math.abs(corners[0].distanceTo(corners[2])-Math.hypot(12,20))<1e-6);
  const target=initial.at(centre), attached=mountAtBodyPoint(piece,flat,target,false,d,body);
  assert.equal(attached.flatAt,null);
  assert.ok(createPanelArrangement(piece,{...flat,...attached},d,body).at(centre).distanceTo(target)<2);
});
