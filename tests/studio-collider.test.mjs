import test from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Float32BufferAttribute, SphereGeometry, Vector3 } from "three";
import { avatarCollider } from "../web/studio-collider.js";
import { clothDisplay } from "../web/studio-cloth-display.js";
import { createMannequinBase } from "../web/mannequin-anatomical.js";
import { dimensions, mannequinLegLevels, modelBody } from "../web/mannequin-measurements.js";
import { fitAnatomicalGeometry } from "../web/mannequin-fit.js";

test("cloth contact on a sloping surface follows its normal", () => {
  const ball = new SphereGeometry(20,72,48);
  const collide = avatarCollider(ball);
  const direction = new Vector3(.3, .7, .4).normalize();
  const point = direction.clone().multiplyScalar(19);
  collide(point);
  assert.ok(Math.abs(point.length() - 20.48) < .15);
  assert.ok(point.clone().normalize().dot(direction) > .999);
  const outside = direction.clone().multiplyScalar(25);
  assert.equal(collide(outside.clone()).distanceTo(outside),0);
  ball.dispose();
});

test("cloth can pass between the fitted legs and rests above the real shoulder", () => {
  const d = dimensions({profile:"femme"});
  const body = modelBody(d), {geometry,source} = createMannequinBase("femme");
  fitAnatomicalGeometry(geometry,source,d,body);
  const collide = avatarCollider(geometry);
  const between = new Vector3(0,mannequinLegLevels(d).knee,0);
  assert.equal(collide(between.clone()).distanceTo(between),0);
  const sample = new Vector3(d.shoulder*.35, 0, 0);
  for (let y = d.neckBase+3; y > body.underarm; y-=.2) {
    sample.y = y;
    const projected = collide(sample.clone(), sample.clone().add(new Vector3(0,.2,0)));
    if (projected.y === y) continue;
    assert.ok(projected.y > y && projected.y > body.underarm+3);
    return;
  }
  assert.fail("no upward shoulder contact");
});

test("the centre of a long cloth edge clears convex skin shared by both faces", () => {
  const panel = new BufferGeometry();
  panel.setAttribute("position",new Float32BufferAttribute([-4,-4,9, 4,-4,9, 4,4,9, -4,4,9],3));
  panel.setIndex([0,1,2, 0,2,3]);
  const sphere = new SphereGeometry(10,48,32);
  const display = clothDisplay(panel,avatarCollider(sphere),1);
  const vertices = display.geometry.attributes.position;
  assert.equal(vertices.count,9);
  const shared = Array.from({length:vertices.count}, (_,i)=>i)
    .find(i=>Math.abs(vertices.getX(i))<.2 && Math.abs(vertices.getY(i))<.2);
  assert.ok(shared !== undefined && vertices.getZ(shared) > 10.2);
  for (let i=0; i<4; i++) panel.attributes.position.setZ(i,16);
  display.update();
  assert.equal(vertices.getZ(shared),16);
  sphere.dispose(); panel.dispose(); display.geometry.dispose();
});
