import test from "node:test";
import assert from "node:assert/strict";
import { canCopySketch, copySketch, cutSketch, decodeSketch, encodeSketch, pasteSketch } from "../web/studio-clipboard-model.js";
import { piecePath } from "../web/custom-drawing-geometry.js";
import { finishSketchPiece } from "../web/studio-sketch-strokes.js";
import { internalBounds } from "../web/studio-transform.js";

const rect = (id,name=id) => ({id,name,vertices:[[0,0],[20,0],[20,18],[0,18]]});
const shape = () => ({
  settings:{
    customPieces:[{...rect("front","Devant"),sheetOrigin:[8,3],reinforced:true,
      notches:[{edge:0,fraction:.4}],
      internalLines:[{type:"ellipse",center:[6,5],radii:[2,1.3]}]},
      rect("back","Dos"),rect("sleeve","Manche")],
    customSeams:[{a:{pieceId:"front",edge:2},b:{pieceId:"back",edge:0},reverse:true},
      {a:{pieceId:"back",edge:2},b:{pieceId:"sleeve",edge:1}}],
    customMounts:{back:{face:"back",level:"waist",x:7,y:-4,ease:1.6}},
    pieceFabrics:{"fabric/front":{kind:"gingham",color:"#c8a9b3",widthCm:2,angle:15}},
    allowance:1.8
  }
});
const body = id => ({id,kind:"body"});
const layouts = new Map([["front",[8,3]],["back",[42,6]],["sleeve",[72,10]]]);

test("Couper puis coller un groupe préserve ses coutures intérieures et matières",()=>{
  const project=shape(),snapshot=structuredClone(project);
  const cut=cutSketch(project,body("front"),["back","front"],layouts);
  assert.deepEqual(cut.project.settings.customPieces.map(p=>p.id),["sleeve"]);
  assert.deepEqual(cut.project.settings.customSeams,[]);
  assert.deepEqual(cut.project.settings.pieceFabrics,{});
  const pasted=pasteSketch(cut.project,decodeSketch(cut.text),"sleeve",layouts);
  const [front,back]=pasted.project.settings.customPieces.slice(1);
  assert.equal(pasted.project.settings.customSeams.length,1);
  assert.equal(pasted.project.settings.customSeams[0].a.pieceId,front.id);
  assert.equal(pasted.project.settings.customSeams[0].b.pieceId,back.id);
  assert.equal(pasted.project.settings.pieceFabrics["fabric/"+front.id].color,"#c8a9b3");
  assert.deepEqual(project,snapshot);
});

test("Copier deux pièces préserve leur écart, la seule couture interne au groupe et les réglages indépendants",()=>{
  const project = shape(), before = structuredClone(project);
  const clip = decodeSketch(encodeSketch(copySketch(project,body("front"),["back","front"],layouts)));
  const pasted = pasteSketch(project,clip,"back",layouts);
  const s=pasted.project.settings, [a,b]=s.customPieces.slice(-2);
  assert.deepEqual(project,before);
  assert.deepEqual(pasted.pieceIds,[a.id,b.id]);
  assert.ok(a.sheetOrigin[0]>=100);
  assert.deepEqual(b.sheetOrigin.map((n,k)=>n-a.sheetOrigin[k]),[34,3]);
  assert.deepEqual(s.customPieces.slice(0,3).map(p=>p.sheetOrigin),[...layouts.values()]);
  assert.deepEqual(s.customSeams.slice(2),[{a:{pieceId:a.id,edge:2},b:{pieceId:b.id,edge:0},reverse:true}]);
  assert.deepEqual(s.customMounts[b.id],before.settings.customMounts.back);
  assert.deepEqual(s.pieceFabrics["fabric/"+a.id],before.settings.pieceFabrics["fabric/front"]);
  a.internalLines[0].center[0]=15;
  assert.equal(clip.items[0].piece.internalLines[0].center[0],6);
  assert.equal(s.customPieces[0].internalLines[0].center[0],6);
  assert.deepEqual(a.notches,[{edge:0,fraction:.4}]);
  assert.equal(a.reinforced,true);
  const twice = pasteSketch(pasted.project,clip,a.id).project.settings.customPieces.slice(-2);
  assert.equal(twice[0].name,"Devant · copie 2");
  assert.notEqual(twice[0].id,a.id);
});

