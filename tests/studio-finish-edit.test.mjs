import test from "node:test";
import assert from "node:assert/strict";
import { copySketch, pasteSketch } from "../web/studio-clipboard-model.js";
import { drawingProject, splitDrawingEdge, removeDrawingVertex } from "../web/custom-drawing-geometry.js";
import { transformSelection } from "../web/studio-transform.js";
import { discardFinishCuts, removeStudioFinish } from "../web/studio-finish-edit.js";
import { finishLabel, finishProperties } from "../web/studio-finish-types.js";
import { collarBackOptions, necklineEdge } from "../web/studio-neckline.js";
import { splitPatternEdge } from "../web/studio-drafting.js";
import { applySketchModification } from "../web/studio-sketch-modify.js";

const rect=id=>({id,name:id,vertices:[[0,0],[20,0],[20,30],[0,30]]});
function project() {
  const a=rect("front"),b=rect("back");
  a.finishes=[{id:"hem",type:"hem",edge:2,depth:3},{id:"row",type:"button",position:[4,9],angle:0,
    target:{pieceId:"back",position:[7,10]},closed:true},{id:"p",type:"pocket",position:[9,11],width:6,height:8}];
  return {settings:{customPieces:[a,b],pieceFabrics:{"fabric/front:p-pocket":{kind:"denim",color:"#384858"}}}};
}

test("Le col complet conserve son parcours dos après les opérations de patronage et les copies groupées",()=>{
  const setup=project(),[front,back]=setup.settings.customPieces;
  front.finishes=[{type:"collar",id:"col",shape:"round",edge:0,backNeck:{pieceId:back.id,edges:[0,1]}}];
  const neck=p=>p.settings.customPieces[0].finishes[0].backNeck;
  const cut=splitPatternEdge(setup,back.id,0,.4);
  assert.deepEqual(neck(cut).edges,[0,1,2]);
  const divided=cut.settings.customPieces[1];
  assert.deepEqual(neck(drawingProject(cut,divided,removeDrawingVertex(divided,1))).edges,[0,1]);
  const corner=applySketchModification(setup,back.id,{id:back.id,kind:"vertex",index:1},"chamfer",1);
  assert.deepEqual(neck(corner.project).edges,[0,1,2]);
  assert.equal(neck(drawingProject(setup,back,null)),undefined);
  const selection={id:front.id,kind:"body"};
  const clone=ids=>pasteSketch(setup,copySketch(setup,selection,ids),front.id).project.settings.customPieces;
  assert.equal(clone([front.id]).at(-1).finishes[0].backNeck,undefined);
  const copies=clone([front.id,back.id]);
  assert.equal(copies.at(-2).finishes[0].backNeck.pieceId,copies.at(-1).id);
  assert.deepEqual(neck(setup),{pieceId:"back",edges:[0,1]});
});

test("les deux rubans d’un zip suivent leurs bords subdivisés et les copies groupées",()=>{
  const setup=project(),[front,back]=setup.settings.customPieces;
  front.finishes=[{id:"zip",type:"zipper",edges:[1],target:{pieceId:back.id,edges:[3]},zipPosition:.2}];
  const divided=splitPatternEdge(splitPatternEdge(setup,back.id,3,.6),front.id,1,.4);
  const zip=divided.settings.customPieces[0].finishes[0];
  assert.deepEqual(zip.edges,[1,2]);assert.deepEqual(zip.target.edges,[3,4]);
  assert.deepEqual(drawingProject(setup,back,null).settings.customPieces[0].finishes,[]);
  const selection={id:front.id,kind:"body"};
  const copied=ids=>pasteSketch(setup,copySketch(setup,selection,ids),front.id).project.settings.customPieces;
  assert.deepEqual(copied([front.id]).at(-1).finishes,[]);
  const pair=copied([front.id,back.id]);
  assert.equal(pair.at(-2).finishes[0].target.pieceId,pair.at(-1).id);
  const turned={...back,vertices:back.vertices.map(([x,y])=>[-x,-y])};
  const rotated=drawingProject(setup,back,turned).settings.customPieces[0].finishes[0];
  assert.equal(rotated.target.reverse,true);
  assert.equal(rotated.reverse,undefined);
});

test("Une finition aux bords reste sur ses deux moitiés après division et sur le bord fusionné après suppression",()=>{
  const front=project().settings.customPieces[0];
  const split=splitDrawingEdge(front,2,.4);
  assert.deepEqual(split.finishes[0].edges,[2,3]);
  assert.deepEqual(removeDrawingVertex(split,3).finishes[0].edges,[2]);
});

test("Supprimer une rangée de boutonnières détache ses boutons et préserve les autres rangées",()=>{
  const p=project(),[front,back]=p.settings.customPieces;
  back.finishes=[{type:"buttonhole",id:"holes"},{type:"buttonhole",id:"extra"}];
  front.finishes[1].target.holeId="holes";
  front.finishes[1].buttonStates=[true];
  const next=removeStudioFinish(p,"back","holes");
  assert.deepEqual(next.settings.customPieces[1].finishes,[back.finishes[1]]);
  assert.deepEqual(next.settings.customPieces[0].finishes[1],{id:"row",type:"button",position:[4,9],angle:0});
  assert.equal(front.finishes[1].target.holeId,"holes");
  assert.equal(removeStudioFinish(next,"back","holes"),next);
});

test("La surpiqûre conserve les deux moitiés du bord et la longueur totale dans les propriétés",()=>{
  const front=rect("front");
  front.finishes=[{id:"top",name:"Bas du devant",type:"topstitch",edge:2,rows:2,spacing:.4}];
  const split=splitDrawingEdge(front,2,.25);
  const stitch=split.finishes[0];
  assert.deepEqual(stitch.edges,[2,3]);
  assert.equal(finishLabel(stitch),"Bas du devant");
  const metrics=Object.fromEntries(finishProperties(stitch,{edgeLengths:[20,30,5,15,30]}));
  assert.deepEqual([metrics["Longueur de bord"],metrics["Longueur de point"],metrics.Rangs],["20 cm","0,4 cm",2]);
});

test("Le col complet retrouve l’encolure dos entre les épaules cousues, même divisée et renommée",()=>{
  const path=[[-22,58],[-23,21],[-18,2],[-8,0],[8,0],[18,2],[23,21],[22,58]];
  const panel=(id,name,seam)=>{
    const edgePaths=seam.map((p,i)=>[p,seam[(i+1)%seam.length]]);
    return {id,name,seam,edgePaths,edgeLengths:edgePaths.map(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1]))};
  };
  const front=panel("f","Corsage",path),back=panel("b","Pièce 2",[...path.slice(0,4),[0,2],...path.slice(4)]);
  const yoke=panel("yoke","Empiècement dos",path);
  const settings={customSeams:[{a:{pieceId:"f",edge:2},b:{pieceId:"b",edge:5}},{a:{pieceId:"b",edge:2},b:{pieceId:"f",edge:4}}]};
  assert.equal(necklineEdge(front),3);
  const [suggested]=collarBackOptions(front,[3],[{...back,fold:true},yoke,back],settings);
  assert.equal(suggested.panel.id,back.id);
  assert.deepEqual(suggested.edges,[3,4]);
  assert.deepEqual(collarBackOptions({...front,fold:true},[3],[back],settings),[]);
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
