// Planar, closed sewing outlines in the ENTITIES section of an ASCII DXF.
// Paper y grows downward, DXF y grows upward. Convert only on import.
const factors = {mm:.1, cm:1, m:100, in:2.54, ft:30.48};
const insUnits = {1:"in",2:"ft",4:"mm",5:"cm",6:"m"};
export const dxfUnits = {mm:"Millimètres",cm:"Centimètres",m:"Mètres",in:"Pouces",ft:"Pieds"};
const first = (groups,key) => groups.find(pair=>pair[0]===key)?.[1];
function num(groups,key,fallback) {
  const raw=first(groups,key);
  const value=raw==null ? fallback : raw==="" ? NaN : Number(raw);
  if (!Number.isFinite(value)) throw new Error("Une coordonnée du DXF est absente ou illisible.");
  return value;
}

export function readDxf(text) {
  const lines=text.replace(/^\uFEFF/,"").trimEnd().split(/\r?\n/);
  if (lines.length%2 || lines.length<6) throw new Error("Choisis un DXF texte (ASCII).");
  const groups=[];
  for(let i=0;i<lines.length;i+=2) {
    const code=lines[i].trim();
    if (!/^\d+$/.test(code)) throw new Error("Les groupes de ce DXF texte sont invalides.");
    groups.push([Number(code),lines[i+1].trim()]);
  }
  let section="", units=null, skipped=0, poly=null;
  const shapes=[];
  function finish(type,g) {
    const layer=first(g,8) ?? "0";
    if (type==="SECTION") {section=first(g,2); return;}
    if (type==="ENDSEC") {section=""; return;}
    if (section!=="ENTITIES") return;
    if (type==="SEQEND") {if (poly) shapes.push(poly); poly=null; return;}
    if (type==="VERTEX") {
      if(poly) poly.points.push([num(g,10),num(g,20),num(g,42,0)]);
      return;
    }
    if (type!=="POLYLINE" && type!=="LWPOLYLINE") {skipped++;return;}
    const flags=num(g,70,0);
    if (!(flags&1) || (flags&~129) || num(g,210,0)!==0 || num(g,220,0)!==0 || num(g,230,1)!==1) {
      skipped++;poly=null;return;
    }
    const shape={layer,points:[]};
    if (type==="POLYLINE") {poly=shape;return;}
    for(let i=0;i<g.length;i++) if(g[i][0]===10) {
      let j=i+1;
      while(j<g.length && g[j][0]!==10) j++;
      const vertex=g.slice(i,j);
      shape.points.push([num(vertex,10),num(vertex,20),num(vertex,42,0)]);i=j-1;
    }
    shapes.push(shape);
  }
  for(let i=0;i<groups.length;) {
    if (groups[i][0]!==0) {i++; continue;}
    let j=i+1;
    while(j<groups.length && groups[j][0]!==0) j++;
    const data=groups.slice(i+1,j);
    finish(groups[i][1],data);
    if(section==="HEADER") {
      const field=data.findIndex(([code,value])=>code===9 && value==="$INSUNITS");
      if(field>=0 && data[field+1]?.[0]===70) units=insUnits[Number(data[field+1][1])] ?? null;
    }
    i=j;
  }
  if(!shapes.length) throw new Error("Aucun contour de couture fermé. Exporte les pièces en polylignes 2D dans l’espace objet, en décomposant les blocs.");
  return {shapes,units,skipped,layers:[...new Set(shapes.map(s=>s.layer))]};
}

// DXF bulge = tan(sweep/4). Use quadratic segments spanning at most 45°,
// with each segment constrained to pass through the arc midpoint.
function arc(a,b,append) {
  const bulge=a[2];
  if (!bulge) {append(a,null);return;}
  const dx=b[0]-a[0], dy=b[1]-a[1], offset=(1-bulge*bulge)/(4*bulge);
  const cx=(a[0]+b[0])/2-dy*offset, cy=(a[1]+b[1])/2+dx*offset;
  const r=Math.hypot(a[0]-cx,a[1]-cy), start=Math.atan2(a[1]-cy,a[0]-cx), sweep=4*Math.atan(bulge);
  const steps=Math.ceil(Math.abs(sweep)/(Math.PI/4)), at=t=>[cx+r*Math.cos(start+sweep*t),cy+r*Math.sin(start+sweep*t)];
  for(let i=0;i<steps;i++) {
    const p=i===0 ? a : at(i/steps), q=i===steps-1 ? b : at((i+1)/steps), m=at((i+.5)/steps);
    append(p,[2*m[0]-(p[0]+q[0])/2,2*m[1]-(p[1]+q[1])/2]);
  }
}

export function dxfPieces(drawing,layer,unit) {
  const scale=factors[unit], shapes=drawing.shapes.filter(shape=>layer===null || shape.layer===layer);
  if(!scale) throw new Error("Indique l’unité des coordonnées DXF.");
  if(!shapes.length || shapes.length>24) throw new Error("Sélectionne un calque contenant de 1 à 24 contours de couture.");
  return shapes.map(({layer,points},i)=>{
    const nodes=points.slice();
    if(nodes.length>1 && nodes[0][0]===nodes.at(-1)[0] && nodes[0][1]===nodes.at(-1)[1]) nodes.pop();
    if(nodes.length<3 || nodes.length>128) throw new Error("Chaque contour doit compter de 3 à 128 sommets.");
    const vertices=[],curves={};
    const origin=nodes[0];
    const cm=p=>[(p[0]-origin[0])*scale,(origin[1]-p[1])*scale].map(v=>Math.round(v*1e5)/1e5);
    function append(p,c) {
      if(c) curves[vertices.length]=cm(c);
      vertices.push(cm(p));
    }
    for(let j=0;j<nodes.length;j++) arc(nodes[j],nodes[(j+1)%nodes.length],append);
    if(vertices.length>128) throw new Error("Simplifie les arcs du contour pour rester sous 128 sommets.");
    const name=layer==="0" ? "Pièce" : layer.replace(/[\x00-\x1f]/g," ").slice(0,55);
    return {id:"dxf-"+(i+1),name:name+" "+(i+1),closed:true,quantity:1,vertices,curves};
  });
}
