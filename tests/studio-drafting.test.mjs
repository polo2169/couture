import test from "node:test";
import assert from "node:assert/strict";
import { measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { mirroredPiece, splitPatternEdge } from "../web/studio-drafting.js";

const shape = id => ({id, name:id, closed:true, quantity:1,
  vertices:[[0,0],[20,0],[20,30],[0,30]], curves:{"0":[4,-10]}, notches:[{edge:0,fraction:.75}]});
const ref = (pieceId,edge) => ({pieceId,edge});
const close = (a,b,tolerance=.025) => assert.ok(Math.abs(a-b)<tolerance, a+" vs "+b);

test("Une division courbe conserve le tracé, les crans et les deux moitiés de couture",()=>{
  const a=shape("a"), b=shape("b"), settings={customPieces:[a,b],customSeams:[
    {a:ref("a",0), b:ref("b",2)}, {a:ref("a",1), b:ref("b",3), reverse:false}]};
  const {customPieces:[first,second],customSeams} = splitPatternEdge({settings},"a",0,.25,true).settings;
  assert.equal(first.vertices.length,5);
  assert.equal(second.vertices.length,5);
  assert.equal(a.vertices.length,4);
  assert.equal(first.notches[0].edge,1);
  close(first.notches[0].fraction,2/3);
  const length = measureDrawingEdge(a,0).length;
  close(measureDrawingEdge(first,0).length, length*.25);
  close(measureDrawingEdge(first,1).length,length*.75);
  assert.deepEqual(customSeams,[
    {a:ref("a",0),b:ref("b",3),reverse:true},
    {a:ref("a",1),b:ref("b",2),reverse:true},
    {a:ref("a",2),b:ref("b",4),reverse:false}]);
});

test("Une division à l’intérieur d’une pièce conserve la pince, la marge et la référence papier",()=>{
  const p = shape("p");
  p.paper={vertices:p.vertices};
  p.allowance=1.5;
  const settings={customPieces:[p],customSeams:[{a:ref("p",1),b:ref("p",3),reverse:true}]};
  const {customPieces:[n],customSeams} = splitPatternEdge({settings},"p",3,.2).settings;
  assert.deepEqual(n.paperPositions,[0,1,1.8,2,3,3.2]);
  assert.equal(n.allowance,1.5);
  assert.deepEqual(n.paper,p.paper);
  assert.deepEqual(customSeams,[
    {a:ref("p",1),b:ref("p",5),reverse:true},{a:ref("p",2),b:ref("p",4),reverse:true}]);
});

test("La copie miroir porte ses propres sommets et repères",()=>{
  const p={...shape("p"), internalLines:[[[2,2],[5,4]]]};
  const n=mirroredPiece(p,[20,10]);
  assert.notEqual(n.id,p.id);
  assert.equal(n.quantity,1);
  assert.deepEqual(n.curves[0],[-4,-10]);
  assert.deepEqual(n.internalLines,[[[-2,2],[-5,4]]]);
  n.notches[0].edge=2;
  assert.equal(p.notches[0].edge,0);
});