test("Le collage interprojets conserve les marges, le gabarit et les tissus aux bonnes affectations",()=>{
  const source=shape(), ref=source.settings.customPieces[1];
  ref.paper={fold:true,quantity:2,grain:[[4,3],[4,12]],materialCuts:[{material:"lining",quantity:2}]};
  const sourceFabric=(p,id,material)=>material==="lining" ? {kind:"satin",color:"#8899aa"} : {kind:"canvas",color:"#aa8855"};
  const clip=copySketch(source,body("front"),["front","back"],layouts,sourceFabric);
  const target={settings:{customPieces:[],customSeams:[],allowance:.5}};
  const pasted=pasteSketch(target,clip,"",undefined,[35,42],()=>({kind:"denim"})).project.settings;
  const [front,back]=pasted.customPieces;
  assert.equal(front.allowance,1.8);
  assert.deepEqual(back.paper,ref.paper);
  assert.deepEqual(pasted.pieceFabrics["lining/"+back.id],{kind:"satin",color:"#8899aa"});
  assert.deepEqual(front.sheetOrigin,[8,31.5]);
  assert.deepEqual(back.sheetOrigin,[42,34.5]);
});

test("Un bord de Bézier se colle comme tracé interne et peut aussi former une nouvelle esquisse ouverte",()=>{
  const p=shape(), source=p.settings.customPieces[0];
  source.curves={0:[[2,1],[18,10]]};
  const clip=copySketch(p,{id:"front",kind:"edge",index:0});
  assert.deepEqual(clip.mark,[[0,0],[2,1],[18,10],[20,0]]);
  const line=pasteSketch(p,clip,"back",layouts,[10,7]);
  const mark=line.project.settings.customPieces[1].internalLines[0], bounds=internalBounds(mark);
  assert.deepEqual(line.selection,{id:"back",kind:"internal",index:0});
  assert.ok(Math.abs(bounds.y+bounds.height/2-7)<.00001);
  assert.equal(mark.length,4);
  const blank={settings:{customPieces:[]}};
  const pasted=pasteSketch(blank,decodeSketch(encodeSketch(clip)),undefined,undefined,[20,10]);
  const newPart=pasted.project.settings.customPieces[0];
  assert.equal(newPart.closed,false);
  assert.deepEqual(newPart.vertices,[[0,0],[20,0]]);
  assert.equal(piecePath(newPart),"M0 0 C2 1 18 10 20 0");
});

