import test from "node:test";
import assert from "node:assert/strict";
import { boxCorners, cornerTransform } from "../web/studio-resize.js";
import { selectionBounds, transformSelection } from "../web/studio-transform.js";

const box = {x:-4,y:3,width:16,height:8};
const corners = boxCorners(box);
const mapped = ([x,y],{sx,sy,dx,dy}) => [sx*x+dx,sy*y+dy];

test("each corner remains attached to the pointer while its opposite stays fixed",()=>{
  for (const [i,corner] of corners.entries()) {
    const fixed=corners[(i+2)%4], target=[corner[0]+2,corner[1]+3];
    const transform=cornerTransform(box,i,target,false);
    assert.deepEqual(mapped(fixed,transform),fixed);
    assert.deepEqual(mapped(corner,transform),target);
  }
});

test("proportional corner scaling follows the pointer projection onto the diagonal",()=>{
  const piece={vertices:[[-4,3],[12,3],[12,11],[-4,11]],closed:true,curves:{1:[[16,3],[16,11]]}};
  const bounds=selectionBounds(piece), handle=boxCorners(bounds)[2], fixed=boxCorners(bounds)[0];
  const matrix=cornerTransform(bounds,2,[handle[0]+5,handle[1]-1],true);
  assert.equal(matrix.sx,matrix.sy);
  const resized=selectionBounds(transformSelection(piece,{kind:"body"},matrix));
  assert.deepEqual(boxCorners(resized)[0],fixed);
  assert.ok(Math.abs(resized.width/resized.height-bounds.width/bounds.height)<1e-5);
});

test("dragging across the fixed corner cannot reflect or collapse the piece",()=>{
  for (const proportional of [true,false]) {
    const matrix=cornerTransform(box,0,[100,100],proportional);
    assert.ok(matrix.sx>0 && matrix.sy>0);
    mapped(corners[2],matrix).forEach((value,k)=>assert.ok(Math.abs(value-corners[2][k])<1e-10));
  }
  assert.equal(cornerTransform({...box,width:0},1,[4,3],false),null);
  assert.equal(cornerTransform(box,-1,[0,0],false),null);
});
