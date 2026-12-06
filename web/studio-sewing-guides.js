import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, LineBasicMaterial, LineSegments, Vector3 } from "three";
import { paperSampler, sampleAttribute } from "./studio-paper-anchor.js";

const colors = ["#537077","#b47245","#80669c","#477752"];

function stitchPoint(surfaces, ref, t) {
  const surface=surfaces.get(ref.pieceId);
  const edge=surface?.panel.edges?.[ref.edge];
  if (!edge || edge.length<2) return;
  const next=edge.findIndex((point,i)=>i>0 && point.t>=t);
  const a=edge[next-1], b=edge[next];
  if (!a || !b) return;
  const mix=(t-a.t)/(b.t-a.t || 1);
  return {surface, anchor:{ids:[a.index,b.index,a.index],weights:[1-mix,mix,0]}};
}

export function sewingGuides(garment, surfaces, links=[]) {
  const points=[], color=[], binders=new Map();
  function add(a,b,tint){
    if(!a || !b)return;
    points.push(a,b); color.push(tint.r,tint.g,tint.b,tint.r,tint.g,tint.b);
  }
  for (const [i,seam] of (garment.sewingGuides ?? []).entries()) {
    const tint=new Color(colors[i%colors.length]);
    for (const t of [.18,.5,.82]) {
      const a=stitchPoint(surfaces,seam.a,t), b=stitchPoint(surfaces,seam.b,seam.reverse ? 1-t : t);
      add(a,b,tint);
    }
  }
  function markPoint(id,xy){
    const surface=surfaces.get(id);
    if(!surface)return;
    if(!binders.has(id))binders.set(id,paperSampler(surface.panel.geometry));
    const anchor=binders.get(id)(xy);
    return anchor && {surface,anchor};
  }
  for(const link of links){
    const count=Math.min(link.points.length,link.type==="button" ? 16 : 9);
    const tint=new Color(link.type==="button" ? "#a57437" : "#388698");
    for(let i=0;i<count;i++){
      const k=Math.round(i*(link.points.length-1)/Math.max(1,count-1));
      add(markPoint(link.pieceId,link.points[k]),markPoint(link.targetId,link.targetPoints[k]),tint);
    }
  }
  const geometry=new BufferGeometry();
  const pos=new BufferAttribute(new Float32Array(points.length*3),3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",pos);
  geometry.setAttribute("color",new BufferAttribute(new Float32Array(color),3));
  const material=new LineBasicMaterial({vertexColors:true,transparent:true,opacity:.85,depthWrite:false});
  const lines=new LineSegments(geometry,material), p=new Vector3();
  lines.frustumCulled=false;
  function update() {
    for (let i=0; i<points.length; i++) {
      const {surface,anchor}=points[i], positions=surface.mesh.geometry.attributes.position;
      sampleAttribute(positions,anchor,p).add(surface.mesh.position);
      pos.setXYZ(i,p.x,p.y,p.z);
    }
    pos.needsUpdate=true;
  }
  update();
  return {lines,update,dispose(){geometry.dispose(); material.dispose();}};
}
