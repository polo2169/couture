import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {measureDrawingEdge} from '../web/custom-drawing-geometry.js';
import {createPanelArrangement} from '../web/studio-arrangement.js';
import {dimensions,modelBody} from '../web/mannequin-measurements.js';
import {panelSplitAxis,previewPanelSplit,splitStudioPanel} from '../web/studio-panel-split.js';

const tee=()=>JSON.parse(readFileSync(new URL('../atelier/studio-starter.json',import.meta.url)));
const rectangle=id=>({id,name:id,vertices:[[0,0],[20,0],[20,30],[0,30]],closed:true});
const ref=(pieceId,edge)=>({pieceId,edge});
const polygon=piece=>({seam:piece.vertices.flatMap((_,i)=>measureDrawingEdge(piece,i).points.slice(0,-1))});

for (const id of ['front','back']) test('Le '+(id==='front'?'devant':'dos')+' du tee-shirt garde ses bords cousus et sa position après ajout d’une croisure',()=>{
  const project=tee(), settings=project.settings,original=settings.customPieces.find(p=>p.id===id);
  settings.customMounts[id].rotation=13;
  const prior=structuredClone(project);
  const result=splitStudioPanel(project,id,{overlap:3});
  const current=result.project.settings;
  assert.deepEqual(project,prior);
  assert.equal(current.customPieces.length,5);
  assert.equal(current.customSeams.length,10);
  assert.equal(result.axis,0);
  assert.equal(result.left.top[0],1.5);
  assert.equal(result.right.top[0],-1.5);
  const d=dimensions(project),body=modelBody(d);
  const old=createPanelArrangement(polygon(original),settings.customMounts[id],d,body);
  for(const [side,x] of [['left',-12],['right',11]]) {
    const opening=result[side],panel=current.customPieces.find(p=>p.id===opening.pieceId);
    const pts=measureDrawingEdge(panel,opening.edge).points;
    assert.deepEqual([opening.top,opening.bottom],pts.sort((a,b)=>a[1]-b[1]));
    const now=createPanelArrangement(polygon(panel),current.customMounts[panel.id],d,body);
    assert.ok(old.at({x,y:29}).distanceTo(now.at({x,y:29}))<.2);
    assert.ok(current.customSeams.every(seam=>[seam.a,seam.b].every(r=>r.pieceId!==panel.id || r.edge!==opening.edge)));
  }
  for (let i=0;i<current.customSeams.length;i++) {
    for (const end of ['a','b']) {
      const a=settings.customSeams[i][end],b=current.customSeams[i][end];
      const p=settings.customPieces.find(p=>p.id===a.pieceId),q=current.customPieces.find(p=>p.id===b.pieceId);
      assert.deepEqual(measureDrawingEdge(p,a.edge).points,measureDrawingEdge(q,b.edge).points);
    }
  }
});

test('Une coupe répartit les repères, finitions, tissus et liens de fermeture sur le bon pan',()=>{
  const front=rectangle('front'),back=rectangle('back');
  front.curves={0:[[3,-2],[17,-2]]};
  front.internalLines=[[[2,9],[6,1],[14,14],[18,10]]];
  front.notches=[{edge:0,fraction:.9}];
  front.finishes=[{id:'p',type:'pocket',width:4,height:5,position:[15,15]},
    {id:'h',type:'hem',edge:2,depth:2},{id:'l',type:'lining'},
    {id:'holes',type:'buttonhole',position:[17,5],count:2}];
  back.finishes=[{id:'buttons',type:'button',position:[3,5],count:2,target:{pieceId:'front',holeId:'holes'}}];
  const project={settings:{customPieces:[front,back],pieceFabrics:{'fabric/front':{kind:'twill'},'fabric/front:p-pocket':{kind:'denim'}},
    customSeams:[{a:ref('front',0),b:ref('back',2),reverse:true}]}};
  const result=splitStudioPanel(project,'front',{axis:12});
  const [lhs,rhs,mate]=result.project.settings.customPieces;
  assert.equal(mate.vertices.length,5);
  assert.equal(result.project.settings.customSeams.length,2);
  assert.deepEqual(lhs.finishes.map(f=>f.id),['h','l']);
  assert.deepEqual(rhs.finishes.map(f=>f.id),['p','h','l','holes']);
  assert.equal(mate.finishes[0].target.pieceId,rhs.id);
  assert.deepEqual(lhs.notches,[]); assert.equal(rhs.notches.length,1);
  assert.deepEqual(lhs.internalLines[0].at(-1),rhs.internalLines[0][0]);
  assert.equal(lhs.internalLines[0].length,4);assert.equal(rhs.internalLines[0].length,4);
  for(const p of [lhs,rhs]) assert.ok(Object.values(p.curves).some(c=>Array.isArray(c[0])));
  const fabrics=result.project.settings.pieceFabrics;
  assert.deepEqual(fabrics['fabric/'+rhs.id],fabrics['fabric/front']);
  assert.deepEqual(fabrics['fabric/'+rhs.id+':p-pocket'],{kind:'denim'});
  assert.equal(fabrics['fabric/front:p-pocket'],undefined);
});

