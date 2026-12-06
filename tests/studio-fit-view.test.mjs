import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry, Group, Line, Mesh, Vector3 } from "three";
import { paperStretch } from "../web/studio-strain.js";
import { clothDisplay } from "../web/studio-cloth-display.js";
import { placementDelta } from "../web/studio-placement-drag.js";
import { sewingGuides } from "../web/studio-sewing-guides.js";
import { garmentObj } from "../web/studio-garment-obj.js";
import { fitPanel } from "../web/studio-fit-view.js";

function strip() {
  const g=new BufferGeometry();
  g.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,1,1,1]),2));
  g.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,12,0,12,12,0]),3));
  g.setIndex([0,1,2,2,1,3]); return g;
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} vs ${b}`);
test("les deux bords d’une couture de manche se surlignent sur le même panneau 3D",()=>{
  const edges=[[0,1],[1,3],[3,2],[2,0]].map(pair=>pair.map(index=>({index})));
  const surface=fitPanel({id:"manche",geometry:strip(),edges},p=>p,0);
  const highlight=surface.mesh.children.find(line=>line.isLineSegments && !line.visible && line.material.color.getHex()===0x009dbb);
  surface.select(true,[0,2],true);
  assert.equal(highlight.visible,true);
  assert.equal(highlight.geometry.drawRange.count,4);
  assert.deepEqual([...highlight.geometry.index.array.slice(0,4)],[0,1,3,2]);
  surface.select(true,[1]);
  assert.equal(highlight.geometry.drawRange.count,2);
  assert.deepEqual([...highlight.geometry.index.array.slice(0,2)],[1,3]);
  surface.select(false);
  assert.equal(highlight.visible,false);
  surface.dispose();
});
test("principal extension follows the paper metric under folding, stretch, shear and rotation",()=>{
  const g=strip(), pos=g.attributes.position, strain=paperStretch(g);
  for(const n of strain.update()) near(n,0);
  // Fold a corner across the diagonal between vertices 1 and 2.
  pos.setXYZ(3,6,6,Math.sqrt(72));
  for(const n of strain.update()) near(n,0);
  for (let i=0;i<pos.count;i++) {
    const uv=g.attributes.uv;
    pos.setXYZ(i,4,uv.getX(i)*13.2,uv.getY(i)*10.8+1);
  }
  for(const n of strain.update()) near(n,.10);
  for (let i=0;i<pos.count;i++) {
    const uv=g.attributes.uv;
    pos.setXYZ(i,(uv.getX(i)+uv.getY(i))*12,uv.getY(i)*12,2);
  }
  for(const n of strain.update()) near(n,(Math.sqrt(5)-1)/2);
});
test("display subdivision preserves the physical wire mesh and interpolates strain samples",()=>{
  const base=strip(), display=clothDisplay(base,p=>p,2);
  const fine=new Float32Array(display.geometry.attributes.position.count);
  display.interpolateScalar(new Float32Array([0,.2,0,.2]),fine);
  for(let i=0;i<fine.length;i++) near(fine[i],display.geometry.attributes.uv.getX(i)*.2);
  assert.equal(display.wireIndices.length,5*4*2);
});
test("dragging resolves local placement centimetres, including the visible axis edge on",()=>{
  let delta=placementDelta({x:-2,y:1},{x:1,y:4},-4,11);
  near(delta.x,3); near(delta.y,2);
  delta=placementDelta({x:0,y:0},{x:0,y:3},5,-6);
  near(delta.x,0); near(delta.y,-2);
});
test("arrangement guides pair reversed edge samples and follow the moving pieces",()=>{
  const g=strip(), nodes=[{t:0,index:0},{t:1,index:1}];
  const surface=()=>({mesh:{geometry:g,position:new Vector3()},panel:{edges:[nodes]}});
  const a=surface(), b=surface(), ends=[{a:{pieceId:"a",edge:0},b:{pieceId:"b",edge:0},reverse:true}];
  const guide=sewingGuides({sewingGuides:ends},new Map([["a",a],["b",b]]));
  const position=guide.lines.geometry.attributes.position;
  assert.equal(position.count,6); near(position.getX(0),12*.18); near(position.getX(1),12*.82);
  b.mesh.position.y=8; guide.update(); near(position.getY(1),8); guide.dispose();
});
test("les guides de montage relient les deux rubans et suivent le déplacement de chaque pan",()=>{
  const g=strip();
  const side=()=>({mesh:{geometry:g,position:new Vector3()},panel:{geometry:g}});
  const a=side(), b=side(), links=[{type:"zipper",pieceId:"a",targetId:"b",
    points:[[12,0],[12,-12]],targetPoints:[[0,0],[0,-12]]}];
  b.mesh.position.z=5;
  const guide=sewingGuides({},new Map([["a",a],["b",b]]),links);
  const positions=guide.lines.geometry.attributes.position;
  assert.equal(positions.count,4);
  near(positions.getX(0),12);near(positions.getX(1),0);
  near(positions.getY(2),12);near(positions.getY(3),12);
  near(positions.getZ(3),5);
  b.mesh.position.z=9;guide.update();near(positions.getZ(3),9);
  guide.dispose();g.dispose();
});
test("OBJ contains only the named worn panels with centimetre coordinates, UVs and offset faces",()=>{
  const group=new Group(), surfaces=new Map();
  for (const id of ["front","back"]) {
    const mesh=new Mesh(strip()); mesh.geometry.computeVertexNormals();
    mesh.add(new Line()); group.add(mesh); surfaces.set(id,{mesh});
  }
  group.position.y=2;
  const back=surfaces.get("back").mesh;
  back.position.z=-8; back.geometry.attributes.position.setXYZ(0,0,9,0);
  const text=garmentObj(surfaces,[{id:"front",name:"Devant"},{id:"back",name:"Dos\n#dos"}]);
  assert.match(text,/^#.*centimètre/);
  assert.deepEqual(text.match(/^o .+$/gm),["o Devant","o Dos dos"]);
  assert.equal((text.match(/^v /gm) ?? []).length,8);
  assert.equal((text.match(/^vt /gm) ?? []).length,8);
  assert.equal((text.match(/^vn /gm) ?? []).length,8);
  assert.match(text,/^v 0 11 -8$/m); assert.match(text,/^f 5\/5\/5 6\/6\/6 7\/7\/7$/m);
  assert.doesNotMatch(text,/^l /m);
});
