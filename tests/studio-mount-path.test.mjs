import test from "node:test";
import assert from "node:assert/strict";
import { extendEdges, mountPath, projectEdge, traceTape, slideTape, tapeRange,
  mountSeams, mountedFinish, mountConflict, openingPair } from "../web/studio-mount-path.js";
import { frontNecklineEdges, collarBackOptions } from "../web/studio-neckline.js";

function panel(id,points){
  const edgePaths=points.map((p,i)=>[p,points[(i+1)%points.length]]);
  return {id,name:id,seam:points,edgePaths,edgeLengths:edgePaths.map(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1]))};
}
const piece=panel("a",[[0,0],[20,0],[20,12],[20,50],[0,50]]);

test("l’encolure cumule tous les tronçons libres entre deux coutures d’épaule",()=>{
  const front=panel("front",[[0,60],[0,4],[10,0],[18,5],[20,6],[26,0],[34,4],[34,60]]);
  const back=panel("back",[[0,60],[0,4],[10,0],[18,2],[26,0],[34,4],[34,60]]);
  const settings={customSeams:[[1,4],[5,1]].map(([left,right])=>({a:{pieceId:front.id,edge:left},b:{pieceId:back.id,edge:right}}))};
  const edges=frontNecklineEdges(front,[back],settings);
  assert.deepEqual(edges,[2,3,4]);
  assert.deepEqual(collarBackOptions(front,edges,[back],settings)[0].edges,[2,3]);
  assert.deepEqual(extendEdges([0,1],4,5),[4,0,1]);
  assert.deepEqual(extendEdges([4,0,1],1,5),[4,0]);
  assert.equal(extendEdges([1],4,5),null);
});

test("deux points sur des bords successifs suivent le contour dans les deux sens",()=>{
  const a=projectEdge(piece,1,[18,6]), b=projectEdge(piece,2,[21,32]);
  const run=traceTape(piece,a,b);
  assert.deepEqual(run.ref.edges,[1,2]);
  assert.deepEqual(run.path.points,[[20,6],[20,12],[20,32]]);
  const inverse=traceTape(piece,b,a);
  assert.equal(inverse.ref.reverse,true);
  assert.deepEqual(inverse.path.points,run.path.points.slice().reverse());
  const second=traceTape(piece,projectEdge(piece,4,[0,6]),projectEdge(piece,4,[0,31.9]),run.path.length,.3);
  assert.ok(second.matched);
  assert.deepEqual(second.marker,[0,32]);
  assert.equal(second.path.length,26);
  assert.equal(traceTape(piece,a,a),null);
});

test("l’ajustement du curseur de fin mesure la longueur de la courbe et respecte le départ",()=>{
  const curved={...piece,edgePaths:piece.edgePaths.slice()};
  curved.edgePaths[1]=[[20,0],[23,4],[23,8],[20,12]];
  const path=mountPath(curved,{edge:1},true);
  assert.equal(path.length,14);
  assert.deepEqual(tapeRange(path,0,7),[0,.5]);
  assert.equal(tapeRange(path,5,11),null);
  const shortened=slideTape(curved,path,"base",[23,6.1],7,.25);
  assert.equal(shortened.matched,true);
  assert.deepEqual(shortened.path.points.at(-1),[23,6]);
  const shifted=slideTape(curved,shortened.path,"top",[23,4],null,0);
  assert.equal(shifted.path.length,2);
  assert.ok(shifted.path.start<shifted.path.end);
});

test("seule la couture exacte entre les deux bords peut être remplacée par un zip",()=>{
  const mate={...piece,id:"b"};
  const paths=[mountPath(piece,{edge:4},true),mountPath(mate,{edge:4},true)];
  const seams=[{a:{pieceId:"a",edge:4},b:{pieceId:"b",edge:4}}];
  assert.equal(mountSeams(paths,seams).canReplace,true);
  assert.equal(mountSeams([paths[0],null],seams).canReplace,false);
  assert.equal(mountSeams([paths[0],mountPath(mate,{edge:4,zipRange:[.2,1]},true)],seams).canReplace,false);
  assert.equal(mountSeams(paths,[{...seams[0],b:{pieceId:"c",edge:4}}]).canReplace,false);
});

test("un zip existant s’édite depuis le second ruban et le pli n’est pas un bord libre",()=>{
  const pieces=[{id:"a",finishes:[{type:"zipper",id:"z",edges:[1,2],target:{pieceId:"b",edge:4}}]}];
  assert.deepEqual(mountedFinish(pieces,"zipper","b",4),{pieceId:"a",finishId:"z"});
  assert.equal(mountedFinish(pieces,"zipper","a",0),null);
  assert.match(mountConflict({...piece,fold:true},4,{customPieces:pieces}),/pli/);
  assert.equal(mountConflict(piece,2,{customPieces:pieces},"a","z"),"");
  assert.match(mountConflict(piece,2,{customPieces:pieces}),/zip/);
  const front={...piece,name:"Devant · pan gauche"}, other={...piece,id:"b",name:"Devant · pan droit"};
  assert.deepEqual(openingPair(front,[other]),{edges:[4],target:{pieceId:"b",edges:[4]}});
  assert.equal(openingPair(front,[piece]),null);
});


test("les deux demi-encolures vont de chaque épaule au bon ruban",()=>{
  const a=panel("left",[[0,50],[0,4],[8,0],[13,3],[15,5],[15,50]]);
  const b=panel("right",[[15,50],[15,5],[17,3],[22,0],[30,4],[30,50]]);
  const dos=panel("back",[[0,50],[0,4],[8,0],[22,0],[30,4],[30,50]]);
  const settings={customPieces:[{id:"left",finishes:[{type:"zipper",edge:4,target:{pieceId:"right",edges:[0]}}]},b,dos],
    customSeams:[{a:{pieceId:"back",edge:1},b:{pieceId:"left",edge:1}},
      {a:{pieceId:"back",edge:3},b:{pieceId:"right",edge:3}}]};
  assert.deepEqual(frontNecklineEdges(a,[b,dos],settings),[2,3]);
  assert.deepEqual(frontNecklineEdges(b,[a,dos],settings),[1,2]);
});