test('La coupe conserve la marge de référence, la matière, le sens du droit-fil et les repères natifs',()=>{
  const p=rectangle('n');
  p.paper={points:[[-2,-3],[22,-3],[22,31],[-2,31]],vertices:p.vertices,grain:[[9,8],[11,22]],marks:[
    {type:'internal',label:'Ligne',points:[[3,5],[17,5]]}],fold:false,pair:false,material:'interfacing',quantity:1,cutInstruction:'une fois'};
  const before=structuredClone(p);
  const r=splitStudioPanel({settings:{customPieces:[p]}},'n');
  assert.deepEqual(p,before);
  const [left,right]=r.project.settings.customPieces;
  assert.deepEqual(left.paper.marks[0].points,[[3,5],[10,5]]);
  assert.deepEqual(right.paper.marks[0].points,[[10,5],[17,5]]);
  for(const half of [left,right]) {
    assert.equal(half.paper.material,'interfacing');
    const [a,b]=half.paper.grain;
    assert.ok(Math.abs((b[0]-a[0])*7-(b[1]-a[1]))<1e-8);
  }
  assert.equal(Math.max(...left.paper.points.map(p=>p[0])),11);
  assert.equal(Math.min(...right.paper.points.map(p=>p[0])),9);
});

test('La coupe sait passer par des sommets et refuse une coupe multiple ou une finition traversée',()=>{
  const p={id:'d',name:'d',vertices:[[10,0],[20,5],[10,20],[0,5]]};
  assert.equal(panelSplitAxis(p),10);
  const r=splitStudioPanel({settings:{customPieces:[p]}},p.id);
  assert.equal(r.project.settings.customPieces[0].vertices.length,3);
  assert.deepEqual(r.top,[10,0]);assert.deepEqual(r.bottom,[10,20]);
  const c={...p,vertices:[[0,0],[20,0],[20,5],[5,5],[5,10],[20,10],[20,20],[0,20]]};
  assert.throws(()=>previewPanelSplit(c,10),/plusieurs portions/);
  const cross={...p,finishes:[{id:'p',type:'pocket',position:[10,5],width:4,height:4}]};
  assert.throws(()=>splitStudioPanel({settings:{customPieces:[cross]}},p.id),/Poche/);
  assert.deepEqual(cross.finishes[0].position,[10,5]);
});

test('Une couture automatique traversée reprend le sens mesuré dans la scène et les autres restent automatiques',()=>{
  const a=rectangle('a'),b=rectangle('b');
  const crossing={a:ref('a',0),b:ref('b',2)}, side={a:ref('a',1),b:ref('b',3)};
  const original={settings:{customPieces:[a,b],customSeams:[crossing,side]}};
  assert.throws(()=>splitStudioPanel(original,'a'),/sens automatique/);
  const result=splitStudioPanel(original,'a',{axis:7,sewingDirections:[{...crossing,reverse:true},{...side,reverse:false}]});
  const seams=result.project.settings.customSeams;
  assert.deepEqual(seams.map(s=>s.reverse),[true,true,undefined]);
  assert.equal(original.settings.customSeams.length,2);
});

test('Une pince traversée conserve les deux raccords et le tissu intérieur de chaque pan',()=>{
  const a=rectangle('a');
  a.finishes=[{id:'hem',type:'hem',edge:2,depth:2}];
  const dart={a:ref('a',0),b:ref('a',2),reverse:true};
  const result=splitStudioPanel({settings:{customPieces:[a],customSeams:[dart]}},'a',{overlap:3});
  assert.equal(result.project.settings.customSeams.length,2);
  for(const p of result.project.settings.customPieces) {
    const [hem]=p.finishes;
    assert.equal(hem.edges.length,2);
    const [i,j]=hem.edges;
    assert.equal((i+1)%p.vertices.length,j);
    assert.ok(hem.edges.every(k=>p.vertices[k][1]===30));
  }
});

test('La coupe signale les contraintes reliant deux pans et conserve les contraintes locales',()=>{
  const p={...rectangle('front'),sketchConstraints:[
    {type:'parallel',refs:[{kind:'edge',index:1},{kind:'edge',index:3}]},
    {type:'horizontal',refs:[{kind:'edge',index:0}]},
  ]};
  const result=splitStudioPanel({settings:{customPieces:[p]}},'front');
  assert.equal(result.releasedConstraints,1);
  for (const half of result.project.settings.customPieces) {
    assert.deepEqual(half.sketchConstraints.map(r=>r.type),['horizontal']);
    assert.deepEqual(Object.getOwnPropertySymbols(half.sketchConstraints[0]),[]);
  }
});

