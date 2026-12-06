import test from "node:test";
import assert from "node:assert/strict";
import { asCubic, canCloseDrawing, curveAt, edgeOf, measureDrawingEdge, moveDrawingVertex, piecePath, splitDrawingEdge } from "../web/custom-drawing-geometry.js";
import { mirroredPiece } from "../web/studio-drafting.js";
import { studioMesh } from "../web/studio-mesh.js";
import { removePatternSelection } from "../web/studio-remove.js";
import { internalLinePath } from "../web/studio-shapes.js";

const panel = {id:"panel",name:"Devant",vertices:[[0,0],[20,0],[20,20],[0,20]],curves:{0:[[4,-8],[16,8]]},closed:true};
const cubic = (a,b,c,d,t)=>a.map((v,k)=>(1-t)**3*v+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*d[k]);
const close = (a,b)=>a.forEach((v,k)=>assert.ok(Math.abs(v-b[k])<1e-8));

test("les inflexions d’une cubique sont communes à la feuille, aux coutures et au maillage",()=>{
  assert.match(piecePath(panel),/C4 -8 16 8 20 0/);
  assert.equal(internalLinePath([[0,0],[4,-8],[16,8],[20,0]]),"M0 0 C4 -8 16 8 20 0");
  const {points,length,parameter,fraction} = measureDrawingEdge(panel,0);
  assert.ok(length>22 && length<25);
  points.forEach((p,i)=>{
    const ref=cubic([0,0],[4,-8],[16,8],[20,0],i/(points.length-1));
    assert.ok(Math.hypot(...p.map((v,k)=>v-ref[k]))<.000008);
  });
  assert.ok(Math.abs(fraction(parameter(.24))-.24)<1e-8);
  const edgePaths=panel.vertices.map((_,i)=>measureDrawingEdge(panel,i).points);
  const mesh=studioMesh({edgePaths},1);
  const ys=mesh.edges[0].map(node=>mesh.points[node.index].y);
  assert.ok(Math.min(...ys)<-2.2 && Math.max(...ys)>2.2);
});

test("la division par de Casteljau et la conversion quadratique conservent exactement le tracé",()=>{
  const t=.39, split=splitDrawingEdge(panel,0,t);
  for(let i=0;i<=100;i++){
    const u=i/100, segment=u<t ? 0 : 1;
    close(curveAt(...edgeOf(split,segment),segment===0 ? u/t : (u-t)/(1-t)),curveAt(...edgeOf(panel,0),u));
    for (const control of [null,[9,-10]]) {
      const handles=asCubic([0,0],control,[20,0]);
      close(curveAt([0,0],handles,[20,0],u),curveAt([0,0],control,[20,0],u));
    }
  }
  const mirrored=mirroredPiece(panel,[35,0]);
  close(mirrored.curves[0][0],[-4,-8]);
  close(mirrored.curves[0][1],[-16,8]);
  const shifted=moveDrawingVertex(panel,0,[0,3]);
  assert.deepEqual(shifted.curves[0],[[4,-5],[16,8]]);
  const removed=removePatternSelection({settings:{customPieces:[panel]}},{id:"panel",kind:"control",index:0,slot:1});
  assert.deepEqual(removed.settings.customPieces[0].curves[0],[4,-8]);
  assert.ok(canCloseDrawing({...panel,closed:false,vertices:panel.vertices.slice(0,2)}));
});
