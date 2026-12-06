import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Line, Mesh, Vector3 } from "three";
import { sampleAttribute } from "./studio-paper-anchor.js";

const lerp = (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];

// Each column follows one station along the sewn edge. The hem is turned to
// the wrong side of the panel. The collar extends from the neckline and rolls
// around the internal line of its own paper pattern.
export function foldedEdge(surface, mark, bind, fabric, edge, thread, standFabric) {
  const hem = mark.type === "hem";
  const seam = mark.paths.find(p=>p.role===(hem ? "fold" : "neckline"))?.points;
  const priorFold = mark.paths.find(p=>p.role==="fold")?.points;
  // Previously drafted collars describe the fold on the outside of the neckline.
  const guide = hem ? mark.returnEdge : mark.inside ?? (priorFold?.length===seam?.length
    ? priorFold?.map((outer,i)=>lerp(seam[i],outer,-1)) : null);
  if (!seam || !guide || seam.length!==guide.length || seam.length<2) return null;
  const width = hem ? mark.depth : mark.height ?? Math.hypot(seam[0][0]-guide[0][0],seam[0][1]-guide[0][1]);
  const rows = hem ? [0,.08,.42,.85,1] : [0,.48,1,1.08,1.5,2];
  const profile = mark.collarProfile;
  const stations = [];
  const runs=seam.slice(1).map((b,i)=>Math.hypot(b[0]-seam[i][0],b[1]-seam[i][1]));
  const total=runs.reduce((a,b)=>a+b,0);
  let length = 0;
  let section = 0;
  for (let i=1;i<seam.length;i++) {
    const a=seam[i-1], b=seam[i], run=runs[i-1];
    if(!run)continue;
    const count=Math.max(1,Math.ceil(run/1.4));
    const fractions=Array.from({length:count},(_,j)=>(j+1)/count);
    if(!stations.length)fractions.unshift(0);
    if(profile) {
      for(const [t] of profile) {
        const ratio=(t*total-length)/run;
        if(ratio>1e-6 && ratio<1-1e-6)fractions.push(ratio);
      }
      fractions.sort((a,b)=>a-b);
    }
    for (const t of fractions) {
      const distance=length+t*run;
      if(stations.length && distance-stations.at(-1).distance<1e-6)continue;
      const origin=lerp(a,b,t), inside=lerp(guide[i-1],guide[i],t);
      const anchors=hem ? rows.map(s=>bind(lerp(origin,inside,s))) : [bind(origin),bind(inside)];
      let drop=width, advance=0;
      if(profile) {
        const at=distance/total;
        while(section<profile.length-2 && profile[section+1][0]<at)section++;
        const [start,d0,a0]=profile[section], [end,d1,a1]=profile[section+1];
        const mix=(at-start)/(end-start);
        drop=d0+(d1-d0)*mix; advance=a0+(a1-a0)*mix;
      }
      stations.push({origin,inside,anchors,distance,drop,advance});
    }
    length+=run;
  }
  const geo=new BufferGeometry(), indices=[], standIndices=[], uv=[], uv1=[];
  const stride=rows.length;
  const pos=new BufferAttribute(new Float32Array(stations.length*stride*3),3).setUsage(DynamicDrawUsage);
  geo.setAttribute("position",pos);
  for (let i=0;i<stations.length;i++) {
    const {origin,inside,distance,drop,advance}=stations[i];
    for (let j=0;j<stride;j++) {
      const s=rows[j], leaf=Math.max(0,s-1);
      const [x,y]=hem ? lerp(origin,inside,s) : [(mark.collarStart ?? 0)+distance+leaf*advance,width*Math.min(s,1)+leaf*drop];
      uv.push(x/12,-y/12); uv1.push(x,-y);
      if (i && j) {
        const c=i*stride+j;
        const faces=mark.standCutId && s<=1 ? standIndices : indices;
        faces.push(c-stride-1,c-1,c,c-stride-1,c,c-stride);
      }
    }
  }
  const standMaterial=mark.standCutId ? standFabric ?? fabric.clone() : null;
  geo.setIndex(standMaterial ? [...standIndices,...indices] : indices);
  if(standMaterial) {
    geo.addGroup(0,standIndices.length,0);
    geo.addGroup(standIndices.length,indices.length,1);
  }
  geo.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));
  geo.setAttribute("uv1",new BufferAttribute(new Float32Array(uv1),2));
  const mesh=new Mesh(geo,standMaterial ? [standMaterial,fabric] : fabric);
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
  if (standMaterial) rail(rows.indexOf(1),thread,"Assemblage pied et tombant");
  rail(rows.length-1,edge,hem ? "Bord rentré" : "Bord du tombant");
  const point=new Vector3(), base=new Vector3(), normal=new Vector3(), outward=new Vector3(), tangent=new Vector3();
  const shoulders=mark.shoulders?.map(p=>bind(p));
  const center=new Vector3(), radial=new Vector3(), upright=new Vector3(0,1,0), clothNormal=new Vector3();
  const angle=(mark.foldAngle ?? 155)*Math.PI/180;
  function update() {
    const {position,normal:normals}=surface.attributes;
    if(shoulders) {
      sampleAttribute(position,shoulders[0],center);
      sampleAttribute(position,shoulders[1],point);
      center.lerp(point,.5);
    }
    for (let i=0;i<stations.length;i++) {
      const {anchors,drop,advance}=stations[i];
      if (!hem) {
        sampleAttribute(position,anchors[0],base);
        sampleAttribute(normals,anchors[0],normal).normalize();
        sampleAttribute(position,anchors[1],outward);
        outward.subVectors(base,outward).projectOnPlane(normal).normalize();
        clothNormal.copy(normal);
        if(shoulders) {
          // A stand encircling the neck rises above the shoulders. The leaf
          // opens away from the neck axis onto the supporting fabric.
          outward.lerp(upright,.9).normalize();
          radial.subVectors(base,center);
          radial.y=0;
          if(radial.lengthSq()>.02)radial.normalize();
          radial.addScaledVector(normal,.25);
          radial.projectOnPlane(outward).normalize();
          if(radial.lengthSq()>.5)normal.copy(radial);
        }
        if(advance) {
          sampleAttribute(position,stations[Math.min(i+1,stations.length-1)].anchors[0],tangent);
          sampleAttribute(position,stations[Math.max(i-1,0)].anchors[0],point);
          tangent.sub(point).projectOnPlane(clothNormal).normalize();
        }
      }
      for (let j=0;j<stride;j++) {
        const s=rows[j];
        if (hem) {
          sampleAttribute(position,anchors[j],point);
          sampleAttribute(normals,anchors[j],normal).normalize();
          point.addScaledVector(normal,-Math.min(.13,s*width*.7));
        } else {
          const leaf=Math.max(0,s-1), offset=leaf*drop;
          const thickness=.08*Math.min(1,offset*2)*(1-Math.cos(angle));
          point.copy(base).addScaledVector(outward,width*Math.min(1,s)+Math.cos(angle)*offset)
            .addScaledVector(normal,Math.sin(angle)*offset+thickness)
            .addScaledVector(tangent,leaf*advance);
          if(shoulders && leaf) {
            const clearance=(point.x-base.x)*clothNormal.x+(point.y-base.y)*clothNormal.y+(point.z-base.z)*clothNormal.z;
            if(clearance<.10*leaf)point.addScaledVector(clothNormal,.10*leaf-clearance);
          }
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
  const joins=[];
  if(shoulders) {
    // Both sides of a sewn shoulder meet at one material station. Share the
    // displayed row when the simulation has brought the attachment points
    // together, easing the correction into the adjacent few centimetres.
    function shoulder(key,station) {
      const neighbours=stations.flatMap((s,i)=>{
        const weight=1-Math.abs(s.distance-stations[station].distance)/2.5;
        return weight>0 ? [[i,weight]] : [];
      });
      const delta=new Vector3(), original=new Vector3();
      joins.push({key:mark.cutId+"/"+key,stride,
        read(row,out){return mesh.localToWorld(out.fromBufferAttribute(pos,station*stride+row));},
        move(row,world,strength){
          original.fromBufferAttribute(pos,station*stride+row);
          mesh.worldToLocal(delta.copy(world)).sub(original).multiplyScalar(strength);
          for(const [i,weight] of neighbours){
            const j=i*stride+row;
            original.fromBufferAttribute(pos,j).addScaledVector(delta,weight);
            pos.setXYZ(j,original.x,original.y,original.z);
            for(const line of lines)if(line.row===row){
              line.pos.setXYZ(i,original.x,original.y,original.z);line.pos.needsUpdate=true;
            }
          }
        },
        refresh(){pos.needsUpdate=true;geo.computeVertexNormals();}
      });
    }
    if(mark.collarSection>0)shoulder(mark.collarSection,0);
    if(mark.collarSection<2)shoulder(mark.collarSection+1,stations.length-1);
  }
  return {mesh,update,standMaterial,collarJoins:joins,dispose(){geo.dispose();for(const line of lines)line.g.dispose();}};
}

export function bindCollarShoulders(surfaces) {
  const ends=new Map(), pairs=[], a=new Vector3(), b=new Vector3();
  for(const {details} of surfaces.values())for(const join of details?.collarJoins ?? []){
    if(ends.has(join.key))pairs.push([ends.get(join.key),join]);
    else ends.set(join.key,join);
  }
  return ()=>{
    for(const [left,right] of pairs){
      const gap=left.read(0,a).distanceTo(right.read(0,b));
      const strength=Math.min(1,(3-gap)/1.5);
      if(strength<=0)continue;
      for(let j=0;j<left.stride;j++){
        left.read(j,a).lerp(right.read(j,b),.5);
        left.move(j,a,strength);right.move(j,a,strength);
      }
      left.refresh();right.refresh();
    }
  };
}
