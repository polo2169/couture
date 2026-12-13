import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from "three";

// A row is one deformable mesh. Keep the stitch count in paper centimetres
// so that the thread stretches with the fabric rather than the camera.
export function stitchTrack(distances, pitch, material, sample) {
  const length=distances.at(-1);
  if (!length || distances.length<2) return null;
  const count=Math.min(1500,Math.max(1,Math.round(length/pitch)));
  const geometry=new BufferGeometry(), indices=[], stations=[];
  const sides=5, stride=sides*3;
  const positions=new BufferAttribute(new Float32Array(count*stride*3),3).setUsage(DynamicDrawUsage);
  const normals=new BufferAttribute(new Float32Array(positions.array.length),3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",positions);
  geometry.setAttribute("normal",normals);
  const ring=Array.from({length:sides},(_,j)=>[Math.cos(j*2*Math.PI/sides),Math.sin(j*2*Math.PI/sides)]);
  let end=1;
  for(let i=0;i<count;i++){
    for(const fraction of [.07,.93]){
      const d=(i+fraction)*length/count;
      while(end<distances.length-1 && distances[end]<d)end++;
      stations.push([end-1,end,(d-distances[end-1])/(distances[end]-distances[end-1] || 1)]);
    }
    for(let k=0;k<2;k++)for(let j=0;j<sides;j++){
      const a=i*stride+k*sides, u=a+j, v=a+(j+1)%sides;
      indices.push(u,v,u+sides,u+sides,v,v+sides);
    }
  }
  geometry.setIndex(indices);
  const mesh=new Mesh(geometry,material);
  mesh.name="Points de surpiqûre";
  mesh.frustumCulled=false;
  mesh.userData.finishPart=true;
  const a=new Vector3(),b=new Vector3(),normal=new Vector3(),other=new Vector3();
  const tangent=new Vector3(),side=new Vector3(),center=new Vector3(),axis=new Vector3(),point=new Vector3();
  function update(){
    for(let i=0;i<count;i++){
      sample(...stations[2*i],a,normal);
      sample(...stations[2*i+1],b,other);
      tangent.subVectors(b,a).normalize();
      normal.add(other).projectOnPlane(tangent).normalize();
      side.crossVectors(tangent,normal);
      for(let k=0;k<3;k++){
        const middle=k===1;
        center.lerpVectors(a,b,k/2).addScaledVector(normal,middle ? .022 : .004);
        for(let j=0;j<sides;j++){
          const [x,y]=ring[j];
          axis.copy(normal).multiplyScalar(x).addScaledVector(side,y);
          point.copy(center).addScaledVector(axis,middle ? .026 : .013);
          const index=i*stride+k*sides+j;
          positions.setXYZ(index,point.x,point.y,point.z);
          normals.setXYZ(index,axis.x,axis.y,axis.z);
        }
      }
    }
    positions.needsUpdate=true;
    normals.needsUpdate=true;
  }
  return {mesh,update,dispose:()=>geometry.dispose()};
}