test("copier une Bézier secondaire et dupliquer un bord principal garde les traits dans le brouillon actif",()=>{
  const piece={id:"p",name:"Dos",closed:false,sketchLoop:true,sketchEditing:true,sheetOrigin:[30,40],
    vertices:[[0,0],[20,0],[20,20],[0,20]],curves:{},
    sketchConstraints:[{type:"vertical",refs:[{kind:"edge",index:3}]}],
    sketchStrokes:[{vertices:[[4,5],[10,5]],curves:{0:[[5,7],[8,7]]}}]};
  const project={settings:{customPieces:[piece]}}, before=structuredClone(project);
  const selection={id:"p",kind:"draftControl",stroke:1,index:0,slot:1};
  assert.equal(canCopySketch(selection),true);
  const clipboard=decodeSketch(encodeSketch(copySketch(project,selection)));
  assert.deepEqual(clipboard.mark,[[4,5],[5,7],[8,7],[10,5]]);
  const copied=pasteSketch(project,clipboard,"p",undefined,[9,8]);
  assert.equal(copied.project.settings.customPieces.length,1);
  assert.deepEqual(copied.selection,{id:"p",kind:"draftEdge",index:0,stroke:2});
  const mark=copySketch(copied.project,copied.selection).mark, box=internalBounds(mark);
  assert.equal(box.x+box.width/2,9);
  assert.equal(box.y+box.height/2,8);
  const closing=copySketch(project,{id:"p",kind:"edge",index:3});
  const duplicate=pasteSketch(project,closing,"p").project.settings.customPieces[0];
  assert.deepEqual(duplicate.sketchStrokes[1].vertices,[[1,20],[1,0]]);
  assert.deepEqual(duplicate.sheetOrigin,[30,40]);
  assert.equal(duplicate.sketchEditing,true);
  assert.deepEqual(duplicate.sketchStrokes[1].sketchConstraints,[{type:"vertical",refs:[{kind:"edge",index:0}]}]);
  const finished=finishSketchPiece(duplicate);
  assert.deepEqual(finished.internalLines.at(-1),[[1,20],[1,0]]);
  assert.ok(finished.sketchConstraints.some(rule=>rule.type==="vertical" && rule.refs[0].kind==="internal" && rule.refs[0].index===1));
  assert.deepEqual(project,before);
});

test("coller une ligne ou un ovale interne dans le brouillon conserve le repère sur sa pièce",()=>{
  const project=shape(), owner=project.settings.customPieces[0];
  owner.closed=false;owner.sketchEditing=true;
  owner.internalLines.push([[2,2],[5,6],[9,3]]);
  for(let index=0;index<2;index++){
    const clip=copySketch(project,{id:owner.id,kind:"internal",index});
    const pasted=pasteSketch(project,clip,owner.id,layouts,[8,7]);
    assert.deepEqual(pasted.selection,{id:owner.id,kind:"internal",index:2});
    const box=internalBounds(pasted.project.settings.customPieces[0].internalLines[2]);
    assert.ok(Math.abs(box.x+box.width/2-8)<.00001);
    assert.ok(Math.abs(box.y+box.height/2-7)<.00001);
    assert.equal(pasted.project.settings.customPieces.length,3);
  }
});

test("Un repère conserve ses rayons, sa position locale entre pièces et le centre saisi",()=>{
  const p=shape();
  const clip=copySketch(p,{id:"front",kind:"internal",index:0});
  const elsewhere=pasteSketch(p,clip,"back",layouts);
  assert.deepEqual(elsewhere.project.settings.customPieces[1].internalLines,[clip.mark]);
  const duplicate=pasteSketch(p,clip,"front",layouts);
  assert.deepEqual(duplicate.project.settings.customPieces[0].internalLines[1],{...clip.mark,center:[7,6]});
  const exact=pasteSketch(p,clip,"back",layouts,[12,3]).project.settings.customPieces[1].internalLines[0];
  assert.deepEqual(exact,{...clip.mark,center:[12,3]});
  assert.throws(()=>pasteSketch({settings:{}},clip,""),/pièce fermée/);
});

test("Le presse-papiers rejette les sélections étrangères, l'absence de destination et les limites sans modifier le projet",()=>{
  const p=shape(), before=structuredClone(p);
  assert.throws(()=>copySketch(p,{id:"front",kind:"vertex",index:0}),/Sélectionne/);
  assert.throws(()=>decodeSketch('Texte copié'),/sélection/);
  assert.throws(()=>decodeSketch(encodeSketch({kind:"trace",mark:{type:"circle",center:[null,0],diameter:2}})),/sélection/);
  const clip=copySketch(p,body("front"));
  const full={settings:{customPieces:Array.from({length:24},(_,i)=>rect("p"+i))}};
  assert.throws(()=>pasteSketch(full,clip),/24 pièces/);
  const broken={...clip,seams:[{a:{pieceId:"front",edge:1},b:{pieceId:"back",edge:1}}]};
  assert.throws(()=>pasteSketch(p,broken),/presse-papiers/);
  assert.deepEqual(p,before);
});
