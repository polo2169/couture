import test from "node:test";
import assert from "node:assert/strict";
import { measureDrawingEdge } from "../web/custom-drawing-geometry.js";
import { studioMesh } from "../web/studio-mesh.js";
import { createStudioCloth } from "../web/studio-cloth.js";
import { dimensions, modelBody } from "../web/mannequin-measurements.js";
import { mirroredPiece } from "../web/studio-drafting.js";
import { removePatternSelection } from "../web/studio-remove.js";
import { circleOutline, curveThrough, internalLineLabel, internalLinePath } from "../web/studio-shapes.js";

test("les quatre diamètres sont exacts et les arcs du cercle sont tangents et éditables", () => {
  for (const diameter of [.6, 8.75, 43, 250]) {
    const piece = circleOutline(diameter);
    const n = piece.vertices.length, r = diameter/2;
    for (let i=0; i<n; i++) {
      const start = piece.vertices[i], end = piece.vertices[(i+1)%n], c = piece.curves[i];
      const next = piece.curves[(i+1)%n];
      const tangentError = Math.abs((end[0]-c[0])*(next[1]-end[1])-(end[1]-c[1])*(next[0]-end[0]));
      assert.ok(tangentError < .001);
      for (let step=0; step<=10; step++) {
        const t=step/10;
        const xy=start.map((v,k)=>(1-t)**2*v+2*t*(1-t)*c[k]+t*t*end[k]);
        assert.ok(Math.abs(Math.hypot(...xy)-r) < .00202);
      }
    }
    const xs=piece.vertices.map(p=>p[0]), ys=piece.vertices.map(p=>p[1]);
    assert.equal(Math.max(...xs)-Math.min(...xs),diameter);
    assert.equal(Math.max(...ys)-Math.min(...ys),diameter);
  }
  for (const value of [.5, 251, NaN, Infinity]) assert.throws(()=>circleOutline(value),/diamètre/);
});

test("le papier circulaire se triangule dans l’essayage à sa taille physique", () => {
  const piece = circleOutline(24);
  const edgePaths = piece.vertices.map((_,i)=>measureDrawingEdge(piece,i).points);
  const {indices,points,edges} = studioMesh({edgePaths},2);
  assert.equal(edges.length,piece.vertices.length);
  let area = 0;
  for (let i=0; i<indices.length; i+=3) {
    const [a,b,c] = indices.slice(i,i+3).map(index=>points[index]);
    const cross = (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    assert.ok(cross>0);
    area += cross/2;
  }
  assert.ok(Math.abs(area/(Math.PI*12**2)-1) < .01);
});

test("en 3D le bord du disque conserve son diamètre sur les quatre faces du buste", () => {
  const radius = 12, circle = circleOutline(2*radius);
  const edgePaths = circle.vertices.map((_,i)=>measureDrawingEdge(circle,i).points);
  const piece = {id:"disque",edgePaths,seam:edgePaths.flatMap(path=>path.slice(0,-1))};
  const d = dimensions({profile:"femme"}), body=modelBody(d);
  const cylinderRadius = d.chest/(2*Math.PI)+1.25;
  for (const [face,angle] of Object.entries({front:0,right:-Math.PI/2,back:Math.PI,left:Math.PI/2})) {
    const mount={face,level:"chest",ease:3,x:2,y:-4};
    const {panels:[panel]}=createStudioCloth({pieces:[piece]}, {disque:mount},d,body);
    const pos = panel.geometry.attributes.position;
    const nodes = panel.edges.flatMap(edge=>edge.slice(0,-1).map(node=>node.index));
    const top = Math.max(...nodes.map(i=>pos.getY(i)));
    const local = i=>{
      // Unroll the posed 3D boundary into centimetres around its cylinder.
      const x=pos.getX(i)-mount.ease*Math.sin(angle), z=pos.getZ(i)-mount.ease*Math.cos(angle);
      const delta=Math.atan2(x*Math.cos(angle)-z*Math.sin(angle),x*Math.sin(angle)+z*Math.cos(angle));
      return [cylinderRadius*delta-mount.x,top-pos.getY(i)-radius];
    };
    const ring=nodes.map(local);
    for (let i=0; i<ring.length; i++) {
      const a=ring[i], b=ring[(i+1)%ring.length];
      assert.ok(Math.abs(Math.hypot(...a)-radius)<.025);
      assert.ok(Math.abs(Math.hypot((a[0]+b[0])/2,(a[1]+b[1])/2)-radius)<.09);
    }
    for (const axis of [0,1]) {
      const coordinates=ring.map(p=>p[axis]);
      assert.ok(Math.abs(Math.max(...coordinates)-Math.min(...coordinates)-2*radius)<.001);
    }
    panel.geometry.dispose();
  }
});

test("le tracé passe par le point désigné pour les contours et les repères courbes", () => {
  const a=[3,9], b=[13,12], through=[6,7], c=curveThrough(a,b,through);
  assert.deepEqual(a.map((x,k)=>(x+2*c[k]+b[k])/4),through);
  assert.equal(internalLinePath([a,c,b]), "M3 9 Q4 3.5 13 12");
  assert.equal(internalLinePath([a,b]), "M3 9 L13 12");
  for (const invalid of [null, {type:"ellipse"}, {type:"circle",center:null}]) {
    assert.equal(internalLinePath(invalid),"");
    assert.ok(internalLineLabel(invalid,0));
  }
});

test("un cercle interne garde son diamètre au miroir et se supprime indépendamment du panneau", () => {
  const mark={type:"circle",center:[4,3],diameter:2.4};
  const piece={id:"p",name:"Bande",closed:true,vertices:[[0,0],[12,0],[12,7],[0,7]],
    internalLines:[[[2,1],[9,1]],mark]};
  assert.equal(internalLineLabel(mark,1),"Cercle interne 2 · Ø 2,4 cm");
  assert.match(internalLinePath(mark),/^M2.8 3 a1.2 1.2 .* Z$/);
  const other=mirroredPiece(piece,[20,10]);
  assert.deepEqual(other.internalLines[1], {...mark,center:[-4,3]});
  const next=removePatternSelection({settings:{customPieces:[piece]}},{id:"p",kind:"internal",index:1});
  assert.deepEqual(next.settings.customPieces[0].internalLines,[piece.internalLines[0]]);
  assert.deepEqual(piece.internalLines[1],mark);
});
