import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { copySketch, pasteSketch } from "../web/studio-clipboard-model.js";
import { splitDrawingEdge, drawingProject } from "../web/custom-drawing-geometry.js";
import { finishSketchPiece } from "../web/studio-sketch-strokes.js";
import { dimensionKey, dimensionLength, findDimensionLink, removeDimensionLink, resolveDimensionLinks, setDimensionLink } from "../web/studio-dimension-links.js";

const panel=(id,width=10,height=5)=>({id,name:id,vertices:[[0,0],[width,0],[width,height],[0,height]],closed:true,quantity:1});
const project=(...customPieces)=>({settings:{customPieces}});
const edge=(pieceId,index=0)=>({pieceId,kind:"edge",index});
const internal=(pieceId,index=0)=>({pieceId,kind:"internal",index});
const apply=(p,id,change)=>{
  const prior=p.settings.customPieces.find(x=>x.id===id);
  return resolveDimensionLinks(p,drawingProject(p,prior,change(prior)));
};
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.001,`${actual} ≠ ${expected}`);

test("a sleeve length follows both curved armscyes with ease through reload and later grading",()=>{
  const front={...panel("front"),curves:{0:[[2,-5],[6,-8]]}},back={...panel("back"),curves:{0:[5,-7]}};
  const source=project(front,back,panel("sleeve"),panel("collar"));
  let state=setDimensionLink(source,{name:"Tête de manche",target:edge("sleeve"),sources:[edge("front"),edge("back")],factor:.95,offset:1.75});
  assert.ok(dimensionLength(state,edge("sleeve"))>22);
  state=setDimensionLink(state,{target:edge("collar"),sources:[edge("sleeve")],factor:.5});
  const loaded=JSON.parse(JSON.stringify(state)), link=findDimensionLink(loaded,edge("sleeve"));
  assert.equal(link.name,"Tête de manche");
  const next=apply(loaded,"front",p=>({...p,curves:{0:[[1,-9],[6,-12]]}}));
  near(dimensionLength(next,edge("sleeve")),(dimensionLength(next,edge("front"))+dimensionLength(next,edge("back")))*.95+1.75);
  near(dimensionLength(next,edge("collar")),dimensionLength(next,edge("sleeve"))*.5);
  assert.equal(source.settings.customPieces[2].vertices[1][0],10);
  assert.equal(resolveDimensionLinks(loaded,next),next);
});

test("supports a source on the same piece sharing the target endpoint",()=>{
  const source=project(panel("front",10,8));
  const result=setDimensionLink(source,{sources:[edge("front",1)],target:edge("front",0),offset:4});
  near(dimensionLength(result,edge("front",1)),8);
  near(dimensionLength(result,edge("front",0)),12);
  assert.deepEqual(result.settings.customPieces[0].vertices[1],[10,0]);
});

test("target notches and outline preserve the curve while geometry scales",()=>{
  const sleeve={...panel("sleeve"),curves:{0:[[2,-1],[7,-2]]},notches:[{edge:0,fraction:.4}]};
  const result=setDimensionLink(project(panel("front",19),sleeve),{sources:[edge("front")],target:edge("sleeve")});
  near(dimensionLength(result,edge("sleeve")),19);
  assert.ok(result.settings.customPieces[1].curves[0][1][0]>7);
  near(result.settings.customPieces[1].notches[0].fraction,sleeve.notches[0].fraction);
});

test("cycles, impossible formulas and incompatible shared endpoints do not alter earlier geometry",()=>{
  const p=setDimensionLink(project(panel("front"),panel("sleeve"),panel("cuff")),{target:edge("sleeve"),sources:[edge("front")]});
  const chain=setDimensionLink(p,{target:edge("cuff"),sources:[edge("sleeve")]});
  assert.throws(()=>setDimensionLink(chain,{target:edge("front"),sources:[edge("cuff")]}),/circulaire/);
  assert.throws(()=>setDimensionLink(chain,{target:edge("sleeve"),sources:[edge("front")],offset:-20}),/longueur/);
  assert.throws(()=>setDimensionLink(chain,{target:edge("front",1),sources:[edge("front",0),edge("front",2)]}),/incompatible/);
  assert.equal(chain.settings.dimensionLinks.length,2);
});

test("detaching a target or removing its source freezes the last driven length",()=>{
  const p=setDimensionLink(project(panel("front",15),panel("collar")),{target:edge("collar"),sources:[edge("front")],factor:.6});
  const independent=removeDimensionLink(p,edge("collar"));
  assert.equal(independent.settings.dimensionLinks,undefined);
  near(dimensionLength(apply(independent,"front",v=>({...v,vertices:panel("front",8).vertices})),edge("collar")),9);
  const next=apply(p,"front",()=>null);
  near(dimensionLength(next,edge("collar")),9);
  assert.equal(findDimensionLink(next,edge("collar")),undefined);
});

