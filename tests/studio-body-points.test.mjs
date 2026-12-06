import test from "node:test";
import assert from "node:assert/strict";
import { Group, MeshBasicMaterial, Vector3 } from "three";
import { makeAnatomicalMannequin } from "../web/mannequin-anatomical.js";
import { skinSections } from "../web/mannequin-contact.js";
import { dimensions, mannequinLegLevels, modelBody } from "../web/mannequin-measurements.js";
import { arrangementPoints, pointFacesCamera } from "../web/studio-body-points.js";
import { createPanelArrangement } from "../web/studio-arrangement.js";
import { measuredLegGuides } from "../web/studio-leg-arrangement.js";
import { mountAtBodyPoint } from "../web/studio-place-on-body.js";

for (const profile of ["femme","homme","enfant"]) {
  test("repères mesurés et pose sur le buste et les quatre membres · "+profile,()=>{
    const d=dimensions({profile,settings:{}}), body=modelBody(d);
    const skin=makeAnatomicalMannequin(new Group(),d,{body:new MeshBasicMaterial()},body);
    const fork=mannequinLegLevels(d).crotch, charts=skinSections(skin,fork);
    const points=arrangementPoints(charts,d,body), legs=measuredLegGuides(skin,d,charts);
    skin.geometry.computeBoundingBox();
    assert.equal(new Set(points.map(p=>p.id)).size,points.length);
    assert.deepEqual(new Set(points.map(p=>p.zone)),new Set(["torso","leftArm","rightArm","leftLeg","rightLeg"]));
    const piece={id:"p",seam:[[0,0],[12,0],[12,20],[0,20]]}, anchor={x:5.7,y:9.6};
    const current={face:"right",zone:"leftArm",level:"shoulder",ease:1,x:8,y:4,rotation:12,flatAt:{ease:1,x:8,y:4},surfaceDepth:8};
    for (const point of points) {
      const mount=mountAtBodyPoint(piece,current,point.position,point.zone.endsWith("Arm"),d,body,
        ()=>legs,point.normal,{face:point.face,anchor});
      assert.equal(mount.zone,point.zone); assert.equal(mount.face,point.face); assert.equal(mount.flatAt,null);
      const placed=createPanelArrangement(piece,{...current,...mount},d,body,()=>legs).at(anchor);
      const axis=point.face==="left" || point.face==="right" ? "x" : "z";
      const expected=point.position.clone();
      expected[axis]+=point.face==="back" || point.face==="right" ? -1.6 : 1.6;
      assert.ok(placed.distanceTo(expected)<.35,`${point.label} · ${placed.distanceTo(expected)} cm`);
    }
    const front=new Vector3(0,0,1), side=new Vector3(1,0,0);
    const visible=(id,view)=>pointFacesCamera(points.find(p=>p.id===id),view,charts,fork,skin.geometry.boundingBox);
    assert.ok(visible("bust-0",front)); assert.equal(visible("bust-180",front),false);
    assert.ok(visible("leftcalf-90",side)); assert.equal(visible("rightcalf-270",side),false);
    skin.geometry.dispose();skin.material.dispose();
  });
}