test('Une pièce au maximum de 128 sommets peut être scindée si chacun des deux pans respecte la limite',()=>{
  const vertices=Array.from({length:128},(_,i)=>[30*Math.cos(2*Math.PI*i/128),30*Math.sin(2*Math.PI*i/128)]);
  const p={id:'round',name:'Rond',closed:true,vertices};
  const result=splitStudioPanel({settings:{customPieces:[p]}},'round',{axis:1});
  for(const half of result.project.settings.customPieces) assert.ok(half.vertices.length<128);
});

test('Une glissière existante suit le pan qui porte le ruban, des deux côtés de la liaison',()=>{
  const front=rectangle('front'),back=rectangle('back');
  back.finishes=[{id:'z',type:'zipper',edges:[3],target:{pieceId:'front',edges:[1]},zipPosition:.45}];
  const first=splitStudioPanel({settings:{customPieces:[front,back]}},'front');
  const z=first.project.settings.customPieces.find(p=>p.id==='back').finishes[0];
  assert.equal(z.target.pieceId,first.right.pieceId);
  const target=first.project.settings.customPieces.find(p=>p.id===first.right.pieceId);
  assert.deepEqual(measureDrawingEdge(target,z.target.edges[0]).points,measureDrawingEdge(front,1).points);
  const second=splitStudioPanel(first.project,'back');
  const owner=second.project.settings.customPieces.find(p=>p.id===second.left.pieceId);
  assert.equal(owner.finishes[0].zipPosition,.45);
  assert.deepEqual(measureDrawingEdge(owner,owner.finishes[0].edges[0]).points,measureDrawingEdge(back,3).points);
  const onCut=rectangle('front');
  onCut.finishes=[{id:'z',type:'zipper',edges:[0],target:{pieceId:'back',edges:[2]}}];
  assert.throws(()=>splitStudioPanel({settings:{customPieces:[onCut,rectangle('back')]}},'front'),/coupe traverse/);
});

function linedProject() {
  const front={...rectangle('front'),vertices:[[0,0],[10,0],[20,0],[20,30],[10,30],[0,30]]};
  const liner={...rectangle('frontLining'),name:'Doublure devant',nativeLiningFor:'front',vertices:[[5,0],[10,0],[20,0],[20,30],[10,30],[5,30]]};
  for(const [part,material] of [[front,'fabric'],[liner,'lining']]) {
    part.paper={vertices:part.vertices,points:part.vertices,grain:[[12,3],[12,21]],
      marks:[{type:'construction',label:'Repère de taille',points:[[7,19],[15,19]]}],fold:false,pair:false,materialCuts:[{material,quantity:1,pair:false}],quantity:1,cutInstruction:'une fois'};
  }
  return {settings:{allowance:0,customPieces:[front,liner],customSeams:[{a:ref('front',1),b:ref('frontLining',1),reverse:false}]}};
}

test('la doublure à parementure conserve sa propre coupe, sa matière et son rattachement aux deux pans',()=>{
  const project=linedProject(),before=structuredClone(project);
  const split=splitStudioPanel(project,'front',{axis:12,overlap:3});
  assert.deepEqual(project,before);
  assert.equal(split.linings[0].axis,12);assert.equal(split.linings[0].split,true);
  assert.equal(split.project.settings.customPieces.length,4);
  assert.equal(split.project.settings.customSeams.length,2);
  for(const side of ['left','right']){
    const inner=split.linings[0][side];
    const p=split.project.settings.customPieces.find(p=>p.id===inner.pieceId);
    assert.equal(p.nativeLiningFor,split[side].pieceId);assert.equal(p.paper.materialCuts[0].material,'lining');
    assert.equal(p.finishes,undefined);assert.equal(p.paper.marks.length,1);
    assert.deepEqual(inner.top,[12,0]);assert.deepEqual(inner.bottom,[12,30]);
    assert.equal(split[side].top[0],side==='left'?13.5:10.5);
  }
  assert.deepEqual(split.project.settings.customSeams.map(s=>[s.a.pieceId,s.b.pieceId]),['left','right'].map(side=>[split[side].pieceId,split.linings[0][side].pieceId]));
});

test('la doublure reste entière si seule la parementure est traversée, les contours désalignés demandent une correction',()=>{
  const p=linedProject();
  const result=splitStudioPanel(p,'front',{axis:3});
  assert.equal(result.project.settings.customPieces.length,3);assert.equal(result.linings[0].split,false);
  const kept=result.project.settings.customPieces.find(p=>p.id==='frontLining');
  assert.equal(kept.nativeLiningFor,result.right.pieceId);assert.deepEqual(kept.vertices,p.settings.customPieces[1].vertices);
  assert.throws(()=>splitStudioPanel(p,'frontLining',{axis:12}),/pièce extérieure/);
  const liner=p.settings.customPieces[1];liner.vertices=liner.vertices.map((pt,i)=>i===4?[pt[0]+3,pt[1]]:pt);
  assert.throws(()=>splitStudioPanel(p,'front',{axis:12}),/plus alignés/);
});
