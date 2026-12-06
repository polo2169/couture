import test from "node:test";
import assert from "node:assert/strict";
import { axisFor, mirrorTraceCopy, selectionTrace, sizeTraceLength, traceLength } from "../web/studio-trace-tools.js";
import { internalBounds, mirrorThrough, transformInternal } from "../web/studio-transform.js";
import { internalLinePath } from "../web/studio-shapes.js";

const part={id:"p",kind:"internal",index:0};
const piece={id:"p",name:"Buste",closed:true,vertices:[[0,0],[24,0],[24,24],[0,24]],sheetOrigin:[70,-10],
  internalLines:[[[2,4],[4,10],[6,2],[8,5]]]};
const project={settings:{customPieces:[piece]}}, layouts=new Map([["p",piece.sheetOrigin]]);

test("un axe à deux points distincts reflète une Bézier seule, sans transformer le panneau",()=>{
  assert.equal(axisFor("points",[[1,1],[1,1]]),null);
  const matrix=mirrorThrough([0,0],[10,10]);
  const result=mirrorTraceCopy(project,piece,part,matrix,"internal",layouts);
  const panel=result.project.settings.customPieces[0];
  assert.deepEqual(panel.internalLines[1],[[4,2],[10,4],[2,6],[5,8]]);
  assert.equal(panel.vertices,piece.vertices);
  assert.equal(panel.internalLines[0],piece.internalLines[0]);
  assert.equal(piece.internalLines.length,1);
});

test("une copie libre peut traverser le bord et conserve sa position sur la feuille",()=>{
  const matrix=mirrorThrough([-10,2],[-10,12]);
  const s=mirrorTraceCopy(project,piece,part,matrix,"detached",layouts).project.settings;
  const copy=s.customPieces[1];
  assert.equal(copy.closed,false);
  const local=selectionTrace(copy,{kind:"edge",index:0});
  for (const [i,[x,y]] of piece.internalLines[0].entries()) {
    assert.ok(Math.abs(local[i][0]+copy.sheetOrigin[0]-(70-20-x))<1e-8);
    assert.ok(Math.abs(local[i][1]+copy.sheetOrigin[1]-(-10+y))<1e-8);
  }
  assert.equal(s.customPieces[0].internalLines.length,1);
});

test("une cote de longueur sur un S conserve le point de départ et les autres tracés",()=>{
  const next=sizeTraceLength(piece,part,18);
  assert.ok(Math.abs(traceLength(next.internalLines[0])-18)<.001);
  assert.deepEqual(next.internalLines[0][0],piece.internalLines[0][0]);
  assert.equal(next.vertices,piece.vertices);
  assert.ok(Math.abs(traceLength({type:"circle",diameter:2})-Math.PI*2)<1e-8);
  assert.throws(()=>sizeTraceLength(piece,part,0));
});

test("le miroir oblique d’une ellipse garde ses axes tangents dans le SVG et après collage",()=>{
  const original={type:"ellipse",center:[4,8],radii:[4,1]}, angle=Math.PI/8;
  const m=mirrorThrough([0,0],[Math.cos(angle),Math.sin(angle)]);
  const oval=transformInternal(original,m);
  assert.deepEqual(oval.radii,[4,1]);assert.equal(oval.angle,45);
  const bounds=internalBounds(oval);
  assert.ok(Math.abs(bounds.width-Math.sqrt(34))<.00001);
  assert.ok(internalLinePath(oval).includes(" 45 1 1 "));
  const returned=transformInternal(oval,m);
  assert.deepEqual(returned.radii,[4,1]);assert.equal(returned.angle,undefined);
  const panel={...piece,internalLines:[original]}, model={settings:{customPieces:[panel]}};
  const copy=mirrorTraceCopy(model,panel,part,m,"detached",layouts).project.settings.customPieces[1];
  assert.equal(copy.closed,true);assert.ok(copy.vertices.length>=8);
});
