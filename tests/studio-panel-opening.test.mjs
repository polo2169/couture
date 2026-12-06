import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPanelOpening } from "../web/studio-panel-opening.js";

const tee=JSON.parse(readFileSync(new URL("../atelier/studio-starter.json",import.meta.url)));
test("zipper is fixed to both new edges with the same physical top and bottom",()=>{
  const cut=createPanelOpening(tee,"front",{mode:"zipper"});
  const [lhs,rhs]=[cut.left,cut.right].map(ref=>cut.project.settings.customPieces.find(p=>p.id===ref.pieceId));
  const zip=lhs.finishes[0];
  assert.equal(zip.target.pieceId,rhs.id);
  for (const [piece,tape] of [[lhs,zip],[rhs,zip.target]]) {
    const i=tape.edges[0];
    const endpoints=[piece.vertices[i],piece.vertices[(i+1)%piece.vertices.length]];
    if (tape.reverse)endpoints.reverse();
    [cut.top,cut.bottom].forEach((point,i)=>assert.ok(point.every((v,k)=>Math.abs(v-endpoints[i][k])<1e-8)));
  }
  assert.equal(cut.project.settings.customSeams.length,tee.settings.customSeams.length);
});

test("matching button rows fit within the real overlap; invalid rows leave the source intact",()=>{
  const original=JSON.stringify(tee);
  const cut=createPanelOpening(tee,"front",{mode:"buttons",count:5,diameter:2,overlap:4});
  const [buttons,holes]=[cut.left,cut.right].map(ref=>cut.project.settings.customPieces.find(p=>p.id===ref.pieceId).finishes[0]);
  assert.equal(buttons.target.holeId,holes.id);assert.equal(buttons.target.pieceId,cut.right.pieceId);
  assert.deepEqual(buttons.position,holes.position);assert.equal(holes.count,5);
  assert.equal(buttons.spacing,holes.spacing);assert.equal(holes.length,2.3);
  assert.equal(cut.left.top[0]-cut.right.top[0],4);
  const one=createPanelOpening(tee,"front",{mode:"buttons",count:1});
  assert.equal(one.project.settings.customPieces[0].finishes[0].position[1],(one.top[1]+one.bottom[1])/2);
  assert.throws(()=>createPanelOpening(tee,"front",{mode:"buttons",diameter:4,overlap:3}),/croisure/);
  assert.equal(JSON.stringify(tee),original);
});
