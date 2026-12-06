import test from 'node:test';
import assert from 'node:assert/strict';
import { constrainSketchDrag, pickSketchConstraint } from '../web/studio-sketch-constraints.js';
import { drawingProject, moveDrawingHandle, moveDrawingVertex, removeDrawingVertex, splitDrawingEdge } from '../web/custom-drawing-geometry.js';
import { removePatternSelection } from '../web/studio-remove.js';
import { transformSelection } from '../web/studio-transform.js';
import { copySketch, pasteSketch } from '../web/studio-clipboard-model.js';

const panel = () => ({id:'front',name:'Devant',vertices:[[0,0],[10,2],[9,9],[0,9]], internalLines:[[[2,2],[5,4]],[[2,6],[4,7]]]});
const part = (kind,index,slot) => ({id:'front',kind,index,slot});
const edge = i=>part('edge',i), vertex = i=>part('vertex',i), line = i=>part('internal',i);
function apply(piece,type,a,b) {
  const command='constraint-'+type, pick=pickSketchConstraint(command,piece,a);
  return b ? pickSketchConstraint(command,piece,b,pick.first).piece : pick.piece;
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<.00001,`${a} ≠ ${b}`);
const vector=(a,b)=>b.map((v,k)=>v-a[k]);
const cross=([x,y],[u,v])=>x*v-y*u;
const dot=([x,y],[u,v])=>x*u+y*v;

test('Les axes se propagent aux bords adjacents et les points fixes limitent le déplacement à leur direction libre',()=>{
  const start=panel();
  let p=apply(start,'horizontal',edge(0));
  p=apply(p,'vertical',edge(1));
  assert.deepEqual(p.vertices,[[0,0],[10,0],[10,9],[0,9]]);
  p=moveDrawingVertex(p,1,[15,3]);
  assert.deepEqual(p.vertices,[[0,3],[15,3],[15,9],[0,9]]);
  p=apply(p,'fix',vertex(0));
  const locked=moveDrawingVertex(p,0,[8,40]);
  assert.deepEqual(locked.vertices,p.vertices);
  const drag=moveDrawingVertex(JSON.parse(JSON.stringify(p)),1,[20,7]);
  assert.deepEqual(drag.vertices,[[0,3],[20,3],[20,9],[0,9]]);
  const freed=apply(drag,'fix',vertex(0));
  assert.equal(moveDrawingVertex(freed,1,[25,11]).vertices[0][1],11);
  assert.deepEqual(start.vertices,[[0,0],[10,2],[9,9],[0,9]]);
});

test('Les deux sommets choisis peuvent appartenir à un contour et à un tracé interne et les poignées cubiques suivent',()=>{
  let p={...panel(),curves:{1:[[11,3],[10,8]]},internalLines:[[[2,2],[3,2],[5,3],[5,4]]]};
  const tip=part('internalVertex',0,1);
  p=apply(p,'horizontal',vertex(1),tip);
  assert.deepEqual(p.internalLines[0],[[2,2],[3,2],[5,1],[5,2]]);
  const changed=constrainSketchDrag(p,{...p,internalLines:[[[2,2],[3,2],[5,6],[5,7]]]},tip);
  assert.deepEqual(changed.vertices[1],[10,7]);
  assert.deepEqual(changed.curves[1],[[11,8],[10,8]]);
  const removed=apply(changed,'horizontal',tip,vertex(1));
  assert.equal(removed.sketchConstraints.length,0);
});

test('Un angle droit pivote le segment autour du sommet partagé et reste droit lorsque ce sommet bouge',()=>{
  let p=apply(panel(),'perpendicular',edge(0),edge(1));
  const right=piece=>dot(vector(piece.vertices[0],piece.vertices[1]),vector(piece.vertices[1],piece.vertices[2]));
  close(right(p),0);
  close(Math.hypot(...vector(p.vertices[1],p.vertices[2])),Math.hypot(1,7));
  assert.deepEqual(p.vertices.slice(0,2),[[0,0],[10,2]]);
  p=moveDrawingVertex(p,1,[12,3]);
  assert.deepEqual(p.vertices[1],[12,3]);
  close(right(p),0);
});

test('Les parallèles internes conservent le segment de référence et suivent une rotation du segment',()=>{
  let p=apply(panel(),'parallel',edge(0),line(1));
  assert.deepEqual(p.vertices,panel().vertices);
  close(cross(vector(...p.vertices.slice(0,2)),vector(...p.internalLines[1])),0);
  p=moveDrawingVertex(p,1,[10,7]);
  close(cross(vector(...p.vertices.slice(0,2)),vector(...p.internalLines[1])),0);
});

test('Les relations incompatibles ne remplacent ni les verrous ni une géométrie valide',()=>{
  let p=apply(apply(panel(),'fix',vertex(0)),'fix',vertex(1));
  assert.throws(()=>apply(p,'horizontal',edge(0)),/incompatible/);
  p=apply(panel(),'horizontal',edge(0));
  assert.throws(()=>apply(p,'vertical',edge(0)),/incompatible/);
  assert.throws(()=>apply({...p,curves:{0:[1,3]}},'parallel',edge(0),edge(1)),/droit/);
  assert.throws(()=>pickSketchConstraint('constraint-parallel',p,{...edge(0),id:'dos'},edge(1)),/même pièce/);
});

