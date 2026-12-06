import test from "node:test";
import assert from "node:assert/strict";
import { Mesh, Vector2 } from "three";
import { createPanelArrangement } from "../web/studio-arrangement.js";
import { measuredLegGuides } from "../web/studio-leg-arrangement.js";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { fitAnatomicalGeometry } from "../web/mannequin-fit.js";
import { dimensions, mannequinLegLevels, modelBody } from "../web/mannequin-measurements.js";
import { flatSpan } from "../web/garment-scene-trouser-panel.js";

test("front and back trouser panels follow both sides of the measured seat, fork, knee and ankle",()=>{
  const piece={seam:[[0,0],[22,0],[26,22],[21,105],[-2,105],[-6,25]],grain:[[10,38],[10,90]]};
  for (const profile of ["femme","homme","enfant"]) {
    const d=dimensions({profile,garment:"custom"}), body=modelBody(d);
    const {source,geometry}=createMannequinBase(profile);
    fitAnatomicalGeometry(geometry,source,d,body);
    const mesh=new Mesh(geometry), guides=measuredLegGuides(mesh,d);
    const levels=mannequinLegLevels(d), marks={waist:0,hip:-d.hipDepth,crotch:levels.crotch,knee:levels.knee,ankle:levels.ankle};
    function at(zone,face,level) {
      return createPanelArrangement(piece,{zone,face,level,ease:1},d,body,()=>guides).at;
    }
    for (const face of ["front","back"]) {
      const left=at("leftLeg",face,"waist"), right=at("rightLeg",face,"waist");
      for (const [level,y] of Object.entries(marks)) {
        const material=new Vector2(10,-y), a=left(material), b=right(material);
        assert.ok(a.x>3 && b.x< -3);
        assert.ok(Math.abs(a.x+b.x)<1.1 && Math.abs(a.z-b.z)<1.1);
        assert.ok(Math.abs(a.y-y)<.001);
        const placedAtLevel=at("leftLeg",face,level)(new Vector2(10,0));
        assert.ok(Math.abs(placedAtLevel.y-y)<.001 && placedAtLevel.x>3);
        if(face==="front") assert.ok(a.z-at("leftLeg","back","waist")(material).z>d.height*.035);
      }
      for(let y=levels.crotch+8;y>levels.crotch-8;y-=.5) {
        assert.ok(left(new Vector2(10,-y)).distanceTo(left(new Vector2(10,.5-y)))<1.6);
      }
    }
    mesh.material.dispose();geometry.dispose();
  }
});

test("reflecting the paper across X puts the inseam and outseam on corresponding sides and preserves the outward face",()=>{
  const d=dimensions({profile:"homme",garment:"custom"}), body=modelBody(d);
  const {source,geometry}=createMannequinBase(d.profile); fitAnatomicalGeometry(geometry,source,d,body);
  const mesh=new Mesh(geometry), guides=measuredLegGuides(mesh,d);
  const seam=[[0,0],[22,0],[26,22],[22,100],[-3,100],[-7,25]], grain=[[9,40],[9,82]];
  const mirror=path=>path.map(([x,y])=>[-x,y]);
  const pieces=[{seam,grain},{seam:mirror(seam),grain:mirror(grain)}];
  for(const [face,hand,other] of [["front","leftLeg","rightLeg"],["back","rightLeg","leftLeg"]]) {
    const [original,reflected]=pieces.map((piece,i)=>createPanelArrangement(piece,
      {zone:i ? other : hand,face,level:"waist",ease:1},d,body,()=>guides).at);
    for (const y of [20,30,68,99]) {
      const [inner,outer]=flatSpan(seam,y);
      for (const x of [inner,9,outer]) {
        const reference=original(new Vector2(x,y)), copy=reflected(new Vector2(-x,y));
        assert.ok(Math.abs(reference.x+copy.x)<.8 && Math.abs(reference.z-copy.z)<.8);
      }
      if(y>=68) {
        assert.ok(Math.abs(original(new Vector2(outer,y)).x)>Math.abs(original(new Vector2(inner,y)).x)+8);
        assert.ok(Math.abs(reflected(new Vector2(-outer,y)).x)>Math.abs(reflected(new Vector2(-inner,y)).x)+8);
      }
      for(const [at,x] of [[original,9],[reflected,-9]]) {
        const p=at(new Vector2(x,y)), forward=at(new Vector2(x+.1,y)).sub(p), down=at(new Vector2(x,y+.1)).sub(p);
        const normal=down.cross(forward).normalize();
        assert.ok(normal.z*(face==="front" ? 1 : -1)>.55,`${face}, material (${x},${y}), normal ${normal.toArray()}`);
      }
    }
  }
  geometry.dispose();mesh.material.dispose();
});

test("placing a torso panel or a sleeve leaves leg sections unevaluated",()=>{
  const d=dimensions({profile:"femme"}), body=modelBody(d);
  const piece={seam:[[0,0],[12,0],[12,20],[0,20]]};
  for(const zone of ["torso","rightArm"]) {
    const placed=createPanelArrangement(piece,{zone},d,body,()=>assert.fail("Unexpected leg slicing"));
    assert.ok(placed.at(new Vector2(0,0)).toArray().every(Number.isFinite));
  }
});
