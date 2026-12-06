import test from "node:test";
import assert from "node:assert/strict";
import { Float32BufferAttribute, BufferGeometry, Vector2, Vector3 } from "three";
import { clothGrip } from "../web/studio-cloth-grip.js";

test("la prise suit le tissu choisi et relâche les particules sans impulsion",()=>{
  const geometry=new BufferGeometry();
  geometry.setAttribute("uv",new Float32BufferAttribute([0,0,.1,0,1,1],2));
  const panels=[{id:"front",geometry,offset:0},{id:"back",geometry,offset:9}];
  const positions=new Float32Array(18),previous=positions.slice(),supports=positions.slice().fill(1);
  const grip=clothGrip(panels,positions,previous,supports);
  assert.equal(grip.grab("back",new Vector2(0,0),new Vector3()),true);
  grip.move(new Vector3(3,4,0));
  for(let i=0;i<50;i++) grip.apply();
  assert.ok(Math.abs(positions[9]-3)<.001 && Math.abs(positions[10]-4)<.001);
  assert.equal(positions[0],0); assert.equal(positions[15],0);
  assert.deepEqual(positions,previous);
  assert.equal(supports[0],1);assert.equal(supports[9],0);
  grip.release(); const released=positions.slice();
  grip.move(new Vector3(-12,10,0));grip.apply();
  assert.deepEqual(positions,released);
});