test('Division, suppression et conversion en courbe gardent les contraintes sur leurs pièces et leurs références',()=>{
  let p=apply(apply(panel(),'horizontal',edge(0)),'fix',vertex(2));
  p=splitDrawingEdge(p,0,.4);
  assert.deepEqual(p.sketchConstraints.map(r=>r.refs[0].index),[0,1,3]);
  p=moveDrawingVertex(p,1,[2,3]);
  assert.deepEqual(p.vertices.slice(0,3),[[0,3],[2,3],[10,3]]);
  p=removeDrawingVertex(p,1);
  assert.deepEqual(p.sketchConstraints.map(r=>r.type),['fix']);
  assert.equal(p.sketchConstraints[0].refs[0].index,2);
  p=apply(p,'horizontal',edge(0));
  const project={settings:{customPieces:[p]}};
  const curved=drawingProject(project,p,{...p,curves:{0:[2,8]}}).settings.customPieces[0];
  assert.deepEqual(curved.sketchConstraints.map(r=>r.type),['fix']);
  const opened=removePatternSelection(project,edge(1)).settings.customPieces[0];
  assert.deepEqual(opened.sketchConstraints.map(r=>r.refs[0].index),[0,2]);
});

test('La suppression d’un repère décale ses successeurs et un bord supprimé réattribue les contraintes aux deux tracés',()=>{
  let p=apply({...panel(),closed:false},'horizontal',line(1));
  p=apply(p,'fix',vertex(3));
  p=apply(p,'horizontal',edge(0));
  let project={settings:{customPieces:[p]}};
  project=removePatternSelection(project,line(0));
  assert.equal(project.settings.customPieces[0].sketchConstraints[0].refs[0].index,0);
  const [left,right]=removePatternSelection(project,edge(1)).settings.customPieces;
  assert.deepEqual(left.sketchConstraints.map(r=>r.refs[0].kind),['internal','edge']);
  assert.deepEqual(right.sketchConstraints,[{type:'fix',refs:[{kind:'vertex',index:1}]}]);
});

test('Une longueur ou une transformation respecte les contraintes voisines et conserve la liberté des patrons existants',()=>{
  const p=apply(apply(panel(),'horizontal',edge(0)),'vertical',edge(1));
  const scaled=transformSelection(p,edge(0),{sx:2,sy:2,dx:0,dy:0});
  assert.deepEqual(scaled.vertices,[[0,0],[20,0],[20,9],[0,9]]);
  assert.throws(()=>transformSelection(p,edge(0),{sx:0,sy:0,cross:1,dx:0,dy:0}),/contrainte/);
  assert.deepEqual(moveDrawingVertex(panel(),0,[2,4]).vertices[1],[10,2]);
});

test('Une coïncidence relie un repère au bord, survit au rechargement et libère les deux points sur demande',()=>{
  const tip=part('internalVertex',0,1);
  let p=apply(panel(),'coincident',vertex(2),tip);
  assert.deepEqual(p.internalLines[0][1],p.vertices[2]);
  p=moveDrawingVertex(JSON.parse(JSON.stringify(p)),2,[12,15]);
  assert.deepEqual(p.internalLines[0][1],[12,15]);
  p=constrainSketchDrag(p,{...p,internalLines:[[[2,2],[8,6]],p.internalLines[1]]},tip);
  assert.deepEqual(p.vertices[2],[8,6]);
  p=apply(p,'coincident',tip,vertex(2));
  assert.deepEqual(moveDrawingVertex(p,2,[20,10]).internalLines[0][1],[8,6]);
  assert.throws(()=>apply(p,'coincident',vertex(0),vertex(1)),/tracé interne/);
  assert.throws(()=>apply(p,'coincident',tip,part('internalVertex',0,0)),/tracé interne/);
});

test('Un contour détaillé de 256 sommets propage une contrainte à travers toute une chaîne et un tracé de 2 mm reste éditable',()=>{
  const vertices=Array.from({length:256},(_,i)=>[i*.1,5]);
  const p={id:'front',closed:false,vertices,paper:{vertices},sketchConstraints:vertices.slice(1).map((_,i)=>({type:'horizontal',refs:[{kind:'edge',index:i}]}))};
  assert.ok(moveDrawingVertex(p,128,[12.8,-1]).vertices.every((xy,i)=>xy[0]===vertices[i][0] && xy[1]===-1));
  let small={id:'front',closed:false,vertices:[[0,0],[.2,.1]]};
  small=apply(small,'horizontal',edge(0));
  assert.deepEqual(moveDrawingVertex(small,0,[-.04,.02]).vertices,[[-.04,.02],[.2,.02]]);
});

