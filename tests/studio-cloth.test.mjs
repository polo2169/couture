import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { createStudioCloth } from "../web/studio-cloth.js";
import { studioMesh } from "../web/studio-mesh.js";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { fitAnatomicalGeometry } from "../web/mannequin-fit.js";
import { avatarCollider } from "../web/studio-collider.js";
import { paperSampler, sampleAttribute } from "../web/studio-paper-anchor.js";

function polygon(id, seam) {
  return {id,seam,edgePaths:seam.map((p,i)=>[p,seam[(i+1)%seam.length]])};
}
function coord(panel, paper) {
  const {uv,position} = panel.geometry.attributes;
  for (let i=0; i<uv.count; i++) {
    if (Math.hypot(uv.getX(i)*12-paper[0],uv.getY(i)*-12-paper[1]) < .001)
      return new Vector3().fromBufferAttribute(position,i);
  }
  assert.fail("missing point from paper");
}
function rectangle(id, width) { return polygon(id,[[0,0],[width,0],[width,20],[0,20]]); }

test("la croisure boutonnée garde le pan des boutonnières au-dessus malgré un contact asymétrique",()=>{
  const d=dimensions({profile:"femme",settings:{}}), body=modelBody(d);
  const pieces=[rectangle("buttons",12),rectangle("holes",12)];
  const link={id:"row",type:"button",pieceId:"buttons",targetId:"holes",points:[[11,10]],targetPoints:[[1,10]]};
  const mounts={buttons:{x:-5,ease:1},holes:{x:5,ease:1.1}};
  const collide=p=>p.x < -5 && p.z<19 ? p.setZ(19) : p;
  const cloth=createStudioCloth({pieces,finishLinks:[link]},mounts,d,body,collide);
  const depth=()=>{
    const [below,above]=cloth.panels.map(({geometry},i)=>{
      const xy=i ? link.targetPoints[0] : link.points[0];
      return sampleAttribute(geometry.attributes.position,paperSampler(geometry)(xy),new Vector3()).z;
    });
    return above-below;
  };
  assert.ok(depth()>.04 && depth()<.2);
  cloth.panels[1].previewMount(mounts.holes);
  assert.ok(depth()>.04 && depth()<.2);
  cloth.step();cloth.reset();
  assert.ok(depth()>.04 && depth()<.2);
  for(const panel of cloth.panels)panel.geometry.dispose();
});

test("free cloth falls under gravity and the arrangement can be restored exactly", () => {
  const d=dimensions({profile:"femme"}), pieces=[rectangle("a",12)];
  const sim=createStudioCloth({pieces}, {}, d, modelBody(d));
  const pos=sim.panels[0].geometry.attributes.position;
  const before=pos.array.slice();
  for(let i=0;i<5;i++)sim.step();
  assert.ok(pos.getY(0) < before[1]-3);
  assert.ok(pos.array.every(Number.isFinite));
  sim.reset();
  assert.deepEqual(pos.array,before);
});

test("the unsewn panel clears a bust as a whole and keeps its vertical paper grain", () => {
  const d=dimensions({profile:"femme"});
  const bump = point => {
    if (point.y > 30 && point.z < 24) point.z = 24;
    return point;
  };
  const sim=createStudioCloth({pieces:[rectangle("front",18)]},{},d,modelBody(d),bump);
  const panel=sim.panels[0], top=coord(panel,[0,0]), bottom=coord(panel,[0,20]);
  assert.ok(top.z >= 24);
  assert.ok(Math.abs(top.z-bottom.z) < .001);
  assert.ok(Math.abs(top.distanceTo(bottom)-20) < .001);
});

test("unequally sampled seams join at their selected material ends", () => {
  const pieces=[rectangle("a",14),rectangle("b",19)];
  const seam={a:{pieceId:"a",edge:0}, b:{pieceId:"b",edge:0}};
  const mounts={a:{x:-7},b:{x:7}};
  for (const reverse of [false,true]) {
    const d=dimensions({profile:"femme",settings:{customSeams:[{...seam, reverse}]}});
    const sim=createStudioCloth({pieces,customSeams:[seam]},mounts,d,modelBody(d));
    const [a,b]=sim.panels;
    for(let i=0;i<45;i++)sim.step();
    assert.ok(coord(a,[0,0]).distanceTo(coord(b,[reverse ? 19 : 0,0])) < .1);
    assert.ok(coord(a,[14,0]).distanceTo(coord(b,[reverse ? 0 : 19,0])) < .1);
  }
});

test("the mesh follows changes to the paper and keeps concave openings", () => {
  for (const width of [15,25]) {
    const mesh=studioMesh(polygon("l",[[0,0],[width,0],[width,8],[6,8],[6,20],[0,20]]),2.6);
    let area=0;
    for(let i=0; i<mesh.indices.length; i+=3) {
      const [a,b,c]=mesh.indices.slice(i,i+3).map(index=>mesh.points[index]);
      const signed=((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))*.5;
      assert.ok(signed > 0);
      assert.ok((a.x+b.x+c.x)/3 <= 6 || (a.y+b.y+c.y)/3 <= 8);
      area+=signed;
    }
    assert.ok(Math.abs(area-(width*8+72)) < .001);
  }
});

test("a sewn front and back rest on the shoulders and a longer pattern lowers the hem", () => {
  const d=dimensions({profile:"femme"}),body=modelBody(d);
  const {source,geometry}=createMannequinBase("femme");
  fitAnatomicalGeometry(geometry,source,d,body);
  const outline=[[-26,54],[-24,19],[-15,1],[-9,0],[0,7],[9,0],[15,1],[24,19],[26,54]];
  const joins=[[0,7],[2,5],[5,2],[7,0]].map(([a,b])=>({a:{pieceId:"front",edge:a},b:{pieceId:"back",edge:b}}));
  const collide=avatarCollider(geometry), hems=[];
  for (const extra of [0,6]) {
    const shape=outline.map(([x,y])=>[x,y===54 ? y+extra : y]);
    const pieces=[polygon("front",shape),polygon("back",shape.map(([x,y])=>[x,x===0 ? 2 : y]))];
    const sim=createStudioCloth({pieces,customSeams:joins},{front:{face:"front",ease:2},back:{face:"back",ease:2}},
      d,body,collide);
    for(let i=0;i<100;i++)sim.step();
    const shoulder=coord(sim.panels[0],[-15,1]), hem=coord(sim.panels[0],[-26,54+extra]);
    assert.ok(shoulder.y > body.underarm+8 && shoulder.y < body.neckBase+3, "top falls off the form");
    assert.ok(shoulder.distanceTo(coord(sim.panels[1],[15,1])) < .1);
    assert.ok(hem.y < 0 && hem.y > -d.hipDepth-9-extra);
    hems.push(hem.y);
  }
  assert.ok(hems[0] - hems[1] > 4);
});
