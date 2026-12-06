import test from "node:test";
import assert from "node:assert/strict";
import {curveAt, edgeCount, edgeOf, measureDrawingEdge, piecePath} from "../web/custom-drawing-geometry.js";
import {buildSketchShape, pointFromSketchValues} from "../web/studio-sketch-create-geometry.js";

const world = (s,p) => p.map((v,k) => v+s.sheetOrigin[k]);
const vertices = s => s.vertices.map(p => world(s,p));
const near = (a,b,tol=.00002) => assert.ok(Math.abs(a-b) < tol, a+" / "+b);
function checkCurve(s, check) {
  for (let i=0; i<edgeCount(s); i++) {
    for (let j=0; j<=10; j++) check(world(s,curveAt(...edgeOf(s,i),j/10)));
  }
}

test("les trois rectangles conservent leurs coins et leur taille dans les coordonnées de la feuille", () => {
  const corner = buildSketchShape("rect-corners",[[120,234], [96,250]]);
  assert.deepEqual(vertices(corner), [[120,234], [96,234], [96,250], [120,250]]);
  const centered = buildSketchShape("rect-center", [[108,242], [96,250]]);
  assert.deepEqual(vertices(centered), vertices(corner));
  const tilted = buildSketchShape("rect-three", [[2,5], [5,9], [10,9]]);
  const [a,b,c,d] = vertices(tilted), side=(p,q)=>p.map((v,i)=>q[i]-v);
  near(a[0],2);near(a[1],5);
  near(b[0],5);near(b[1],9);
  near(Math.hypot(...side(b,c)),4);
  near(side(a,b).reduce((sum,v,i)=>sum+v*side(b,c)[i], 0),0);
  near(Math.hypot(...side(c,d)),5);
});

test("les modes de cercle ont la même circonférence et leurs arcs restent des Bézier éditables", () => {
  for (const [mode,points] of [
    ["circle-radius", [[250,42],[270,42]]], ["circle-diameter",[[230,42],[270,42]]],
    ["circle-three", [[250,22],[230,42],[270,42]]]
  ]) {
    const s = buildSketchShape(mode,points);
    assert.equal(s.closed,true);
    assert.match(piecePath(s),/ C.* Z$/);
    checkCurve(s,p=>near(Math.hypot(p[0]-250,p[1]-42),20,.0002));
    near(s.vertices.reduce((sum,_,i)=>sum+measureDrawingEdge(s,i).length,0),40*Math.PI,.05);
  }
  assert.throws(()=>buildSketchShape("circle-three",[[0,0],[1,1],[2,2]]),/droite/);
  assert.throws(()=>buildSketchShape("circle-radius",[[0,0],[260,0]]),/250 cm/);
});

test("les arcs ouverts suivent le point de passage et permettent les deux sens et les grands balayages", () => {
  const s = buildSketchShape("arc-three", [[12,0],[0,12],[-12,0]]);
  assert.equal(s.closed,false);
  assert.deepEqual(vertices(s)[0],[12,0]);
  assert.deepEqual(vertices(s).at(-1),[0,12]);
  assert.ok(vertices(s).some(p=>Math.abs(p[0]+12)<1e-5 && Math.abs(p[1])<1e-5));
  assert.doesNotMatch(piecePath(s),/ Z/);
  const total = arc => Array.from({length:edgeCount(arc)},(_,i)=>measureDrawingEdge(arc,i).length).reduce((a,b)=>a+b,0);
  near(total(s),18*Math.PI,.035);
  for (const clockwise of [true,false]) {
    const arc = buildSketchShape("arc-center",[[0,0],[12,0],[0,500]],{clockwise});
    near(total(arc),(clockwise ? 6 : 18)*Math.PI,.035);
    assert.deepEqual(vertices(arc).at(-1),[0,12]);
  }
});

