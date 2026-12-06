import { MathUtils, Mesh, Vector3 } from "three";
import { skinSections } from "./mannequin-contact.js";
import { flatSpan } from "./garment-scene-trouser-panel.js";
import { mannequinLegLevels } from "./mannequin-measurements.js";
import { createMannequinBase } from "./mannequin-anatomical.js";
import { fitAnatomicalGeometry } from "./mannequin-fit.js";

const sectors=64, tau=Math.PI*2;
const {clamp,lerp,euclideanModulo,smoothstep}=MathUtils;
const guidesByBody=new WeakMap();

function closestSection(chart,y) {
  const exact=chart.get(y);
  if(exact) return exact;
  let distance=Infinity, nearest;
  for(const [height,row] of chart) {
    const gap=Math.abs(y-height);
    if(gap<distance) {distance=gap; nearest=row;}
  }
  return nearest;
}

function skinAt(section,angle,y,clearance) {
  const radii=section.skin, index=euclideanModulo(angle/tau,1)*radii.length;
  const i=Math.floor(index);
  const r=lerp(radii[i],radii[(i+1)%radii.length],index-i)+clearance;
  return new Vector3(section.x+r*Math.sin(angle),y,section.z+r*Math.cos(angle));
}

// The upper ring follows the actual waist and seat around both sides of the
// pelvis. Each thigh has its own lower ring. Across the fork the two charts
// interpolate over the upper thigh to turn the centre edges into inseams.
export function measuredLegGuides(skin,d,charts) {
  const levels=mannequinLegLevels(d);
  charts ??= skinSections(skin,levels.crotch);
  const trunk=charts.get("trunk");
  const rings=new Map();
  function ring(side,y) {
    const key=side+"/"+y;
    if(rings.has(key)) return rings.get(key);
    // The skin-section keys denote the X half-space. Anatomical left is +X.
    const leg=charts.get(side>0 ? "rightLeg" : "leftLeg");
    const row=closestSection(leg,clamp(y,Math.ceil(levels.ankle),Math.floor(levels.crotch-d.height*.016)));
    const hipY=clamp(y,Math.ceil(levels.crotch+d.height*.018),Math.floor(d.waistToArmpit));
    const hip=closestSection(trunk,hipY);
    const blend=smoothstep(levels.crotch-y,-d.height*.038,d.height*.045);
    const points=[];
    for(let i=0;i<=sectors;i++) {
      const u=i/sectors;
      const saddle=skinAt(hip,side*u*Math.PI,y,.55);
      if(blend>0 && row) saddle.lerp(skinAt(row,side*(u*tau-Math.PI/2),y,.55),blend);
      points.push(saddle);
    }
    if(blend<1) {
      for(let i=sectors;i>=0;i--) {
        const p=points[i]; points.push(new Vector3(-p.x,p.y,p.z));
      }
      points.push(points[0]);
    }
    const arc=[0];
    for (let i=1;i<points.length;i++) arc.push(arc[i-1]+points[i].distanceTo(points[i-1]));
    const last=points.length-1, normals=[];
    for(let i=0;i<last;i++) {
      const before=points[(i+last-1)%last], after=points[(i+1)%last];
      const dx=after.x-before.x, dz=after.z-before.z, length=Math.hypot(dx,dz) || 1;
      normals.push([-side*dz/length,side*dx/length]);
    }
    normals.push(normals[0]);
    const value={points,arc,normals,axisX:row.x,axisZ:row.z};
    rings.set(key,value);return value;
  }
  // Sample the material by walking its centimetres of width on each ring.
  function point(side,face,y,offset,ease,paperWidth) {
    const innerFace=(face==="left")!==(side>0);
    const anchor=face==="front" ? sectors/4 : face==="back" ? 3*sectors/4 : innerFace ? 0 : sectors/2;
    // Both paper faces retain their own rightward material X, including a
    // physically mirrored pattern. The second leg chart runs in reverse
    // around its centre because its sampled skin is on the other side.
    const orientation=side;
    function atRow(rowY) {
      const {arc,points,normals,axisX,axisZ}=ring(side,rowY);
      // Wide and straight legs hang around the calf and ankle with ease.
      // Preserve the centimetres of the paper by enlarging the guide before
      // walking its arc, so an open hem cannot wind its way around the ankle.
      const room=smoothstep(levels.crotch-rowY,0,d.height*.07);
      const radiusScale=1+room*Math.max(0,2*paperWidth/arc[sectors]-1);
      const cm=euclideanModulo(arc[anchor]+orientation*offset/radiusScale,arc.at(-1));
      let a=0,b=arc.length-1;
      while(b-a>1) {const mid=(a+b)>>1;if(arc[mid]>cm)b=mid;else a=mid;}
      const t=(cm-arc[a])/(arc[b]-arc[a] || 1);
      const p=points[a].clone().lerp(points[b],t);
      p.x=axisX+(p.x-axisX)*radiusScale; p.z=axisZ+(p.z-axisZ)*radiusScale;
      // Outward direction on a horizontal contour. Ease is a distance from
      // the form, including on the rear seat and between the two thighs.
      const nx=lerp(normals[a][0],normals[b][0],t), nz=lerp(normals[a][1],normals[b][1],t);
      const norm=Math.hypot(nx,nz) || 1;
      p.x+=ease*nx/norm; p.z+=ease*nz/norm;
      return p;
    }
    const floor=Math.floor(y), a=atRow(floor);
    if(y===floor) return a;
    return a.lerp(atRow(floor+1),y-floor);
  }
  return {levels,point};
}

// Headless previews and numerical tests may have the measurements without a
// viewport. Build the same fitted skin once for that body.
function fitGuides(d,body) {
  if (!guidesByBody.has(body)) {
    const {source,geometry}=createMannequinBase(d.profile);
    fitAnatomicalGeometry(geometry,source,d,body);
    const mesh=new Mesh(geometry);
    try {guidesByBody.set(body,measuredLegGuides(mesh,d));}
    finally {geometry.dispose();mesh.material.dispose();}
  }
  return guidesByBody.get(body);
}

export function legArrangement(piece,mount,d,body,getGuides) {
  const {levels,point}=getGuides?.() ?? fitGuides(d,body);
  const side=mount.zone==="leftLeg" ? 1 : -1;
  const heights={waist:0,hip:-d.hipDepth,crotch:levels.crotch,knee:levels.knee,ankle:levels.ankle};
  const ys=piece.seam.map(p=>p[1]), top=Math.min(...ys), bottom=Math.max(...ys);
  const xs=piece.seam.map(p=>p[0]), widths=new Map();
  // A trouser grain line registers the front crease with the knee.
  const grain=piece.grain;
  const vertical=grain?.length===2 && Math.abs(grain[1][0]-grain[0][0])<.1;
  const centre=vertical ? grain[0][0] : .5*(Math.min(...xs)+Math.max(...xs));
  const height=(heights[mount.level] ?? heights.waist)-mount.y;
  function width(y) {
    if(!widths.has(y)) {
      const [inner,outer]=flatSpan(piece.seam,clamp(y,top+.00001,bottom-.00001));
      widths.set(y,outer-inner);
    }
    return widths.get(y);
  }
  const at=p=>point(side,mount.face,height-(p.y-top),p.x-centre+mount.x,mount.ease,width(p.y));
  const ref={x:centre,y:top}, start=at(ref);
  const across=at({x:centre+.1,y:top}).sub(start).normalize();
  const down=at({x:centre,y:top+.1}).sub(start).normalize();
  const radial=point(side,mount.face,height,mount.x,mount.ease+1,width(top)).sub(start).normalize();
  return {at,limb:true,radial,across,down};
}
