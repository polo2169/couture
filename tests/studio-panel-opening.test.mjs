import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPanelOpening } from "../web/studio-panel-opening.js";
import { drawingProject, measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { collarBackOptions, frontNecklineEdges, otherFrontOptions } from "../web/studio-neckline.js";

const tee=JSON.parse(readFileSync(new URL("../atelier/studio-starter.json",import.meta.url)));
test("proposer l’encolure complète sur les deux pans du tee-shirt ouvert, y compris les retours des pattes",()=>{
  for(const mode of ["zipper","buttons"]){
    const {project,left,right}=createPanelOpening(tee,"front",{mode});
    const panels=project.settings.customPieces.map(p=>{
      const edges=p.vertices.map((_,i)=>measureDrawingEdge(p,i));
      return {id:p.id,name:"Pièce",seam:p.vertices,edgePaths:edges.map(e=>e.points),edgeLengths:edges.map(e=>e.length)};
    });
    for(const [self,opposite] of [[left,right],[right,left]]){
      const front=panels.find(p=>p.id===self.pieceId), others=panels.filter(p=>p!==front);
      const edges=frontNecklineEdges(front,others,project.settings);
      const [back]=collarBackOptions(front,edges,others,project.settings);
      assert.equal(back.panel.id,"back");assert.deepEqual(back.edges,[3]);
      const [mate]=otherFrontOptions(front,edges,back.panel,back.edges,others,project.settings);
      assert.equal(mate.panel.id,opposite.pieceId);assert.ok(mate.score);
      const run=panel=>panel===left ? (mode==="buttons" ? [4,5] : [4]) : (mode==="buttons" ? [7,0] : [0]);
      assert.deepEqual(edges,run(self));assert.deepEqual(mate.edges,run(opposite));
    }
  }
});
test("ouvrir le devant conserve un seul col complet retouché et habille les deux pans",()=>{
  const project=structuredClone(tee), front=project.settings.customPieces[0];
  const collar={id:"col",type:"collar",shape:"point",edge:3,backNeck:{pieceId:"back",edges:[3]},
    contourEdits:{leaf:[[0,1.2],[0,0],[0,0],[0,0],[0,0]]}};
  front.finishes=[collar];
  for(const mode of ["zipper","buttons"]){
    const {project:out,left,right}=createPanelOpening(project,front.id,{mode});
    const find=id=>out.settings.customPieces.find(p=>p.id===id);
    const f=find(left.pieceId).finishes.find(f=>f.type==="collar");
    assert.equal(out.settings.customPieces.flatMap(p=>p.finishes??[]).filter(f=>f.type==="collar").length,1);
    assert.equal(f.otherFront.pieceId,right.pieceId);
    assert.deepEqual(f.contourEdits,collar.contourEdits);
    const edgeEnds=(p,edges)=>[p.vertices[edges[0]],p.vertices[(edges.at(-1)+1)%p.vertices.length]];
    assert.deepEqual(edgeEnds(find(left.pieceId),f.edges).at(-1),left.top);
    assert.deepEqual(edgeEnds(find(right.pieceId),f.otherFront.edges)[0],right.top);
    const withoutMate=drawingProject(out,find(right.pieceId),null).settings.customPieces[0].finishes.find(f=>f.type==="collar");
    assert.equal(withoutMate.otherFront,undefined);
    assert.equal(withoutMate.backNeck,undefined);
  }
});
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
