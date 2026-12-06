import test from "node:test";
import assert from "node:assert/strict";
import { drawingControlPoints, drawingProject, measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { mirroredPiece } from "../web/studio-drafting.js";
import { copySketch, decodeSketch, encodeSketch, pasteSketch } from "../web/studio-clipboard-model.js";
import { applySketchModification } from "../web/studio-sketch-modify.js";
import { internalLinePath, internalLineLabel } from "../web/studio-shapes.js";
import { selectionBounds, internalBounds, mirrorTransform, sizeTransform, transformInternal, transformSelection, transformSubject } from "../web/studio-transform.js";
import { mirrorSketchCopy, mirrorWholePanel } from "../web/studio-mirror-copy.js";

const close = (x,y,tolerance=1e-5) => assert.ok(Math.abs(x-y) <= tolerance,`${x} ≠ ${y}`);
const rect = {id:"front",vertices:[[0,0],[20,0],[20,15],[0,15]],closed:true};

test("pending strokes and attached guides move with their panel across scale, mirror and clipboard",()=>{
  const piece={...rect,name:"Devant",closed:false,sketchLoop:true,sketchEditing:true,sheetOrigin:[30,5],
    curves:{3:[[-4,15],[-4,0]]},
    sketchStrokes:[{vertices:[[23,2],[26,5]],curves:{0:[[24,2],[25,4]]},closed:false}],
    sketchGuides:[{sketchRole:"text",sketchText:"Pli",vertices:[[28,-2]],curves:{},closed:false},
      {sketchRole:"projection",vertices:[[5,0],[8,2]],curves:{0:[9,3]},closed:false}]};
  const original=structuredClone(piece);
  assert.deepEqual(selectionBounds(piece),{x:-3,y:0,width:29,height:15});
  assert.deepEqual(drawingControlPoints(piece).at(-1),[9,3]);
  const matrix={sx:2,sy:.5,dx:1,dy:2};
  const next=transformSelection(piece,null,matrix);
  assert.deepEqual(next.sketchStrokes[0].curves[0],[[49,3],[51,4]]);
  assert.deepEqual(next.sketchGuides[0].vertices,[[57,1]]);
  assert.deepEqual(next.sketchGuides[1].curves[0],[19,3.5]);
  assert.equal(next.sketchGuides[0].sketchText,"Pli");
  assert.equal(transformSelection(piece,{kind:"edge",index:0},matrix).sketchStrokes,piece.sketchStrokes);
  const mirrored=mirroredPiece(piece,[0,0]);
  assert.deepEqual(mirrored.sketchStrokes[0].curves[0],[[-24,2],[-25,4]]);
  assert.deepEqual(mirrored.sketchGuides[0].vertices,[[-28,-2]]);
  assert.equal(mirrored.sketchEditing,undefined);

  const project={settings:{customPieces:[piece]}}, selection={id:piece.id,kind:"body"};
  const clip=decodeSketch(encodeSketch(copySketch(project,selection)));
  const copy=pasteSketch(project,clip,piece.id,null,[100,80]).project.settings.customPieces.at(-1);
  assert.equal(copy.sketchEditing,undefined);
  assert.equal(copy.sketchLoop,true);
  assert.deepEqual(copy.sheetOrigin,[88.5,72.5]);
  assert.deepEqual(copy.sketchGuides,piece.sketchGuides);
  copy.sketchStrokes[0].vertices[0][0]=200;
  assert.deepEqual(piece,original);
  const array=applySketchModification(project,piece.id,selection,"circular-pattern",
    {center:[0,0],count:2,angle:180},new Map([[piece.id,piece.sheetOrigin]]));
  const repeated=array.project.settings.customPieces.at(-1);
  assert.equal(repeated.sketchEditing,undefined);
  assert.equal(repeated.sketchLoop,true);
  assert.deepEqual(repeated.sketchGuides[0].vertices[0].map((v,k)=>v+repeated.sheetOrigin[k]),[2,7]);
  assert.deepEqual(project.settings.customPieces[0],original);
});

test("mirroring a working panel maps axis constraints on local strokes and on split junctions",()=>{
  const piece={id:"p",closed:false,sketchLoop:true,vertices:[[0,0],[12,0],[12,8],[0,8]],
    sketchConstraints:[{type:"vertical",refs:[{kind:"edge",index:3}]}],
    sketchStrokes:[{closed:false,vertices:[[3,0],[6,0]],sketchConstraints:[{type:"horizontal",refs:[{kind:"edge",index:0}]}]}],
    sketchRelations:[{type:"horizontal",refs:[{kind:"vertex",index:1,stroke:0},{kind:"vertex",index:1,stroke:1}]}]};
  const copy=transformSelection(piece,null,{sx:0,sy:0,cross:1,dx:0,dy:0});
  assert.equal(copy.closed,false);
  assert.equal(copy.sketchConstraints[0].type,"horizontal");
  assert.equal(copy.sketchStrokes[0].sketchConstraints[0].type,"vertical");
  assert.equal(copy.sketchRelations[0].type,"vertical");
  const skew={...piece,sketchConstraints:[],sketchStrokes:[{closed:false,vertices:[[0,0],[1,-1]]}],
    vertices:[[0,0],[1,1],[0,2]],sketchRelations:[{type:"perpendicular",refs:[{stroke:0,kind:"edge",index:0},{stroke:1,kind:"edge",index:0}]}]};
  assert.throws(()=>transformSelection(skew,null,{sx:2,sy:1,dx:0,dy:0}),/contrainte entre deux tracés/);
});

test("dimensions follow true quadratic and cubic extrema, including stationary degeneracies",()=>{
  assert.deepEqual(internalBounds([[0,0],[5,30],[10,0]]),{x:0,y:0,width:10,height:15});
  assert.deepEqual(internalBounds([[0,0],[0,40],[10,40],[10,0]]),{x:0,y:0,width:10,height:30});
  const s = internalBounds([[0,0],[7,10],[13,-10],[20,0]]);
  close(s.height,10/Math.sqrt(3));
  close(s.y,-5/Math.sqrt(3));
  const closed = {...rect,curves:{3:[[-20,15],[-20,0]]}};
  assert.deepEqual(selectionBounds(closed),{x:-15,y:0,width:35,height:15});
  assert.deepEqual(selectionBounds({...closed,closed:false}),{x:0,y:0,width:20,height:15});
});

test("resizing preserves edge refs, physical notch position and editable marks",()=>{
  const circle = {type:"circle",center:[6,6],diameter:2};
  const source = {...rect,curves:{0:[[0,-16],[20,0]]},internalLines:[circle,[[2,2],[4,6],[9,4],[12,3]]],notches:[{edge:0,fraction:.4}]};
  const box=selectionBounds(source), matrix=sizeTransform(box,40,box.height);
  const next=transformSelection(source,null,matrix), newBox=selectionBounds(next);
  close(newBox.width,40); close(newBox.height,box.height); close(box.x+box.width/2,newBox.x+newBox.width/2);
  assert.deepEqual(next.internalLines[0],{type:"ellipse",center:[2,6],radii:[2,1]});
  assert.deepEqual(next.internalLines[1], [[-6,2],[-2,6],[8,4],[14,3]]);
  const parameter = measureDrawingEdge(source,0).parameter(.4);
  close(measureDrawingEdge(next,0).parameter(next.notches[0].fraction),parameter);
  const seams=[{a:{pieceId:"front",edge:0},b:{pieceId:"front",edge:1}}];
  assert.deepEqual(drawingProject({settings:{customPieces:[source],customSeams:seams}},source,next).settings.customSeams,seams);
  assert.equal(circle.diameter,2);
});

test("edge and internal transformations leave the other paths alone",()=>{
  const source={...rect,curves:{1:[22,8]},internalLines:[[[2,5],[6,9],[9,5]],{type:"circle",center:[12,11],diameter:2}]};
  const mirrored=transformSelection(source,{kind:"internal",index:0},mirrorTransform("horizontal",5));
  assert.deepEqual(mirrored.internalLines[0],[[2,5],[6,1],[9,5]]);
  assert.equal(mirrored.vertices,source.vertices);
  assert.equal(mirrored.internalLines[1],source.internalLines[1]);
  const resized=transformSelection(source,{kind:"edge",index:0},sizeTransform(selectionBounds(source,{kind:"edge",index:0}),30,0));
  assert.deepEqual(resized.vertices,[[-5,0],[25,0],[20,15],[0,15]]);
  assert.deepEqual(resized.curves,source.curves);
  assert.throws(()=>sizeTransform({x:0,y:0,width:5,height:0},5,8));
});

test("a positioned reflection is reversible and an oval stays editable through a clipboard translation",()=>{
  const mark={type:"ellipse",center:[-2,20],radii:[2.5,4]};
  const piece={...rect,internalLines:[mark],curves:{1:[[21,4],[25,8]]},paper:{
    materialCuts:[{bias:45}],vertices:rect.vertices,points:[[-1,-1],[21,-1],[21,16],[-1,16]],
    marks:[{type:"notch",points:[[5,0],[5,1]]}],grain:[[2,1],[2,14]]}};
  const matrix=mirrorTransform("vertical",13);
  const mirrored=transformSelection(piece,null,matrix);
  assert.equal(mirrored.paper.materialCuts[0].bias,-45);
  assert.deepEqual(mirrored.paper.marks[0].points,[[21,0],[21,1]]);
  assert.deepEqual(transformSelection(mirrored,null,matrix),piece);
  assert.deepEqual(transformInternal(mark,{sx:1,sy:1,dx:3,dy:-4}),{...mark,center:[1,16]});
  assert.ok(internalLinePath(mark).includes('a2.5 4'));
  assert.ok(internalLineLabel(mark,0).includes('5 × 8'));
});

test("mirror copy keeps the original and reflects the second panel about the chosen axis on the sheet",()=>{
  const piece={...rect,name:"Devant",curves:{1:[[22,4],[25,8]]},notches:[{edge:1,fraction:.3}]};
  const layouts=new Map([["front",[43,-12]],["other",[93,8]]]);
  const selfSeam={a:{pieceId:"front",edge:0},b:{pieceId:"front",edge:2}};
  const otherSeam={a:{pieceId:"front",edge:1},b:{pieceId:"other",edge:3}};
  const project={settings:{customPieces:[piece,{...rect,name:"Dos",id:"other"}],
    customMounts:{front:{level:"waist",x:4,face:"left",zone:"leftArm"}},customSeams:[selfSeam,otherSeam]}};
  const fabricOf=(_project,id)=>id==="front" ? {kind:"denim"} : {kind:"linen"};
  const matrix=mirrorTransform("vertical",25), mirror=transformSelection(piece,null,matrix);
  const result=mirrorSketchCopy(project,mirror,null,matrix,layouts,fabricOf);
  const s=result.project.settings, copy=s.customPieces.at(-1), id=copy.id;
  assert.deepEqual(result.selection,{kind:"body",id});
  assert.deepEqual(s.customPieces.slice(0,2).map(p=>p.sheetOrigin),[...layouts.values()]);
  assert.deepEqual(copy.sheetOrigin,piece.sheetOrigin ?? layouts.get(piece.id));
  assert.deepEqual(copy.vertices,[[50,0],[30,0],[30,15],[50,15]]);
  assert.deepEqual(copy.curves[1],[[28,4],[25,8]]);
  assert.deepEqual(copy.notches,piece.notches);
  assert.deepEqual(s.customSeams,[selfSeam,otherSeam,{a:{pieceId:id,edge:0},b:{pieceId:id,edge:2}}]);
  assert.deepEqual(s.customMounts[id],{level:"waist",x:-4,face:"right",zone:"rightArm"});
  assert.deepEqual(s.pieceFabrics["fabric/"+id],{kind:"denim"});
  assert.deepEqual(s.customPieces[0].vertices,rect.vertices);
  assert.equal(piece.sheetOrigin,undefined);
});

test("centred mirrored panels stay on the original side of the torso",()=>{
  const piece={...rect,name:"Dos"},layouts=new Map([["front",[55,8]]]);
  const mount={face:"back",zone:"torso",x:0,y:3};
  const project={settings:{customPieces:[piece],customMounts:{front:mount}}};
  for (const axis of ["horizontal","vertical"]) {
    const matrix=mirrorTransform(axis,6);
    const copy=mirrorSketchCopy(project,transformSelection(piece,null,matrix),null,matrix,layouts);
    const panel=copy.project.settings.customPieces.at(-1);
    assert.deepEqual(copy.project.settings.customMounts[panel.id],mount);
    assert.deepEqual(panel.sheetOrigin,[55,8]);
    assert.deepEqual(panel.vertices[0],axis==="horizontal" ? [0,12] : [12,0]);
  }
});

test("mirroring a selected handle copies its internal curve in place or creates an independent open outline",()=>{
  const stroke=[[2,2],[5,4],[7,1],[9,2]], piece={...rect,name:"Devant",internalLines:[stroke],
    curves:{0:[[3,-1],[15,-4]]}}, project={settings:{customPieces:[piece]}};
  const layouts=new Map([["front",[-30,15]]]), transform=mirrorTransform("horizontal",5);
  for (const kind of ["internalControl","internalVertex"]) {
    const part=transformSubject({id:"front",kind,index:0,slot:1});
    const result=mirrorSketchCopy(project,transformSelection(piece,part,transform),part,transform,layouts);
    assert.deepEqual(result.selection,{id:"front",kind:"internal",index:1});
    assert.equal(result.project.settings.customPieces.length,1);
    assert.deepEqual(result.project.settings.customPieces[0].internalLines,[stroke,[[2,8],[5,6],[7,9],[9,8]]]);
  }
  const edge=transformSubject({id:"front",kind:"control",index:0,slot:1});
  const result=mirrorSketchCopy(project,transformSelection(piece,edge,transform),edge,transform,layouts);
  const [original,open]=result.project.settings.customPieces;
  assert.equal(open.closed,false);
  assert.equal(result.selection.id,open.id);
  assert.deepEqual(open.vertices,[[0,10],[20,10]]);
  assert.deepEqual(open.curves[0],[[3,11],[15,14]]);
  open.sheetOrigin.forEach((value,i)=>close(value,layouts.get("front")[i]));
  assert.equal(original.vertices,piece.vertices);
});

test("a mirrored oval stays on its reopened panel",()=>{
  const piece={...rect,name:"Devant",closed:false,internalLines:[{type:"ellipse",center:[6,5],radii:[2,1]}]};
  const project={settings:{customPieces:[piece]}}, part={id:piece.id,kind:"internal",index:0};
  const matrix=mirrorTransform("vertical",8);
  const copy=mirrorSketchCopy(project,transformSelection(piece,part,matrix),part,matrix);
  assert.deepEqual(copy.selection,{id:piece.id,kind:"internal",index:1});
  assert.deepEqual(copy.project.settings.customPieces[0].internalLines[1],{type:"ellipse",center:[10,5],radii:[2,1]});
});

test('la symétrie entière reflète le gabarit et sa doublure, transfère le biais, les repères et les coutures internes',()=>{
  const paper={vertices:rect.vertices,points:[[-1,-1],[21,-1],[21,16],[-1,16]],grain:[[8,3],[8,11]],
    fold:false,pair:true,quantity:2,materialCuts:[{material:'fabric',quantity:2,pair:true,bias:45}],cutInstruction:'2 en miroir',
    marks:[{type:'dart',label:'Pince',hand:'gauche',points:[[3,3],[5,7],[6,3]]}]};
  const front={...rect,name:'Devant',paper,quantity:2,notches:[{edge:0,fraction:.3}],finishes:[
    {id:'p',type:'pocket',position:[14,8],width:6,height:6},
    {id:'b',type:'button',position:[5,4],target:{pieceId:'liner',position:[7,4]}}]};
  const liner={...rect,id:'liner',name:'Doublure devant',nativeLiningFor:'front',paper:{...paper,pair:false,materialCuts:[{material:'lining',quantity:1,pair:false}]}};
  const back={...rect,id:'back',name:'Dos'};
  const source={settings:{customPieces:[liner,front,back],customMounts:{front:{face:'back',zone:'rightArm',x:3,rotation:22,surfaceDepth:1,flatAt:{x:4,y:2,ease:1}}},
    pieceFabrics:{'fabric/front':{color:'#454545'},'fabric/front:p-pocket':{color:'#ae2323'},'lining/liner':{color:'#775553'}},
    customSeams:[{a:{pieceId:'front',edge:0},b:{pieceId:'liner',edge:2},reverse:true},
      {a:{pieceId:'front',edge:1},b:{pieceId:'back',edge:3},reverse:true}]}};
  const before=structuredClone(source);
  const result=mirrorWholePanel(source,'front');
  assert.deepEqual(source,before);assert.equal(result.pieceIds.length,2);
  assert.deepEqual(result.selection,{id:result.pieceId,kind:'body'});
  const s=result.project.settings, f=s.customPieces.find(p=>p.id===result.pieceId),l=s.customPieces.find(p=>p.nativeLiningFor===f.id);
  assert.equal(f.name,'Devant · miroir');assert.equal(l.name,'Doublure devant · miroir');
  assert.equal(f.paper.materialCuts[0].bias,-45);assert.equal(f.quantity,2);assert.equal(f.paper.pair,true);
  assert.equal(f.paper.marks[0].hand,'droite');assert.deepEqual(f.paper.marks[0].points,[[-3,3],[-5,7],[-6,3]]);
  assert.equal(f.finishes[0].position[0],-14);assert.deepEqual(f.notches,front.notches);
  assert.equal(f.finishes[1].target.pieceId,l.id);assert.deepEqual(f.finishes[1].target.position,[-7,4]);
  assert.deepEqual(s.pieceFabrics['fabric/'+f.id+':p-pocket'],{color:'#ae2323'});
  assert.deepEqual(s.pieceFabrics['lining/'+l.id],{color:'#775553'});
  assert.deepEqual(s.customMounts[f.id],{face:'back',zone:'leftArm',x:-3,rotation:-22,surfaceDepth:1,flatAt:{x:-4,y:2,ease:1}});
  assert.equal(s.customSeams.length,3);assert.deepEqual(s.customSeams.at(-1),{a:{pieceId:f.id,edge:0},b:{pieceId:l.id,edge:2},reverse:true});
  assert.equal(mirrorWholePanel(result.project,'front').project.settings.customPieces.at(-1).name,'Devant · miroir 2');
});
