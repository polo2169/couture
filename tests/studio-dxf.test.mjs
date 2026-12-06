import assert from "node:assert/strict";
import test from "node:test";
import { readDxf, dxfPieces } from "../web/studio-dxf.js";

const header="0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n";
const end="0\nENDSEC\n0\nEOF\n";
const light="0\nLWPOLYLINE\n8\nDevant\n90\n4\n70\n1\n10\n5000\n20\n200\n10\n5100\n20\n200\n10\n5100\n20\n400\n10\n5000\n20\n400\n";
test("importe des contours DXF à l’échelle et ignore les entités ouvertes",()=>{
  const doc=readDxf(header+light+light.replace("Devant","Trait").replace("70\n1","70\n0")+end);
  assert.equal(doc.units,"mm"); assert.equal(doc.skipped,1); assert.deepEqual(doc.layers,["Devant"]);
  assert.deepEqual(dxfPieces(doc,"Devant","mm")[0].vertices,[[0,0],[10,0],[10,-20],[0,-20]]);
  assert.throws(()=>dxfPieces(doc,"Devant",""));
});
test("convertit les arcs bulge des POLYLINE en courbes éditables en inversant Y",()=>{
  const poly="0\nPOLYLINE\n8\nDos\n70\n1\n0\nVERTEX\n10\n0\n20\n0\n42\n1\n0\nVERTEX\n10\n10\n20\n0\n0\nVERTEX\n10\n5\n20\n5\n0\nSEQEND\n";
  const [piece]=dxfPieces(readDxf(header+poly+end),null,"cm");
  assert.equal(piece.vertices.length,6); assert.equal(Object.keys(piece.curves).length,4);
  assert.deepEqual(piece.vertices[2],[5,5]);
});
test("refuse un fichier vide, binaire ou un dessin sans contour compatible",()=>{
  for(const sample of ["", "AutoCAD Binary DXF",header+end]) assert.throws(()=>readDxf(sample));
});
