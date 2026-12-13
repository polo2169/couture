import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Matrix4, Vector3 } from "three";
import { sampleAttribute } from "./studio-paper-anchor.js";
import { stitchTrack } from "./studio-thread.js";

// Walk the attachment line, not a cylinder around the avatar. The same band
// can be attached to a short sleeve, a wrist or a pattern lying on the table.
export function sleeveCuff(surface,mark,bind,fabric,thread,collide,button) {
  const edge=mark.paths.find(path=>path.role==="mount")?.points;
  if(!edge || edge.length<2 || edge.length!==mark.inside?.length)return null;
  const rib=mark.style==="rib", height=mark.height, ratio=mark.ratio ?? 1;
  const distances=[0];
  for(let i=1;i<edge.length;i++)distances.push(distances[i-1]+Math.hypot(edge[i][0]-edge[i-1][0],edge[i][1]-edge[i-1][1]));
  const run=distances.at(-1);
  if(!run)return null;
  const count=rib ? Math.min(960,Math.max(8,Math.round(run*ratio/.32)*4)) : Math.min(512,Math.max(6,Math.ceil(run/.55)));
  const overlap=mark.overlap ?? 0;
  const tab=overlap ? 2*Math.ceil(overlap/.4) : 0;
  const columns=[];
  let end=1;
  for(let i=0;i<=count;i++){
    const distance=run*i/count;
    while(end<edge.length-1 && distances[end]<distance)end++;
    const t=(distance-distances[end-1])/(distances[end]-distances[end-1] || 1);
    const at=path=>bind(path[end-1].map((x,k)=>x+t*(path[end][k]-x)));
    columns.push({base:at(edge),guide:at(mark.inside),distance,point:new Vector3(),normal:new Vector3(),down:new Vector3()});
  }
  for(let i=1;i<=tab;i++){
    columns.push({distance:run+i*overlap/tab,point:new Vector3(),normal:new Vector3(),down:new Vector3()});
  }
  // Section in centimetres, from the attachment into the rounded free fold
  // and back up the inside. Both faces use the UVs of the unfolded strip.
  const radius=Math.min(height*.07,rib ? .135 : .085);
  const rows=[[0,0],[.05,.075],[.15,.095],[.38,.11],[.65,.105],[height*.9,.092],
    [height-radius,radius],[height-radius*.3,radius*.7],[height,0],
    [height-radius*.3,-radius*.7],[height-radius,-radius],[height*.5,-.085],[0,-.055]];
  const stride=rows.length, geometry=new BufferGeometry(), uv=[],uv1=[],indices=[];
  const pos=new BufferAttribute(new Float32Array(columns.length*stride*3),3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",pos);
  for(let i=0;i<columns.length;i++)for(let j=0;j<stride;j++){
    const x=columns[i].distance*ratio, y=j<=8 ? rows[j][0] : 2*height-rows[j][0];
    uv.push(x/12,-y/12);
    uv1.push(x,-y);
    if(!i || !j)continue;
    const k=i*stride+j;
    indices.push(k-stride-1,k-1,k,k-stride-1,k,k-stride);
  }
  geometry.setIndex(indices);
  geometry.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));
  geometry.setAttribute("uv1",new BufferAttribute(new Float32Array(uv1),2));
  const mesh=new Mesh(geometry,fabric);
  const basis=new Matrix4(),along=new Vector3(),across=new Vector3();
  if(button)mesh.add(button.b);
  mesh.name=button ? "Poignet boutonné" : rib ? "Poignet en bord-côte" : "Poignet rapporté";
  mesh.frustumCulled=false;
  mesh.userData.finishPart=true;
  const point=new Vector3(),center=new Vector3(),down=new Vector3(),out=new Vector3(),temp=new Vector3();
  const plane=new Vector3(),xAxis=new Vector3(),zAxis=new Vector3(),radial=new Vector3(),outer=new Vector3();
  const lines=(mark.cuffStitches ? [] : mark.stitchOffsets ?? []).map(offset=>{
    let j=1;
    while(j<8 && rows[j][0]<offset)j++;
    const mix=(offset-rows[j-1][0])/(rows[j][0]-rows[j-1][0]);
    function at(i,result) {
      const k=i*stride+j;
      return result.fromBufferAttribute(pos,k-1).lerp(temp.fromBufferAttribute(pos,k),mix);
    }
    return stitchTrack(columns.map(s=>s.distance*ratio),mark.stitchLength ?? .3,thread,(a,b,t,p,n)=>{
      at(a,p).lerp(at(b,point),t);
      n.lerpVectors(columns[a].normal,columns[b].normal,t).normalize();
    });
  });
  for(const line of lines)mesh.add(line.mesh);
  function update(){
    const {position,normal}=surface.attributes;
    center.set(0,0,0);
    down.set(0,0,0);
    for(let i=0;i<=count;i++){
      const s=columns[i];
      sampleAttribute(position,s.base,s.point);
      sampleAttribute(normal,s.base,s.normal).normalize();
      sampleAttribute(position,s.guide,temp);
      s.down.subVectors(s.point,temp).projectOnPlane(s.normal).normalize();
      center.add(s.point);
      down.add(s.down);
    }
    down.normalize();
    const closed=columns[0].point.distanceTo(columns[count].point)<Math.min(1,run*.06);
    if(closed){
      center.sub(columns[count].point).divideScalar(count);
      plane.set(0,0,0);
      for(let i=0;i<count;i++){
        point.subVectors(columns[i].point,center);
        out.subVectors(columns[i+1].point,center);
        plane.add(temp.crossVectors(point,out));
      }
      plane.normalize();
      xAxis.subVectors(columns[0].point,center).projectOnPlane(plane).normalize();
      zAxis.crossVectors(plane,xAxis);
      if(plane.dot(down)<0)plane.negate();
      down.lerp(plane,.26).normalize();
    }
    for(let i=0;i<columns.length;i++){
      const s=columns[i];
      if(i>count){
        // Unsewn, the tab continues along the grain. When the underarm
        // closes, wrap it over the other end of the cuff.
        if(closed){
          const x=(s.distance-run)/run*count, k=Math.floor(x), t=x-k;
          s.point.lerpVectors(columns[k].point,columns[k+1].point,t);
          s.normal.lerpVectors(columns[k].normal,columns[k+1].normal,t).normalize();
        }else{
          s.normal.copy(columns[count].normal);
          temp.subVectors(columns[count].point,columns[count-1].point).normalize();
          s.point.copy(columns[count].point).addScaledVector(temp,s.distance-run);
        }
        s.down.copy(columns[count].down);
      }
      // The interfaced band shares a direction across the underarm seam.
      out.copy(s.down).lerp(down,closed ? .95 : .55).normalize();
      if(closed && (i===0 || i===count)){
        out.copy(down);
        s.normal.lerpVectors(columns[1].normal,columns[count-1].normal,.5).normalize();
      }
      const ridge=rib ? .042*Math.cos(i*Math.PI/2) : 0;
      if(closed){
        const angle=2*Math.PI*s.distance/run;
        radial.copy(xAxis).multiplyScalar(Math.cos(angle)).addScaledVector(zAxis,Math.sin(angle));
        out.copy(down);
      }
      for(let j=0;j<stride;j++){
        const [travel,lift]=rows[j];
        point.copy(s.point);
        // A doubled band holds a smoother cross-section towards its free
        // edge. Keep the original seam, then ease into the cut circumference.
        const mix=closed ? Math.min(1,travel/height*1.25) : 0;
        if(closed)point.lerp(temp.copy(center).addScaledVector(radial,run*ratio/(2*Math.PI)),mix);
        point.addScaledVector(out,travel);
        if(j && collide)collide(point);
        outer.copy(s.normal).lerp(radial,mix).normalize();
        const layer=closed && tab ? .23*Math.min(1,Math.max(0,(s.distance-run+.45)/.6)) : 0;
        point.addScaledVector(outer,lift+layer+(j>0 && j<=7 ? ridge : 0));
        pos.setXYZ(i*stride+j,point.x,point.y,point.z);
      }
    }
    if(button){
      const column=closed ? count+tab/2 : Math.max(1,Math.round(count*overlap/(2*run)));
      const j=rows.findIndex(([travel])=>travel>=height/2), k=column*stride+j;
      const t=(height/2-rows[j-1][0])/(rows[j][0]-rows[j-1][0]);
      const at=(offset,v)=>v.fromBufferAttribute(pos,k+offset-1).lerp(temp.fromBufferAttribute(pos,k+offset),t);
      const normal=outer.copy(columns[column].normal);
      if(closed){
        const angle=2*Math.PI*columns[column].distance/run;
        radial.copy(xAxis).multiplyScalar(Math.cos(angle)).addScaledVector(zAxis,Math.sin(angle));
        normal.lerp(radial,.65).normalize();
      }
      at(0,button.b.position).addScaledVector(normal,button.height);
      at(stride,along).sub(at(-stride,across)).projectOnPlane(normal).normalize();
      across.crossVectors(along,normal).normalize();
      button.b.quaternion.setFromRotationMatrix(basis.makeBasis(along,normal,across));
    }
    pos.needsUpdate=true;
    geometry.computeVertexNormals();
    for(const line of lines)line.update();
  }
  return {mesh,update,dispose(){
    geometry.dispose();
    for(const line of lines)line.dispose();
  }};
}
