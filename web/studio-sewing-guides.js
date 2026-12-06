import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, LineBasicMaterial, LineSegments, Vector3 } from "three";

const colors = ["#537077","#b47245","#80669c","#477752"];

function stitchPoint(surfaces, ref, t) {
  const surface=surfaces.get(ref.pieceId);
  const edge=surface?.panel.edges?.[ref.edge];
  if (!edge || edge.length<2) return;
  const next=edge.findIndex((point,i)=>i>0 && point.t>=t);
  const a=edge[next-1], b=edge[next];
  if (!a || !b) return;
  return {surface, a:a.index, b:b.index, mix:(t-a.t)/(b.t-a.t || 1)};
}

export function sewingGuides(garment, surfaces) {
  const points=[], color=[];
  for (const [i,seam] of (garment.sewingGuides ?? []).entries()) {
    const tint=new Color(colors[i%colors.length]);
    for (const t of [.18,.5,.82]) {
      const a=stitchPoint(surfaces,seam.a,t), b=stitchPoint(surfaces,seam.b,seam.reverse ? 1-t : t);
      if (!a || !b) continue;
      points.push(a,b); color.push(tint.r,tint.g,tint.b,tint.r,tint.g,tint.b);
    }
  }
  const geometry=new BufferGeometry();
  const pos=new BufferAttribute(new Float32Array(points.length*3),3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",pos);
  geometry.setAttribute("color",new BufferAttribute(new Float32Array(color),3));
  const material=new LineBasicMaterial({vertexColors:true,transparent:true,opacity:.85,depthWrite:false});
  const lines=new LineSegments(geometry,material), p=new Vector3(), q=new Vector3();
  lines.frustumCulled=false;
  function update() {
    for (let i=0; i<points.length; i++) {
      const {surface,a,b,mix}=points[i], positions=surface.mesh.geometry.attributes.position;
      p.fromBufferAttribute(positions,a).lerp(q.fromBufferAttribute(positions,b),mix).add(surface.mesh.position);
      pos.setXYZ(i,p.x,p.y,p.z);
    }
    pos.needsUpdate=true;
  }
  update();
  return {lines,update,dispose(){geometry.dispose(); material.dispose();}};
}
