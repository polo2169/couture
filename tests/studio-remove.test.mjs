import test from "node:test";
import assert from "node:assert/strict";
import { appendSketchVertex, closeSketch, removePatternSelection } from "../web/studio-remove.js";
import { edgeCount, isDrawingClosed, piecePath } from "../web/custom-drawing-geometry.js";

const shape = id => ({id, name:id, closed:true, vertices:[[0,0],[20,0],[20,30],[0,30]], curves:{0:[9,-3],3:[-2,15]},
  notches:[{edge:0,fraction:.3},{edge:2,fraction:.25}], internalLines:[[[0,5],[5,4]],[[0,6],[1,8],[6,9]]]});
const ref = (pieceId,edge)=>({pieceId,edge});
const seam = (a,b,c,d)=>({a:ref(a,b),b:ref(c,d),reverse:true});
const del = (project,kind,index)=>removePatternSelection(project,{id:"a",kind,index},[10,12]);

test("Une sauvegarde JSON antérieure au champ closed possède un bord de fermeture sélectionnable",()=>{
  const project = JSON.parse('{"garment":"custom","settings":{"customPieces":[{"id":"a","name":"Devant","vertices":[[0,0],[20,0],[20,30],[0,30]]}]}}');
  const piece = project.settings.customPieces[0];
  assert.ok(isDrawingClosed(piece));
  assert.equal(edgeCount(piece),4);
  assert.match(piecePath(piece),/L0 0 Z$/);
  const pieces = del(project,"edge",3).settings.customPieces;
  assert.equal(pieces.length,1);
  assert.equal(isDrawingClosed(pieces[0]),false);
  assert.equal(edgeCount(pieces[0]),3);
  assert.deepEqual(pieces[0].vertices,piece.vertices);
});

test("Supprimer une pièce libère coutures, montage, tissus, raccords de motif et déplacements de ses exemplaires",()=>{
  const a=shape("a"),b=shape("ab"),c=shape("c");
  const moves = {"a:1":{},"lining/a:2":{},"ab:1":{}};
  const pairs=[{reference:{id:"lining/a:2"},target:{id:"c:1"}},{reference:{id:"ab:1"},target:{id:"c:2"}}];
  const settings={customPieces:[a,b,c],customSeams:[seam("a",0,"a",3),seam("ab",0,"a",1),seam("ab",2,"c",1)],
    pieceFabrics:{"fabric/a":{},"lining/a":{},"fabric/ab":{}}, customMounts:{a:{},ab:{}},
    placement:{base:"original",moves},materialPlacements:{lining:{base:"original",moves}},motifMatches:{roll:{pairs}}};
  const next=del({settings},"body").settings;
  assert.deepEqual(next.customPieces,[b,c]);
  assert.deepEqual(next.customSeams,[settings.customSeams[2]]);
  assert.deepEqual(next.pieceFabrics,{"fabric/ab":{}});
  assert.deepEqual(next.customMounts,{ab:{}});
  assert.deepEqual(next.motifMatches.roll.pairs,[pairs[1]]);
  assert.deepEqual(next.placement.moves,{"ab:1":{}});
  assert.deepEqual(next.materialPlacements.lining.moves,{"ab:1":{}});
  assert.equal(settings.placement.moves["a:1"],moves["a:1"]);
  assert.equal(settings.customSeams.length,3);
});

test("Un sommet fusionne les bords voisins ; les coutures intactes restent associées aux bons bords",()=>{
  const a=shape("a"),b=shape("b"),settings={customPieces:[a,b],
    customSeams:[seam("a",0,"b",0),seam("a",1,"a",2),seam("a",3,"b",1)]};
  const next=del({settings},"vertex",0).settings;
  assert.equal(next.customPieces[0].closed,true);
  assert.deepEqual(next.customPieces[0].vertices,a.vertices.slice(1));
  assert.deepEqual(next.customPieces[0].curves,{});
  assert.deepEqual(next.customSeams,[seam("a",0,"a",1)]);
  assert.equal(next.customPieces[0].notches[0].edge,2);
  assert.equal(next.customPieces[0].notches[1].edge,1);
});