test("references follow surviving edge indices and a sketch edge can become a finished internal line",()=>{
  let model=project(panel("front"),panel("sleeve"));
  model=setDimensionLink(model,{target:edge("sleeve"),sources:[edge("front",2)]});
  const divided=apply(model,"front",before=>splitDrawingEdge(before,0,.5));
  assert.equal(findDimensionLink(divided,edge("sleeve")).sources[0].index,3);
  const sketch={...panel("sketch"),closed:false,sketchLoop:true,sketchEditing:true,
    sketchStrokes:[{vertices:[[2,1],[5,4]],closed:false}]};
  const ref={pieceId:"sketch",kind:"draftEdge",stroke:1,index:0};
  const start=setDimensionLink(project(sketch,panel("sleeve")),{target:edge("sleeve"),sources:[ref]});
  const finished=apply(start,"sketch",finishSketchPiece);
  assert.deepEqual(findDimensionLink(finished,edge("sleeve")).sources,[internal("sketch")]);
});

test("a pasted group links only its copies; copying an isolated garment piece is independent",()=>{
  const p=setDimensionLink(project(panel("front",12),panel("collar")),{target:edge("collar"),sources:[edge("front")]});
  const ids=["front","collar"], payload=copySketch(p,{kind:"body",id:"front"},ids);
  const dup=pasteSketch(p,payload,null);
  assert.equal(dup.project.settings.dimensionLinks.length,2);
  assert.deepEqual(findDimensionLink(dup.project,edge(dup.pieceIds[1])).sources,[edge(dup.pieceIds[0])]);
  assert.equal(copySketch(p,{kind:"body",id:"collar"},[]).dimensionLinks,undefined);
});

test("a legacy project, an unrelated placement edit and a dimension key alias remain stable",()=>{
  const base=project(panel("front"));
  assert.equal(resolveDimensionLinks(null,base),base);
  assert.equal(dimensionKey({id:"front",kind:"draftEdge",stroke:0,index:0}),dimensionKey(edge("front")));
  const p=setDimensionLink(project(panel("front"),panel("sleeve")),{target:edge("sleeve"),sources:[edge("front")]});
  const staged={...p,settings:{...p.settings,customMounts:{front:{x:1}}}};
  assert.equal(resolveDimensionLinks(p,staged),staged);
});

test("subdividing a source retains a sum; cutting the target frees its two halves",async()=>{
  const {splitPatternEdge}=await import("../web/studio-drafting.js");
  const {splitStudioPanel}=await import("../web/studio-panel-split.js");
  const original=project({...panel("front"),curves:{0:[5,-2]}},panel("sleeve"));
  const state=setDimensionLink(original,{target:edge("sleeve"),sources:[edge("front")]});
  const divide=resolveDimensionLinks(state,splitPatternEdge(state,"front",0,.4));
  assert.deepEqual(findDimensionLink(divide,edge("sleeve")).sources,[edge("front"),edge("front",1)]);
  const cut=splitStudioPanel(state,"front",{axis:5});
  const split=resolveDimensionLinks(state,cut.project);
  const formula=findDimensionLink(split,edge("sleeve"));
  assert.equal(formula.sources.length,2);
  assert.deepEqual(new Set(formula.sources.map(s=>s.pieceId)),new Set(["front",cut.right.pieceId]));
  near(dimensionLength(split,edge("sleeve")),formula.sources.reduce((sum,r)=>sum+dimensionLength(split,r),0));
  const freed=resolveDimensionLinks(state,splitPatternEdge(state,"sleeve",0,.5));
  assert.equal(findDimensionLink(freed,edge("sleeve")),undefined);
});

test("linked curves refuse out-of-range coefficients before sampling the scaled curve",()=>{
  const front=panel("front"),sleeve={...panel("sleeve"),curves:{0:[5,-7]}};
  assert.throws(()=>setDimensionLink(project(front,sleeve),{target:edge("sleeve"),sources:[edge("front")],factor:1e12}),/250 cm/);
});

test("front and back sleeve-cap curves can follow the two real armscyes independently",()=>{
  const tee=JSON.parse(readFileSync(new URL("../atelier/studio-starter.json",import.meta.url)));
  const sleeveFront=edge("sleeve-left",1),sleeveBack=edge("sleeve-left",2);
  let result=setDimensionLink(tee,{name:"Tête de manche devant",target:sleeveFront,sources:[edge("front",1)]});
  result=setDimensionLink(result,{name:"Tête de manche dos",target:sleeveBack,sources:[edge("back",1)]});
  result=apply(result,"front",p=>({...p,curves:{...p.curves,1:[-16,20]}}));
  near(dimensionLength(result,sleeveFront),dimensionLength(result,edge("front",1)));
  near(dimensionLength(result,sleeveBack),dimensionLength(result,edge("back",1)));
  assert.ok(dimensionLength(result,sleeveFront)-dimensionLength(result,sleeveBack)>1);
});