test("les deux conventions de polygone et les saisies exactes respectent le sommet ou l’apothème", () => {
  const p = [[1,1],[5,1]];
  const inscribed = buildSketchShape("polygon-inscribed",p,{sides:5});
  const outer = buildSketchShape("polygon-circumscribed",p,{sides:5});
  assert.equal(outer.vertices.length,5);
  assert.deepEqual(vertices(inscribed)[0],p[1]);
  const [a,b] = vertices(outer);
  near((a[0]+b[0])/2,5);near((a[1]+b[1])/2,1);
  assert.throws(()=>buildSketchShape("polygon-inscribed",p,{sides:2}),/nombre de côtés/);
  const ticket = pointFromSketchValues("rect-center",[[28,32]],[16,-6]);
  assert.deepEqual(ticket,[36,29]);
  const angle = pointFromSketchValues("arc-center",[[2,2],[6,2]],[270],{clockwise:false});
  near(angle[0],2);near(angle[1],6);
  assert.throws(()=>pointFromSketchValues("arc-center",[[2,2],[6,2]],[360]),/valeurs/);
});

test("ellipse et rainure orientées gardent leurs cotes et des bords tangents du plan à la coupe", () => {
  const a=[10,20], b=[16,28];
  const tip=pointFromSketchValues("ellipse-axes",[a,b],[3]);
  const ellipse=buildSketchShape("ellipse-axes",[a,b,tip]);
  checkCurve(ellipse,p=>{
    const x=(p[0]-10)*.6+(p[1]-20)*.8, y=-(p[0]-10)*.8+(p[1]-20)*.6;
    near((x/10)**2+(y/3)**2,1,.00004);
  });
  const side=pointFromSketchValues("slot-centers",[a,b],[6]);
  const slot=buildSketchShape("slot-centers",[a,b,side]);
  const edges=slot.vertices.map((_,i)=>edgeOf(slot,i));
  const flats=edges.filter(([,control])=>!control);
  assert.equal(flats.length,2);
  for (const [start,,end] of flats) near(Math.hypot(...start.map((v,k)=>v-end[k])),10);
  near(slot.vertices.reduce((sum,_,i)=>sum+measureDrawingEdge(slot,i).length,0),20+6*Math.PI,.035);
  assert.throws(()=>buildSketchShape("slot-centers",[a,b,a]),/flanc/);
});

test("points, axes et textes sont des guides déplaçables autour de leur propre origine", () => {
  const axis = buildSketchShape("centerline",[[300,300],[300,290]]);
  assert.equal(axis.sketchRole,"axis");
  assert.equal(axis.closed,false);
  assert.deepEqual(vertices(axis),[[300,300],[300,290]]);
  const point=buildSketchShape("sketch-point",[[340,9]]);
  assert.deepEqual(vertices(point),[[340,9]]);
  assert.equal(point.sketchRole,"point");
  const text=buildSketchShape("sketch-text",[[2,3]],{text:"  Pliure dos  "});
  assert.deepEqual(vertices(text),[[2,3]]);
  assert.equal(text.sketchText,"Pliure dos");
  assert.throws(()=>buildSketchShape("sketch-text",[[1,2]],{text:" "}),/texte/);
});

test("la conique conserve son pôle et la spline continue interpole chaque point avec des tangentes colinéaires", () => {
  const parabola=buildSketchShape("conic-three",[[5,10],[15,10],[10,-6]]);
  assert.deepEqual(world(parabola,parabola.curves[0]),[10,-6]);
  assert.deepEqual(world(parabola,curveAt(...edgeOf(parabola,0),.5)),[10,2]);
  assert.throws(()=>buildSketchShape("conic-three",[[0,0],[12,0],[3,0]]),/contrôle/);
  const anchors=[[405,10],[410,13],[430,19],[440,10],[450,10]];
  const spline=buildSketchShape("spline-fit",anchors);
  assert.equal(spline.closed,false);
  for (const [i,p] of vertices(spline).entries()) {
    near(p[0],anchors[i][0]);near(p[1],anchors[i][1]);
    if (i===0 || i===anchors.length-1) continue;
    const incoming=world(spline,spline.curves[i-1][1]).map((v,k)=>p[k]-v);
    const outgoing=world(spline,spline.curves[i][0]).map((v,k)=>v-p[k]);
    near(incoming[0]*outgoing[1]-incoming[1]*outgoing[0],0,.0001);
    assert.ok(incoming[0]*outgoing[0]+incoming[1]*outgoing[1]>0);
  }
  assert.throws(()=>buildSketchShape("spline-fit",[...anchors,anchors.at(-1)]),/successifs/);
  assert.throws(()=>buildSketchShape("spline-fit",anchors.slice(0,1)),/2 à 128/);
});