test("Effacer un bord ouvre le seul contour concerné et préserve les autres courbes et crans",()=>{
  const a=shape("a"),b=shape("b"),c=shape("c");
  const settings={customPieces:[a,b,c],customSeams:[seam("a",1,"b",1),seam("b",2,"c",2)]};
  const next=del({settings},"edge",0).settings;
  const opened=next.customPieces[0];
  assert.equal(opened.closed,false);
  assert.deepEqual(opened.vertices,[...a.vertices.slice(1),a.vertices[0]]);
  assert.deepEqual(opened.curves,{2:a.curves[3]});
  assert.deepEqual(opened.notches,[{edge:1,fraction:.25}]);
  assert.deepEqual(opened.internalLines,a.internalLines);
  assert.deepEqual(next.customSeams,[settings.customSeams[1]]);
});

test("Les deux portions d’une esquisse ouverte restent à leur place sur la feuille",()=>{
  const a={...shape("a"),closed:false,vertices:[[0,0],[1,1],[2,1],[3,0],[4,2]]};
  const settings={customPieces:[a]};
  const next=del({settings},"edge",1).settings.customPieces;
  assert.equal(next[0].id,"a");
  assert.notEqual(next[1].id,"a");
  assert.deepEqual(next.map(p=>p.sheetOrigin),[[10,12],[10,12]]);
  assert.deepEqual(next.map(p=>p.vertices),[a.vertices.slice(0,2),a.vertices.slice(2)]);
  assert.deepEqual(next.map(p=>p.curves),[{0:a.curves[0]},{1:a.curves[3]}]);
  assert.deepEqual(next.map(p=>p.notches),[[a.notches[0]],[{edge:0,fraction:.25}]]);
  assert.equal(del({settings:{customPieces:next}},"edge",0).settings.customPieces.length,1);
});

test("Les crans, tracés internes droits ou courbes, poignées et repères importés se suppriment individuellement",()=>{
  const a=shape("a");
  a.paper={vertices:a.vertices,marks:[{label:"Poche"},{label:"Ourlet"}]};
  const settings={customPieces:[a],customSeams:[seam("a",1,"a",3)]};
  for (const [kind,index,inspect,expected] of [
    ["internal",0,p=>p.internalLines,[a.internalLines[1]]],
    ["internal",1,p=>p.internalLines,[a.internalLines[0]]],
    ["notch",0,p=>p.notches,[a.notches[1]]],
    ["control",3,p=>p.curves,{"0":a.curves[0]}],
    ["paperMark",1,p=>p.paper.marks,[a.paper.marks[0]]],
  ]) {
    const next=del({settings},kind,index).settings;
    assert.deepEqual(inspect(next.customPieces[0]),expected);
    assert.deepEqual(next.customSeams,settings.customSeams);
  }
});

test("Rouvrir puis retracer un gabarit au pli garde les stations de référence et le bord au pli",()=>{
  const a=shape("a");
  a.paper={vertices:a.vertices,marks:[],fold:true};
  const opened=del({settings:{customPieces:[a]}},"edge",1).settings.customPieces[0];
  assert.deepEqual(opened.paperPositions,[2,3,4,5]);
  const fixed=closeSketch(appendSketchVertex(opened,[22,15]));
  assert.deepEqual(fixed.paperPositions,[0,1,1.5,2,3]);
  assert.deepEqual(fixed.vertices,[a.vertices[0],a.vertices[1],[22,15],a.vertices[2],a.vertices[3]]);
  assert.deepEqual(fixed.curves,{0:a.curves[0],4:a.curves[3]});
  assert.deepEqual(fixed.notches,[{edge:0,fraction:.3},{edge:3,fraction:.25}]);
});
