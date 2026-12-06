import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Line, Mesh, Vector3 } from "three";
import { sampleAttribute } from "./studio-paper-anchor.js";

const lerp = (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];

// Each column follows one station along the sewn edge. The hem is turned to
// the wrong side of the panel. The collar extends from the neckline and rolls
// around the internal line of its own paper pattern.
export function foldedEdge(surface, mark, bind, fabric, edge, thread) {
  const hem = mark.type === "hem";
  const seam = mark.paths.find(p=>p.role===(hem ? "fold" : "neckline"))?.points;
  const priorFold = mark.paths.find(p=>p.role==="fold")?.points;
  // Previously drafted collars describe the fold on the outside of the neckline.
  const guide = hem ? mark.returnEdge : mark.inside ?? (priorFold?.length===seam?.length
    ? priorFold?.map((outer,i)=>lerp(seam[i],outer,-1)) : null);
  if (!seam || !guide || seam.length!==guide.length || seam.length<2) return null;
  const width = hem ? mark.depth : mark.height ?? Math.hypot(seam[0][0]-guide[0][0],seam[0][1]-guide[0][1]);
  const rows = hem ? [0,.08,.42,.85,1] : [0,.48,1,1.08,1.5,2];
  const stations = [];
  let length = 0;
  for (let i=1;i<seam.length;i++) {
    const a=seam[i-1], b=seam[i], run=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const count=Math.max(1,Math.ceil(run/1.4));
    for (let j=i===1 ? 0 : 1;j<=count;j++) {
      const t=j/count, origin=lerp(a,b,t), inside=lerp(guide[i-1],guide[i],t);
      const anchors=hem ? rows.map(s=>bind(lerp(origin,inside,s))) : [bind(origin),bind(inside)];
      stations.push({origin,inside,anchors,distance:length+t*run});
    }
    length+=run;
  }
  const geo=new BufferGeometry(), indices=[], uv=[], uv1=[];
  const stride=rows.length;
  const pos=new BufferAttribute(new Float32Array(stations.length*stride*3),3).setUsage(DynamicDrawUsage);
  geo.setAttribute("position",pos);
  for (let i=0;i<stations.length;i++) {
    const {origin,inside,distance}=stations[i];
    for (let j=0;j<stride;j++) {
      const [x,y]=hem ? lerp(origin,inside,rows[j]) : [distance,rows[j]*width];
      uv.push(x/12,-y/12); uv1.push(x,-y);
      if (i && j) {
        const c=i*stride+j;
        indices.push(c-stride-1,c-1,c,c-stride-1,c,c-stride);
      }
    }
  }
  geo.setIndex(indices);
  geo.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));
  geo.setAttribute("uv1",new BufferAttribute(new Float32Array(uv1),2));
  const mesh=new Mesh(geo,fabric);
  mesh.name=hem ? "Rentré d’ourlet" : "Col et tombant";
  mesh.frustumCulled=false; mesh.userData.finishPart=true;
  const lines=[];
  function rail(row,material,label) {
    const g=new BufferGeometry(), linePos=new BufferAttribute(new Float32Array(stations.length*3),3).setUsage(DynamicDrawUsage);
    g.setAttribute("position",linePos);
    g.setAttribute("lineDistance",new BufferAttribute(Float32Array.from(stations,s=>s.distance),1));
    const line=new Line(g,material); line.name=label; line.frustumCulled=false;
    mesh.add(line); lines.push({row,pos:linePos,g});
  }
  if (hem) rail(rows.indexOf(.85),thread,"Piqûre sur l’envers");
  rail(rows.length-1,edge,hem ? "Bord rentré" : "Bord du tombant");
  const point=new Vector3(), base=new Vector3(), normal=new Vector3(), outward=new Vector3();
  const angle=(mark.foldAngle ?? 155)*Math.PI/180;
  function update() {
    const {position,normal:normals}=surface.attributes;
    for (let i=0;i<stations.length;i++) {
      const {anchors}=stations[i];
      if (!hem) {
        sampleAttribute(position,anchors[0],base);
        sampleAttribute(normals,anchors[0],normal).normalize();
        sampleAttribute(position,anchors[1],outward);
        outward.subVectors(base,outward).projectOnPlane(normal).normalize();
      }
      for (let j=0;j<stride;j++) {
        const s=rows[j];
        if (hem) {
          sampleAttribute(position,anchors[j],point);
          sampleAttribute(normals,anchors[j],normal).normalize();
          point.addScaledVector(normal,-Math.min(.13,s*width*.7));
        } else {
          const drop=Math.max(0,s-1)*width;
          const thickness=.08*Math.min(1,drop*2)*(1-Math.cos(angle));
          point.copy(base).addScaledVector(outward,width*Math.min(1,s)+Math.cos(angle)*drop)
            .addScaledVector(normal,Math.sin(angle)*drop+thickness);
        }
        pos.setXYZ(i*stride+j,point.x,point.y,point.z);
      }
      for (const line of lines) {
        point.fromBufferAttribute(pos,i*stride+line.row);
        if(hem)point.addScaledVector(normal,-.025);
        line.pos.setXYZ(i,point.x,point.y,point.z);
      }
    }
    for (const line of lines) line.pos.needsUpdate=true;
    pos.needsUpdate=true; geo.computeVertexNormals();
  }
  return {mesh,update,dispose(){geo.dispose();for(const line of lines)line.g.dispose();}};
}
