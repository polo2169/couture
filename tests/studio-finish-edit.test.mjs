import test from "node:test";
import assert from "node:assert/strict";
import { copySketch, pasteSketch } from "../web/studio-clipboard-model.js";
import { drawingProject, splitDrawingEdge, removeDrawingVertex } from "../web/custom-drawing-geometry.js";
import { transformSelection } from "../web/studio-transform.js";
import { discardFinishCuts } from "../web/studio-finish-edit.js";

const rect=id=>({id,name:id,vertices:[[0,0],[20,0],[20,30],[0,30]]});
function project() {
  const a=rect("front"),b=rect("back");
  a.finishes=[{id:"hem",type:"hem",edge:2,depth:3},{id:"row",type:"button",position:[4,9],angle:0,
    target:{pieceId:"back",position:[7,10]},closed:true},{id:"p",type:"pocket",position:[9,11],width:6,height:8}];
  return {settings:{customPieces:[a,b],pieceFabrics:{"fabric/front:p-pocket":{kind:"denim",color:"#384858"}}}};
}

test("Une finition aux bords reste sur ses deux moitiés après division et sur le bord fusionné après suppression",()=>{
  const front=project().settings.customPieces[0];
  const split=splitDrawingEdge(front,2,.4);
  assert.deepEqual(split.finishes[0].edges,[2,3]);
  assert.deepEqual(removeDrawingVertex(split,3).finishes[0].edges,[2]);
});

test("Le centre et le repère du panneau en regard suivent une symétrie sans changer le diamètre de la mercerie",()=>{
  const p=project(),[front,back]=p.settings.customPieces;
  const mirror={sx:-1,sy:1,dx:20,dy:0};
  const moved=transformSelection(front,null,mirror);
  assert.deepEqual(moved.finishes[1].position,[16,9]);
  assert.equal(moved.finishes[1].direction,-1);
  assert.deepEqual(moved.finishes[1].target.position,[7,10]);
  const next=drawingProject(p,back,transformSelection(back,null,mirror));
  assert.deepEqual(next.settings.customPieces[0].finishes[1].target.position,[13,10]);
  const remaining=drawingProject(next,next.settings.customPieces[1],null);
  assert.equal(remaining.settings.customPieces[0].finishes[1].target,undefined);
});

test("Les copies emportent les matières des gabarits et lient seulement les fermetures appartenant à la sélection",()=>{
  const p=project(), selection={id:"front",kind:"body"};
  const solo=copySketch(p,selection,["front"]);
  const s=pasteSketch(p,solo,"back").project.settings;
  const first=s.customPieces.at(-1);
  assert.equal(first.finishes[1].target,undefined);
  assert.deepEqual(s.pieceFabrics["fabric/"+first.id+":p-pocket"],s.pieceFabrics["fabric/front:p-pocket"]);
  const duo=pasteSketch(p,copySketch(p,selection,["front","back"]),"back").project.settings;
  const [a,b]=duo.customPieces.slice(-2);
  assert.equal(a.finishes[1].target.pieceId,b.id);
  const remaining=drawingProject({settings:s},first,null);
  assert.equal(remaining.settings.pieceFabrics["fabric/"+first.id+":p-pocket"],undefined);
  assert.ok(remaining.settings.pieceFabrics["fabric/front:p-pocket"]);
});

test("Effacer une finition retire ses coupons placés et son tissu en conservant ceux du panneau",()=>{
  const p=project(), child={id:"front:p-pocket",finishSource:"front"};
  p.settings.placement={base:"old",moves:{"front:1":{x:0,y:0},"front:p-pocket:1":{x:22,y:2}}};
  p.settings.pieceFabrics["fabric/front"]={kind:"canvas"};
  const out=discardFinishCuts(p,{pieces:[rect("front"),child]},{pieces:[rect("front")]});
  assert.deepEqual(out.settings.placement.moves,{"front:1":{x:0,y:0}});
  assert.deepEqual(out.settings.pieceFabrics,{"fabric/front":{kind:"canvas"}});
});

test("Retirer une doublure importée préserve les quantités d’extérieur et d’entoilage",async()=>{
  const {removeNativeLining}=await import("../web/studio-native-lining.js");
  const front=rect("front");
  front.quantity=6;front.paper={quantity:6,pair:true,materialCuts:[{material:"lining",quantity:2,pair:true},
    {material:"fabric",quantity:2,pair:true},{material:"interfacing",quantity:2,pair:true}]};
  const p={settings:{customPieces:[front],pieceFabrics:{"lining/front":{kind:"satin"},"fabric/front":{kind:"canvas"}}}};
  const out=removeNativeLining(p,front,null);
  assert.deepEqual(out.settings.customPieces[0].paper.materialCuts.map(c=>c.material),["fabric","interfacing"]);
  assert.equal(out.settings.customPieces[0].quantity,4);
  assert.equal(out.settings.customPieces[0].paper.quantity,4);
  assert.ok(out.settings.pieceFabrics["fabric/front"]);
  assert.ok(!out.settings.pieceFabrics["lining/front"]);
  assert.equal(front.paper.quantity,6);
});
