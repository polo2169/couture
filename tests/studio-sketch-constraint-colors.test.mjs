import test from "node:test";
import assert from "node:assert/strict";
import { sketchConstraintColors } from "../web/studio-sketch-constraint-colors.js";
import { pickSketchConstraint } from "../web/studio-sketch-constraints.js";
import { finishSketchPiece } from "../web/studio-sketch-strokes.js";

const edge=index=>({kind:"edge",index});
const vertex=index=>({kind:"vertex",index});
const rule=(type,...refs)=>({type,refs});

test("l’encre suit l’application et la libération d’une contrainte, y compris sur un segment déjà horizontal",()=>{
  const piece={id:"p",vertices:[[0,0],[12,0],[12,8],[0,8]]}, ref={...edge(0),id:piece.id};
  const apply=p=>pickSketchConstraint("constraint-horizontal",p,ref).piece;
  assert.deepEqual(sketchConstraintColors(piece).strokes[0].edges,Array(4).fill("free"));
  const p=apply(piece);
  assert.deepEqual(sketchConstraintColors(p).strokes[0].edges,["constrained","free","free","free"]);
  assert.deepEqual(sketchConstraintColors(apply(p)),sketchConstraintColors(piece));
});

test("un point fixé peut immobiliser le bout d’un tracé interne par coïncidence ; ses poignées de Bézier restent libres",()=>{
  const piece={vertices:[[0,0],[6,0],[12,8]],curves:{1:[[8,0],[12,3]]},
    internalLines:[[[0,0],[6,0]],[[0,0],[2,4],[4,2],[6,0]]],
    sketchConstraints:[rule("fix",vertex(0)),rule("fix",vertex(1)),rule("fix",vertex(2))]};
  for(let i=0;i<2;i++)for(let slot=0;slot<2;slot++)
    piece.sketchConstraints.push(rule("coincident",vertex(slot),{kind:"internalVertex",index:i,slot}));
  const colors=sketchConstraintColors(piece);
  assert.deepEqual(colors.strokes[0].vertices,["fixed","fixed","fixed"]);
  assert.deepEqual(colors.strokes[0].edges,["fixed","constrained","fixed"]);
  assert.deepEqual(colors.internals,["fixed","constrained"]);
  assert.deepEqual(colors.internalVertices,[["fixed","fixed"],["fixed","fixed"]]);
});

test("le trait interne, le bord droit et sa courbe tangente gardent leurs propres relations",()=>{
  const piece={vertices:[[0,0],[6,0],[9,4],[9,10]],curves:{1:[[8,0],[9,2]]},
    internalLines:[[[0,3],[6,3]],{type:"circle",center:[4,3],diameter:2}],
    sketchConstraints:[rule("tangent",edge(0),edge(1)),rule("parallel",edge(0),{kind:"internal",index:0})]};
  const colors=sketchConstraintColors(piece);
  assert.deepEqual(colors.internals,["constrained","free"]);
  assert.deepEqual(colors.strokes[0].edges,["constrained","constrained","free","free"]);
});

test("le bord de fermeture et les contraintes multi-tracés ont une couleur avant et après validation",()=>{
  const p={vertices:[[0,0],[10,0],[10,8],[0,8]],closed:false,sketchLoop:true,
    sketchConstraints:[rule("vertical",edge(3))],
    sketchStrokes:[{vertices:[[2,1],[8,1]],closed:false}],
    sketchRelations:[rule("parallel",{...edge(0),stroke:0},{...edge(0),stroke:1})]};
  const before=sketchConstraintColors(p), after=sketchConstraintColors(finishSketchPiece(p));
  assert.deepEqual(before.strokes[0].edges,["constrained","free","free","constrained"]);
  assert.deepEqual(before.strokes[1].edges,["constrained"]);
  assert.deepEqual(after.strokes[0].edges,before.strokes[0].edges);
  assert.deepEqual(after.internals,["constrained"]);
});
