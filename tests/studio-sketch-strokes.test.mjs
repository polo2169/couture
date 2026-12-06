import test from "node:test";
import assert from "node:assert/strict";
import { addStrokePoint, appendPieceStroke, closeStroke, finishSketchPiece, hasClosedSketchOutline, pieceStrokes, removePieceStroke } from "../web/studio-sketch-strokes.js";

const draft=(vertices=[],props={})=>({id:"panel",name:"Devant",quantity:1,closed:false,vertices,curves:{},sketchEditing:true,...props});
const stroke=(piece,vertices,curves={},closed=false)=>appendPieceStroke(piece,{vertices,curves,closed}).piece;
const square=[[0,0],[12,0],[12,14],[0,14]];

test("the 37.77 by 5 panel with two retraced sides validates once and keeps its edge references",()=>{
  const vertices=[[0,-.24854],[21.43,-.24854],[37.77,-.24854],[37.77,4.75146],[21.43,4.75146],[0,4.75146]];
  const edge=index=>({kind:"edge",index});
  const rules=[...[[0,"horizontal"],[4,"horizontal"],[3,"horizontal"],[2,"vertical"]].map(([i,type])=>({type,refs:[edge(i)]})),
    {type:"parallel",refs:[edge(1),edge(3)]}];
  const p=draft(vertices,{sketchConstraints:rules,sketchStrokes:[
    {vertices:[vertices[0],vertices[5],vertices[4]],curves:{},closed:false,notches:[{edge:1,fraction:.3}]},
    {vertices:[[0,4.751460000000002],vertices[0]],curves:{},closed:false,sketchConstraints:[{type:"vertical",refs:[edge(0)]}]}
  ]});
  assert.equal(hasClosedSketchOutline(p),true);
  const result=finishSketchPiece(p);
  assert.deepEqual(result.vertices,vertices);
  assert.deepEqual(result.notches,[{edge:4,fraction:.7}]);
  assert.deepEqual(result.sketchConstraints,[...rules,{type:"vertical",refs:[edge(5)]}]);
  assert.equal(result.internalLines,undefined);
  assert.equal(result.closed,true);
});

test("an open outline stays open on the plan, and distinct curves between the same endpoints still enclose cloth",()=>{
  assert.equal(hasClosedSketchOutline(draft(square)),false);
  const a=[0,0], b=[10,0], arch=[[2,-3],[7,-3]], lower=[[8,4],[2,4]];
  let p=stroke(draft([a,b],{curves:{0:arch}}),[b,a],{0:[...arch].reverse()});
  assert.equal(hasClosedSketchOutline(p),false);
  p=stroke(p,[b,a],{0:lower});
  const finished=finishSketchPiece(p);
  assert.equal(hasClosedSketchOutline(p),true);
  assert.deepEqual(finished.vertices,[a,b]);
  assert.deepEqual(finished.curves,{0:arch,1:lower});
  assert.equal(finished.internalLines,undefined);
});

test("a break and a new start keep the original piece and do not add a diagonal",()=>{
  const [a,b,c,d]=square, start=draft([b,c,d],{notches:[{edge:0,fraction:.3}],sketchConstraints:[{type:"vertical",refs:[{kind:"edge",index:0}]}]});
  let result=addStrokePoint(start,null,b);
  assert.equal(result.strokeIndex,1);
  result=addStrokePoint(result.piece,result.strokeIndex,a,[[8,-2],[3,-2]]);
  result=addStrokePoint(result.piece,result.strokeIndex,d);
  const completed=finishSketchPiece(JSON.parse(JSON.stringify(result.piece)));
  assert.deepEqual(completed.vertices,[b,c,d,a]);
  assert.deepEqual(completed.curves,{3:[[3,-2],[8,-2]]});
  assert.equal(completed.id,start.id);assert.equal(completed.closed,true);
  assert.deepEqual(completed.notches,start.notches);assert.deepEqual(completed.sketchConstraints,start.sketchConstraints);
  for(const key of ["sketchStrokes","sketchLoop","sketchEditing"])assert.ok(!(key in completed));
  assert.deepEqual(start.vertices,[b,c,d]);assert.equal(start.sketchStrokes,undefined);
});

test("closed strokes stay in the draft; the selected tail resumes or a new anchor is chosen",()=>{
  let result=addStrokePoint(draft(square.slice(0,2)),null,square[1]);
  assert.equal(result.strokeIndex,0);
  result=addStrokePoint(result.piece,0,square[2]);
  result=addStrokePoint(result.piece,0,square[3]);
  result=addStrokePoint(result.piece,0,square[0]);
  assert.equal(result.strokeIndex,null);
  assert.equal(result.piece.closed,false);assert.equal(pieceStrokes(result.piece)[0].closed,true);
  const newStart=addStrokePoint(result.piece,null,[6,2]);
  const internal=addStrokePoint(newStart.piece,newStart.strokeIndex,[6,12]);
  const complete=finishSketchPiece(internal.piece);
  assert.deepEqual(complete.vertices,square);assert.deepEqual(complete.internalLines,[[[6,2],[6,12]]]);
});

