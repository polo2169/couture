import assert from "node:assert/strict";
import test from "node:test";
import { curveAt, measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { applySketchModification } from "../web/studio-sketch-modify.js";

const panel={id:"panel",name:"Devant",vertices:[[0,0],[20,0],[20,16],[0,16]]};
const make=(piece,extra={})=>({garment:"custom",profile:"femme",measures:{},settings:{customPieces:[piece],...extra}});
const part=(kind,index)=>({id:"panel",kind,index});
const change=(project,kind,index,op,options)=>applySketchModification(project,"panel",part(kind,index),op,options,new Map([["panel",[53,-4]]]));
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
const reference=edge=>({pieceId:"panel",edge});

test("fillet keeps cyclic reference stations, notch positions, seam endpoints, constraints and contiguous hems",()=>{
  const piece={...panel,paper:{vertices:panel.vertices},notches:[{edge:3,fraction:.4},{edge:0,fraction:.6}],
    finishes:[{type:"hem",edges:[3,0],depth:2},{type:"button",position:[4,3]}],
    sketchConstraints:[{type:"fix",refs:[{kind:"vertex",index:3}]},{type:"horizontal",refs:[{kind:"edge",index:0}]}]};
  const project=make(piece,{customSeams:[{a:reference(3),b:reference(1),reverse:true}]});
  const result=change(project,"vertex",0,"fillet",2), next=result.project.settings.customPieces[0];
  assert.deepEqual(result.selection,part("edge",0));
  assert.equal(next.vertices.length,5);
  const [a,b]=next.vertices;
  near(a[0],0);near(a[1],2);near(b[0],2);near(b[1],0);
  for (const t of [.1,.25,.5,.75,.9]) {
    const [x,y]=curveAt(a,next.curves[0],b,t);
    near(Math.hypot(x-2,y-2),2,.0006);
  }
  assert.deepEqual(next.finishes[0].edges,[4,0,1]);
  assert.deepEqual(next.finishes[1],piece.finishes[1]);
  assert.deepEqual(next.sketchConstraints.map(r=>r.refs[0].index),[4,1]);
  near(next.notches[0].fraction*14,16*.4);
  near(next.notches[1].fraction*18+2,20*.6);
  assert.deepEqual(next.paperPositions.map(n=>+n.toFixed(5)),[3.875,4.1,5,6,7]);
  assert.deepEqual(result.project.settings.customSeams,[{a:reference(4),b:reference(2),reverse:true}]);
  assert.deepEqual(piece.vertices,panel.vertices);
});

test("chamfer removes equal distances on straight open legs and rejects disappearing notches and oversized radii",()=>{
  const piece={...panel,closed:false,notches:[{edge:3,fraction:.5}]};
  const next=change(make({...piece,notches:[]}),"vertex",1,"chamfer",3).project.settings.customPieces[0];
  assert.deepEqual(next.vertices,[[0,0],[17,0],[20,3],[20,16],[0,16]]);
  assert.deepEqual(next.curves,{});
  assert.throws(()=>change(make(piece),"vertex",0,"chamfer",3),/deux bords/);
  assert.throws(()=>change(make(panel),"vertex",1,"fillet",17),/longueur/);
  assert.throws(()=>change(make({...panel,notches:[{edge:0,fraction:.02}]}),"vertex",0,"fillet",2),/cran/);
});

test("tight-angle fillets keep a circular radius and reindex every added span",()=>{
  const piece={...panel,closed:false,vertices:[[25,0],[0,0],[25,10]],finishes:[{type:"hem",edges:[0,1]}]};
  const result=change(make(piece),"vertex",1,"fillet",3).project.settings.customPieces[0];
  assert.equal(result.vertices.length,5);
  const center=[result.vertices[1][0],3];
  for (const i of [1,2]) for (const t of [.1,.25,.5,.75,.9]) {
    const [x,y]=curveAt(result.vertices[i],result.curves[i],result.vertices[i+1],t);
    near(Math.hypot(x-center[0],y-center[1]),3,.001);
  }
  assert.deepEqual(result.finishes[0].edges,[0,1,2,3]);
});

test("closed offsets are winding independent, preserve the original and make printable inner parallels",()=>{
  for (const vertices of [panel.vertices,[...panel.vertices].reverse()]) {
    const res=change(make({...panel,vertices}),"body",null,"offset",2);
    const [original,outer]=res.project.settings.customPieces;
    assert.deepEqual(original.vertices,vertices);
    assert.deepEqual(outer.sheetOrigin,[53,-4]);
    assert.deepEqual(original.sheetOrigin,outer.sheetOrigin);
    assert.deepEqual(outer.vertices.map(v=>v[0]).sort((a,b)=>a-b),[-2,-2,22,22]);
    assert.deepEqual(outer.vertices.map(v=>v[1]).sort((a,b)=>a-b),[-2,-2,18,18]);
    assert.throws(()=>change(make({...panel,vertices}),"body",null,"offset",-10),/disparaître/);
  }
  const next=change(make(panel),"edge",0,"offset",1.3).project.settings.customPieces[0];
  assert.deepEqual(next.internalLines,[[[0,1.3],[20,1.3]]]);
  const outside=change(make(panel),"edge",0,"offset",-1.3).project.settings.customPieces.at(-1);
  assert.equal(outside.closed,false);
  assert.equal(outside.sketchRole,"projection");
  assert.deepEqual(outside.vertices,[[0,-1.3],[20,-1.3]]);
  const mark={type:"circle",center:[6,6],diameter:2};
  const circles=change(make({...panel,internalLines:[mark]}),"internal",0,"offset",.5);
  assert.equal(circles.project.settings.customPieces[0].internalLines[1].diameter,3);
});

test("trimming a span between a circle and a cubic keeps both internal runs and the constraints of their original ends",()=>{
  const piece={...panel,internalLines:[[[2,8],[18,8]],{type:"circle",center:[6,8],diameter:4},[[15,3],[15,6],[12,10],[15,12]]],
    sketchConstraints:[{type:"fix",refs:[{kind:"internalVertex",index:0,slot:1}]},{type:"horizontal",refs:[{kind:"internal",index:0}]}]};
  const {project}=change(make(piece),"internal",0,"trim",{point:[10,8]});
  const trimmed=project.settings.customPieces[0];
  assert.deepEqual(trimmed.internalLines[0],[[2,8],[8,8]]);
  assert.equal(trimmed.internalLines[1][1][0],18);
  assert.ok(trimmed.internalLines[1][0][0]>13 && trimmed.internalLines[1][0][0]<15);
  assert.deepEqual(trimmed.sketchConstraints.map(r=>r.refs[0].index),[1,0,1]);
  assert.deepEqual(trimmed.vertices,panel.vertices);
  assert.throws(()=>change(make(piece),"edge",0,"trim",{point:[2,0]}),/fermé/);
  assert.throws(()=>change(make(piece),"internal",0,"trim",{point:[4,8]}),/côté/);
});

test("trim checks sheet positions, preserves guide status and retains neighbouring segments on an open polyline",()=>{
  const sketch={id:"panel",name:"Axe",closed:false,sketchRole:"axis",vertices:[[0,0],[24,0]]};
  const other={id:"border",name:"Cadre",vertices:[[0,0],[10,0],[10,20],[0,20]],sheetOrigin:[58,-14]};
  const project=make(sketch);project.settings.customPieces.push(other);
  const trimmed=change(project,"edge",0,"trim",{point:[10,0]}).project.settings.customPieces;
  assert.deepEqual(trimmed.map(p=>p.vertices.map(row=>row.map(n=>+n.toFixed(5)))),[[[0,0],[5,0]],other.vertices,[[15,0],[24,0]]]);
  assert.deepEqual(trimmed.map(p=>p.sketchRole),["axis",undefined,"axis"]);
  const poly={...sketch,sketchRole:undefined,vertices:[[0,-5],[0,0],[24,0],[24,5]],notches:[{edge:1,fraction:.5}]};
  const line=make(poly);line.settings.customPieces.push(other);
  const drawing=change(line,"edge",1,"trim",{point:[23,0]});
  assert.deepEqual(drawing.project.settings.customPieces[0].vertices,[[0,-5],[0,0],[15,0]]);
  near(drawing.project.settings.customPieces[0].notches[0].fraction,12/15);
  assert.deepEqual(drawing.project.settings.customPieces.at(-1).vertices,[[24,0],[24,5]]);
});

test("les ciseaux conservent les deux arcs de Bézier entre les intersections d’un brouillon",()=>{
  const piece={...panel,closed:false,sketchEditing:true,vertices:[[0,0],[0,30]],sketchStrokes:[
    {closed:false,vertices:[[6,0],[6,30]]},{closed:false,vertices:[[18,0],[18,30]]},
    {closed:false,vertices:[[1,10],[24,10]],curves:{0:[[5,12],[18,12]]}}]};
  const project=make(piece);
  const selected={id:"panel",kind:"draftEdge",stroke:3,index:0};
  const result=applySketchModification(project,"panel",selected,"trim",{point:[12,11.5]});
  const [trimmed]=result.project.settings.customPieces;
  assert.equal(result.project.settings.customPieces.length,1);
  assert.equal(trimmed.sketchEditing,true);
  assert.equal(trimmed.closed,false);
  assert.equal(trimmed.sketchStrokes.length,4);
  const [left,right]=trimmed.sketchStrokes.slice(2);
  near(left.vertices[1][0],6,1e-7);near(right.vertices[0][0],18,1e-7);
  assert.deepEqual(left.vertices[0],[1,10]);assert.deepEqual(right.vertices.at(-1),[24,10]);
  assert.equal(left.curves[0].length,2);assert.equal(right.curves[0].length,2);
  const divided=applySketchModification(project,"panel",selected,"trim",{point:[12,11.5],mode:"split"});
  const stroke=divided.project.settings.customPieces[0].sketchStrokes[2];
  assert.equal(stroke.vertices.length,3);near(stroke.vertices[1][0],12,.02);
  assert.deepEqual(Object.keys(stroke.curves),["0","1"]);
  assert.equal(piece.sketchStrokes.length,3);
});

test("les ciseaux ouvrent un contour et gardent les deux bouts d’un cercle en Bézier",()=>{
  const host={...panel,internalLines:[[[10,-2],[10,18]],{type:"circle",center:[10,8],diameter:6}]};
  const cut=change(make(host),"internal",1,"trim",{point:[13,8]}).project.settings.customPieces[0];
  const arcs=cut.internalLines.slice(1);
  assert.equal(arcs.length,4);
  near(arcs[0][0][0],10,.002);near(arcs[0][0][1],11,.002);
  near(arcs.at(-1).at(-1)[0],10,.002);near(arcs.at(-1).at(-1)[1],5,.002);
  assert.ok(arcs.every(arc=>arc.length===4 && arc.every(([x])=>x<=10.002)));
  const open=change(make(host),"edge",0,"trim",{point:[4,0]}).project.settings.customPieces[0];
  assert.equal(open.closed,false);assert.equal(open.id,panel.id);
  assert.deepEqual(open.vertices[0],[10,0]);
});

test("offsets of Béziers remain editable curves and ellipses use a true normal offset",()=>{
  const piece={...panel,curves:{1:[[30,0],[30,16]]}};
  const copy=change(make(piece),"body",null,"offset",1).project.settings.customPieces.at(-1);
  assert.ok(Object.keys(copy.curves).length);
  const points=Array.from({length:copy.vertices.length},(_,i)=>measureDrawingEdge(copy,i).points).flat();
  near(Math.max(...points.map(p=>p[0])),28.5,.04);
  const ellipse={type:"ellipse",center:[10,8],radii:[4,2]};
  const lines=change(make({...panel,internalLines:[ellipse]}),"internal",0,"offset",1).project.settings.customPieces[0].internalLines.slice(1);
  assert.deepEqual(lines[0][0],[15,8]);
  assert.deepEqual(lines.at(-1).at(-1),lines[0][0]);
  assert.throws(()=>change(make({...panel,internalLines:[ellipse]}),"internal",0,"offset",-1.1),/replier/);
});

test("rectangular arrays include the original and duplicate seam, material and finish records only within the selection",()=>{
  const project=make({...panel,finishes:[{id:"border",type:"hem",edge:0}]},{pieceFabrics:{"fabric/panel":{kind:"denim"}},
    customSeams:[{a:reference(0),b:reference(2)}]});
  const result=change(project,"body",null,"rectangular-pattern",{columns:2,rows:2,dx:30,dy:-19});
  const settings=result.project.settings;
  assert.deepEqual(settings.customPieces.map(p=>p.sheetOrigin),[[53,-4],[83,-4],[53,-23],[83,-23]]);
  assert.equal(settings.customSeams.length,4);
  for (const p of settings.customPieces.slice(1)) {
    assert.deepEqual(settings.customSeams.find(s=>s.a.pieceId===p.id)?.b,{pieceId:p.id,edge:2});
    assert.equal(settings.pieceFabrics["fabric/"+p.id].kind,"denim");
    assert.deepEqual(p.finishes,project.settings.customPieces[0].finishes);
  }
  assert.throws(()=>change(project,"body",null,"rectangular-pattern",{columns:100,rows:1,dx:5,dy:0}),/capacité/);
});

test("circular arrays rotate marks about a local centre, including partial sweeps and fixed orientation",()=>{
  const mark=[[5,6],[9,6]], project=make({...panel,internalLines:[mark]});
  const marks=opts=>change(project,"internal",0,"circular-pattern",opts).project.settings.customPieces[0].internalLines;
  assert.deepEqual(marks({center:[5,5],count:4,angle:360}),[mark,[[4,5],[4,9]],[[5,4],[1,4]],[[6,5],[6,1]]]);
  assert.deepEqual(marks({center:[5,5],count:3,angle:-180,rotate:false}).at(-1),[[1,4],[5,4]]);
  const constrained=make({...panel,sketchConstraints:[{type:"horizontal",refs:[{kind:"edge",index:0}]}]});
  const copy=change(constrained,"body",null,"circular-pattern",{center:[0,0],count:2,angle:90}).project.settings.customPieces.at(-1);
  assert.equal(copy.sketchConstraints[0].type,"vertical");
  assert.deepEqual(copy.sheetOrigin,[35,-2]);
});