test('Un miroir de pièce à 45° échange ses contraintes horizontales et verticales et conserve ses points fixes locaux',()=>{
  const p=apply(apply(panel(),'fix',vertex(1)),'horizontal',edge(0));
  const result=transformSelection(p,{kind:'body'},{sx:0,sy:0,cross:1,dx:0,dy:0});
  assert.deepEqual(result.sketchConstraints.map(r=>r.type),['fix','vertical']);
  assert.deepEqual(moveDrawingVertex(result,1,[6,9]).vertices,result.vertices);
});

test('Copier un bord emporte ses contraintes propres dans une pièce ou sur une feuille vide',()=>{
  const p=apply(apply(apply(panel(),'fix',vertex(0)),'horizontal',edge(0)),'vertical',edge(1));
  const project={settings:{customPieces:[p]}};
  const clip=copySketch(project,edge(0));
  const standalone=pasteSketch({settings:{}},clip,undefined).project.settings.customPieces[0];
  assert.deepEqual(standalone.sketchConstraints.map(r=>r.type),['fix','horizontal']);
  const pasted=pasteSketch(project,clip,p.id).project.settings.customPieces[0];
  const index=p.internalLines.length, start=pasted.internalLines[index][0];
  const shifted=constrainSketchDrag(pasted,{...pasted,internalLines:pasted.internalLines.map((l,i)=>i===index ?
    [l[0],l[1].map((v,k)=>v+(k===0 ? -1 : 2))] : l)},part('internalVertex',index,1));
  assert.deepEqual(shifted.internalLines[index][0],start);
  assert.equal(shifted.internalLines[index][1][1],start[1]);
  assert.equal(shifted.vertices[0],p.vertices[0]);
  const removed=removePatternSelection({settings:{customPieces:[pasted]}},part('internalVertex',index,1)).settings.customPieces[0];
  assert.deepEqual(removed.sketchConstraints,p.sketchConstraints);
});

const curvedOutline=()=>({id:'front',name:'Devant',closed:false,vertices:[[0,0],[6,0],[10,5],[10,10]],curves:{1:[9,7]}});
function assertTangent(p,curve,slot,lineOuter) {
  const anchor=p.vertices[(curve+slot)%p.vertices.length];
  const incoming=vector(p.vertices[lineOuter],anchor), outgoing=vector(anchor,p.curves[curve][slot]);
  close(cross(incoming,outgoing),0);
  assert.ok(dot(incoming,outgoing)>0,'La poignée doit prolonger le segment dans le sens du raccord.');
}

test('La tangence conserve les sommets et la dérivée opposée lors de la conversion d’une quadratique',()=>{
  const p=curvedOutline();
  let smooth=apply(p,'tangent',edge(1),edge(0));
  assert.deepEqual(smooth.vertices,p.vertices);
  const expected=p.vertices[2].map((v,k)=>v+2/3*(p.curves[1][k]-v));
  assert.deepEqual(smooth.curves[1][1],expected);
  assertTangent(smooth,1,0,0);
  smooth=moveDrawingHandle(smooth,1,0,[8,40]);
  assert.deepEqual(smooth.curves[1][0],[8,0]);
  smooth=moveDrawingHandle(smooth,1,0,[-10,-2]);
  assertTangent(smooth,1,0,0);
  smooth=moveDrawingVertex(smooth,0,[-3,5]);
  assertTangent(smooth,1,0,0);
  smooth=moveDrawingVertex(smooth,1,[9,8]);
  assertTangent(smooth,1,0,0);
  const free=apply(smooth,'tangent',edge(0),edge(1));
  assert.deepEqual(moveDrawingHandle(free,1,0,[8,40]).curves[1][0],[8,40]);
});

test('Les deux raccords d’une Bézier suivent leurs bords après division, effacement ou réouverture',()=>{
  let p=apply(apply(curvedOutline(),'tangent',edge(0),edge(1)),'tangent',edge(1),edge(2));
  p=JSON.parse(JSON.stringify(p));
  assertTangent(p,1,0,0);
  assertTangent(p,1,1,3);
  const split=splitDrawingEdge(p,1,.4);
  assert.deepEqual(split.sketchConstraints.map(r=>r.refs.map(s=>s.index)),[[0,1],[2,3]]);
  assertTangent(split,1,0,0);
  assertTangent(split,2,1,4);
  const splitLine=splitDrawingEdge(split,0,.3);
  assert.deepEqual(splitLine.sketchConstraints.map(r=>r.refs.map(s=>s.index)),[[1,2],[3,4]]);
  const removed=removePatternSelection({settings:{customPieces:[p]}},part('control',1,0)).settings.customPieces[0];
  assert.deepEqual(removed.sketchConstraints.map(r=>r.refs.map(s=>s.index)),[[1,2]]);
  assertTangent(removed,1,1,3);
  const closed=apply({...curvedOutline(),closed:true,curves:{0:[[1,2],[4,-1]]}},'tangent',edge(3),edge(0));
  assertTangent(closed,0,0,3);
  const reopened=removePatternSelection({settings:{customPieces:[closed]}},edge(3)).settings.customPieces[0];
  assert.equal(reopened.sketchConstraints.length,0);
  assert.throws(()=>apply({...curvedOutline(),closed:true},'tangent',edge(1),edge(3)),/partagent/);
});
