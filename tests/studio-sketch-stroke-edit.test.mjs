import test from "node:test";
import assert from "node:assert/strict";
import { addStrokePoint, appendPieceStroke, finishSketchPiece, pieceStrokes } from "../web/studio-sketch-strokes.js";
import { draftPartStroke, moveDraftHandle, removeDraftPart, transformDraftEdge } from "../web/studio-sketch-stroke-edit.js";

const draft=(vertices,props={})=>({id:"panel",name:"Panneau",closed:false,vertices,curves:{},sketchEditing:true,...props});
const part=(kind,stroke,index,slot)=>({kind:"draft"+kind,stroke,index,slot});
const add=(piece,vertices,curves={},extra={})=>appendPieceStroke(piece,{closed:false,vertices,curves,...extra}).piece;
const square=[[0,0],[12,0],[12,16],[0,16]];

test("edit either side of a junction; both tangents follow and fixed points stay put",()=>{
  let p=draft(square.slice(0,3),{curves:{0:[[3,1],[9,1]]}});
  p=add(p,[square[1],[5,7]],{0:[[9,2],[5,4]]});
  assert.equal(draftPartStroke(p,part("Control",1,0,1)).vertices.length,2);
  assert.equal(draftPartStroke(p,part("Control",1,0,2)),null);
  const moved=moveDraftHandle(p,part("Vertex",1,0),[14,2]);
  assert.deepEqual(moved.vertices[1],[14,2]);assert.deepEqual(moved.curves[0][1],[11,3]);
  assert.deepEqual(moved.sketchStrokes[0].vertices[0],[14,2]);assert.deepEqual(moved.sketchStrokes[0].curves[0][0],[11,4]);
  const locked={...p,sketchConstraints:[{type:"fix",refs:[{kind:"vertex",index:1}]}]};
  assert.deepEqual(moveDraftHandle(locked,part("Vertex",1,0),[14,2]).vertices,locked.vertices);
  assert.deepEqual(moveDraftHandle(locked,part("Vertex",1,0),[14,2]).sketchStrokes,p.sketchStrokes);
});

test("deleting an auxiliary handle or a vertex remaps the curves without changing the piece id",()=>{
  const p=add(draft(square),[[2,2],[4,4],[7,4],[9,4]],{0:[[2,1],[3,4]],2:[8,5]});
  const edited=moveDraftHandle(p,part("Control",1,0,1),[3,5]);
  assert.deepEqual(edited.sketchStrokes[0].curves[0][1],[3,5]);
  const noControl=removeDraftPart(edited,part("Control",1,0,1));
  assert.deepEqual(noControl.sketchStrokes[0].curves[0],[2,1]);
  const noPoint=removeDraftPart(noControl,part("Vertex",1,1));
  assert.deepEqual(noPoint.sketchStrokes[0].curves,{1:[8,5]});
  assert.equal(noPoint.id,p.id);assert.equal(noPoint.vertices,p.vertices);
});

test("an open middle edge splits into two strokes of one piece, preserving local and cross-stroke constraints on validation",()=>{
  const p=draft(square,{notches:[{edge:2,fraction:.3}],sketchConstraints:[
    {type:"parallel",refs:[{kind:"edge",index:0},{kind:"edge",index:2}]},{type:"horizontal",refs:[{kind:"edge",index:2}]}]});
  const cut=removeDraftPart(p,part("Edge",0,1));
  assert.deepEqual(cut.vertices,square.slice(0,2));assert.deepEqual(cut.sketchStrokes[0].vertices,square.slice(2));
  assert.equal(cut.sketchStrokes[0].notches[0].edge,0);
  assert.deepEqual(cut.sketchStrokes[0].sketchConstraints[0].refs,[{kind:"edge",index:0}]);
  assert.equal(cut.sketchRelations[0].refs[1].stroke,1);
  const restored=add(add(cut,[square[1],square[2]]),[square[3],square[0]]);
  const out=finishSketchPiece(restored);
  assert.deepEqual(out.vertices,square);assert.deepEqual(out.notches,p.notches);
  assert.deepEqual(out.sketchConstraints,p.sketchConstraints);assert.ok(!out.sketchRelations);
});

test("opening a closed auxiliary rotates its points and preserves surviving curves",()=>{
  const p=add(draft(square),[[2,2],[4,6],[9,7]],{0:[2,4],2:[6,5]},{closed:true});
  const opened=removeDraftPart(p,part("Edge",1,1));
  assert.deepEqual(opened.sketchStrokes[0].vertices,[[9,7],[2,2],[4,6]]);
  assert.deepEqual(opened.sketchStrokes[0].curves,{0:[6,5],1:[2,4]});
  assert.equal(opened.sketchStrokes[0].closed,false);
});

test("restoring a split native contour retains its original paper stations and finish",()=>{
  const p=draft(square,{paper:{vertices:square},paperPositions:[0,1,2,3],finishes:[{id:"h",type:"hem",edges:[0,1,2],depth:2}]});
  const cut=removeDraftPart(p,part("Edge",0,1));
  assert.deepEqual(cut.paperPositions,[0,1]);assert.deepEqual(cut.sketchStrokes[0].paperPositions,[2,3]);
  const out=finishSketchPiece(add(add(cut,[square[3],square[0]]),[square[2],square[1]]));
  assert.deepEqual(out.paperPositions,[0,1,2,3]);assert.deepEqual(out.finishes[0].edges,[0,2]);
});

test("affine edit can swap the endpoints and still move the connected adjacent tangent once",()=>{
  let p=draft([[0,0],[10,0],[10,8]],{curves:{0:[[3,1],[7,2]],1:[[11,1],[11,7]]}});
  p=add(p,[[10,0],[0,0]],{0:[[8,-1],[2,-1]]});
  const reflected=transformDraftEdge(p,part("Edge",1,0),{sx:-1,sy:1,dx:10,dy:0});
  assert.deepEqual(reflected.vertices,[[10,0],[0,0],[10,8]]);
  assert.deepEqual(reflected.curves[1],[[1,1],[11,7]]);
  assert.deepEqual(reflected.sketchStrokes[0].vertices,[[0,0],[10,0]]);
  assert.deepEqual(reflected.sketchStrokes[0].curves[0],[[2,-1],[8,-1]]);
  assert.deepEqual(p.vertices,[[0,0],[10,0],[10,8]]);
});

test("sketch constraints supplied on a pasted stroke follow both main and auxiliary pieces",()=>{
  const rule={type:"fix",refs:[{kind:"vertex",index:0}]};
  const p=add(draft([]),square,{},{closed:true,sketchConstraints:[rule]});
  const next=add(p,[[2,3],[2,8]],{},{sketchConstraints:[rule]});
  assert.deepEqual(finishSketchPiece(next).sketchConstraints,[rule,{type:"fix",refs:[{kind:"internalVertex",index:0,slot:0}]}]);
  const changed=addStrokePoint(next,1,[3,9]).piece;
  assert.deepEqual(pieceStrokes(changed)[1].sketchConstraints,[rule]);
});