test("isolated points are reusable and never contribute a phantom side to a printed piece",()=>{
  const piece=draft(square.slice(0,3)), first=addStrokePoint(piece,null,[3,3]);
  const changed=addStrokePoint(first.piece,null,[90,90]);
  assert.equal(first.strokeIndex,changed.strokeIndex);assert.equal(pieceStrokes(changed.piece).length,2);
  assert.deepEqual(finishSketchPiece(changed.piece).vertices,square.slice(0,3));
  assert.throws(()=>finishSketchPiece(draft([[3,4]])),/contour/);
});

test("disjoint paths combine into one outer loop; interior curved marks and original labels survive",()=>{
  const [a,b,c,d]=square, inner=[[4,2],[8,3],[7,10]];
  let p=draft([a,b],{internalLines:[{type:"circle",center:[4,7],diameter:2}]});
  p=stroke(p,[d,c]);p=stroke(p,[a,d]);p=stroke(p,[c,b]);
  p=stroke(p,[b,inner[2]],{0:inner[1]});
  p=stroke(p,[[2,2],[3,4]]);
  const out=finishSketchPiece(p);
  assert.deepEqual(out.vertices,square);assert.deepEqual(out.internalLines,[...p.internalLines,[b,inner[1],inner[2]],[[2,2],[3,4]]]);
  assert.deepEqual(pieceStrokes(removePieceStroke(p,1))[1].vertices,[a,d]);
});

test("a chord from a contour vertex is an internal line, including when it joins two contour vertices",()=>{
  const [a,b,c,d]=square;
  let p=draft([a,b,c]);
  p=stroke(p,[c,d,a]);p=stroke(p,[b,d]);p=stroke(p,[c,[7,6]]);
  const out=finishSketchPiece(p);
  assert.deepEqual(out.vertices,square);
  assert.deepEqual(out.internalLines,[[b,d],[c,[7,6]]]);
});

test("a real outer contour can be closed at validation around a smaller closed mark",()=>{
  const p=stroke(draft(square),[[3,3],[5,3],[4,6]],{},true);
  const out=finishSketchPiece(p);
  assert.deepEqual(out.vertices,square);assert.equal(out.internalLines.length,3);
  assert.deepEqual(out.internalLines[2],[[4,6],[3,3]]);
});

test("an exterior stroke cannot be silently closed or discarded when validating",()=>{
  const p=stroke(draft(square,{sketchLoop:true}),[[14,3],[18,4]]);
  assert.throws(()=>finishSketchPiece(p),/Relie les extrémités/);
  assert.deepEqual(finishSketchPiece(removePieceStroke(p,1)).vertices,square);
  assert.throws(()=>finishSketchPiece(draft(square.slice(0,2))),/contour/);
  const rounded=closeStroke(draft([[0,0],[12,0]]),0,[[9,8],[3,8]]);
  assert.deepEqual(finishSketchPiece(rounded.piece).curves[1],[[9,8],[3,8]]);
});

test("a line drawn first inside a future outline becomes a marking while boundary indices follow its successors",()=>{
  const [a,b,c,d]=square;
  const p=stroke(draft([[4,4],a,b,c],{notches:[{edge:1,fraction:.4}],
    finishes:[{type:"hem",id:"h",edge:2,depth:2}],sketchConstraints:[{type:"fix",refs:[{kind:"vertex",index:0}]}]}),[c,d,a]);
  const out=finishSketchPiece(p);
  assert.deepEqual(out.vertices,square);assert.deepEqual(out.internalLines,[[[4,4],a]]);
  assert.equal(out.notches[0].edge,0);assert.deepEqual(out.finishes[0].edges,[1]);
  assert.deepEqual(out.sketchConstraints[0].refs,[{kind:"internalVertex",index:0,slot:0}]);
});

test("an imported piece keeps its reference positions and original edges when an auxiliary stroke restores the gap",()=>{
  const [a,b,c,d]=square;
  const p=stroke(draft([b,c,d],{paper:{vertices:square},paperPositions:[1,2,3],notches:[{edge:1,fraction:.4}]}),[b,a,d]);
  const out=finishSketchPiece(p);
  assert.deepEqual(out.vertices,square);assert.deepEqual(out.paperPositions,[0,1,2,3]);assert.equal(out.notches[0].edge,2);
  assert.throws(()=>removePieceStroke(p,0),/repères/);
});

test("an imported closed shape is editable as another stroke and capacity applies to the whole piece",()=>{
  const p=stroke(draft([[0,0]]),square,{},true);
  assert.deepEqual(pieceStrokes(p),[{vertices:square,curves:{},closed:true}]);
  const next=stroke(p,[[2,3],[3,8]]);
  assert.deepEqual(removePieceStroke(next,0).vertices,[[2,3],[3,8]]);
  assert.deepEqual(removePieceStroke(p,0).vertices,[]);
  const many=draft(Array.from({length:128},(_,i)=>[i,0]));
  assert.throws(()=>addStrokePoint(many,null,[5,6]),/128/);
  assert.throws(()=>addStrokePoint(draft([[0,0]]),0,[0,300]),/250/);
});
