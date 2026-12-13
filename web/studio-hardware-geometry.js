import { BufferAttribute, BufferGeometry, CubicBezierCurve3, DataTexture, DynamicDrawUsage, ExtrudeGeometry, LatheGeometry,
  LinearFilter, Mesh, MeshPhysicalMaterial, Path, Shape, TubeGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { sampleAttribute } from "./studio-paper-anchor.js";

// The shell is one perforated, recessed face with a turned rim. All buttons in
// a row can share the same shell and thread meshes, including at another size.
export function sewingButton(holes, sewing="parallel") {
  const shape=new Shape();
  shape.absarc(0,0,.445,0,Math.PI*2,false);
  const rows=holes===2 ? [0] : [-.135,.135];
  const strands=[];
  for(const z of rows){
    for(const x of [-.135,.135]){
      const bore=new Path();
      bore.absarc(x,-z,.061,0,Math.PI*2,true);
      shape.holes.push(bore);
    }
    const other=sewing==="cross" ? -z : z;
    const lift=sewing==="cross" && z>0 ? .14 : .098;
    for(const offset of [-.01,.01]){
      const a=new Vector3(-.135,-.085,z+offset), b=new Vector3(.135,-.085,other+offset);
      const path=new CubicBezierCurve3(new Vector3(-.135,.042,z+offset),new Vector3(-.13,lift,z+offset),
        new Vector3(.13,lift,other+offset),new Vector3(.135,.042,other+offset));
      strands.push(new TubeGeometry(path,12,.011,6,false));
      for(const end of [a,b]){
        const top=end.clone().setY(.044);
        strands.push(new TubeGeometry(new CubicBezierCurve3(end,end,top,top),3,.011,6,false));
      }
    }
  }
  const face=new ExtrudeGeometry(shape,{depth:.083,bevelEnabled:false,curveSegments:12});
  face.rotateX(-Math.PI/2).translate(0,-.045,0);
  const profile=[[.424,-.045],[.473,-.045],[.492,-.033],[.50,.008],[.498,.054],[.49,.077],[.476,.09],
    [.453,.09],[.434,.076],[.424,.038]];
  const turned=new LatheGeometry(profile.map(([r,y])=>new Vector2(r,y)),64);
  const rim=turned.toNonIndexed(), shell=mergeGeometries([face,rim]), thread=mergeGeometries(strands);
  const {position,uv}=shell.attributes;
  for(let i=0;i<position.count;i++)uv.setXY(i,position.getX(i)+.5,position.getZ(i)+.5);
  for(const temporary of [face,turned,rim,...strands])temporary.dispose();
  return {shell,thread};
}

export function buttonFinish(color,kind) {
  const pearl=kind==="pearl", metal=kind==="metal", horn=kind==="horn";
  const material=new MeshPhysicalMaterial({color,metalness:metal ? .54 : 0,roughness:metal ? .25 : horn ? .45 : .33,
    clearcoat:pearl ? .55 : .18,clearcoatRoughness:.24,iridescence:pearl ? .32 : 0});
  if(!horn && !pearl)return material;
  // Cut shell and horn have continuous grain across the recessed face and rim.
  const size=96, pixels=new Uint8Array(size*size*4);
  for(let i=0;i<size*size;i++){
    const x=(i%size)/size,y=Math.floor(i/size)/size;
    const wave=Math.sin(19*x+7*y+1.8*Math.sin(x*6-y*5))+Math.sin(34*y+25*x+Math.sin(x*17));
    const light=horn ? 221+wave*16 : 245+wave*4;
    pixels.set([light,light-wave*2,light-wave*4,255],4*i);
  }
  material.map=new DataTexture(pixels,size,size);
  material.map.magFilter=material.map.minFilter=LinearFilter;
  material.map.needsUpdate=true;
  return material;
}

export function zipperSlider(pullStyle="classic"){
  const shape=new Shape();
  shape.moveTo(-.34,-.32);shape.quadraticCurveTo(0,-.52,.34,-.32);
  shape.lineTo(.22,.37);shape.quadraticCurveTo(0,.52,-.22,.37);shape.closePath();
  const body=new ExtrudeGeometry(shape,{depth:.13,bevelThickness:.045,bevelSize:.038,bevelSegments:2,curveSegments:8});
  body.translate(0,0,-.055);
  // Rounded tab with a real slot through its lower end, suspended from the slider.
  const tab=new Shape();
  if(pullStyle==="ring"){
    tab.absellipse(0,.53,.43,.43,0,Math.PI*2,false,0);
    const hole=new Path();
    hole.absellipse(0,.53,.316,.316,0,Math.PI*2,true,0);tab.holes.push(hole);
  }else{
    const w=pullStyle==="slim" ? .095 : .19;
    tab.moveTo(-.11,.12);tab.quadraticCurveTo(0,.012,.11,.12);
    tab.lineTo(w,1.26);tab.quadraticCurveTo(w,1.43,0,1.43);tab.quadraticCurveTo(-w,1.43,-w,1.26);tab.closePath();
    const slot=new Path();
    slot.absellipse(0,1.08,w*.54,.21,0,Math.PI*2,true,0);tab.holes.push(slot);
  }
  const pull=new ExtrudeGeometry(tab,{depth:.045,bevelSize:.012,bevelThickness:.012,bevelSegments:1,curveSegments:8});
  pull.rotateX(-.07).translate(0,0,.205);
  const bridge=new TubeGeometry(new CubicBezierCurve3(
    new Vector3(0,-.22,.077),new Vector3(0,-.24,.40),new Vector3(0,.245,.40),new Vector3(0,.24,.105)
  ),16,.069,10,false);
  return {body,pull,bridge};
}

// A row of interlocking teeth is one mesh. Only its centre and tangent need
// sampling at each station. Tooth size and relief stay in real centimetres.
export function zipperTeeth(surface,chain,inside,mate,bind,metal,mark={}) {
  if(!chain?.length || chain.length<2)return null;
  const segments=[];
  let length=0;
  for(let i=1;i<chain.length;i++){
    const [x,y]=chain[i-1], dx=chain[i][0]-x, dy=chain[i][1]-y, span=Math.hypot(dx,dy);
    if(span<1e-6)continue;
    const target=inside?.[i-1];
    const side=target ? Math.sign(dx*(target[1]-y)-dy*(target[0]-x)) : (mate?-1:1);
    segments.push({x,y,dx,dy,span,start:length,side:side||1});
    length+=span;
  }
  if(!length)return null;
  const {zipStyle="metal",chainWidth=.5}=mark;
  const spiral=zipStyle==="coil" || zipStyle==="invisible";
  const count=mark.toothCount ?? Math.max(1,Math.min(1200,Math.round(length/(chainWidth*(spiral ? .56 : .88)))));
  const pitch=length/count, size=chainWidth/.5;
  const steps=spiral ? 10 : 1, samples=spiral ? steps*count+1 : count;
  const anchors=[], indices=[], uv=surface.attributes.uv;
  // Section of a stamped metal tooth. Its wider head projects into the gap
  // left by the opposing row, which starts half a pitch further down the chain.
  const shape=zipStyle==="molded"
    ? [[-.09,-.088],[-.115,-.033],[-.062,.042],[-.148,.115],[-.127,.25],[.127,.25],[.148,.115],[.062,.042],[.115,-.033],[.09,-.088]]
    : [[-.095,-.085],[-.081,.056],[-.135,.115],[-.135,.25],[.135,.25],[.135,.115],[.081,.056],[.095,-.085]];
  const stride=spiral ? 6 : shape.length*2;
  let index=0;
  for(let tooth=0;tooth<samples;tooth++){
    const station=spiral ? tooth*pitch/steps : (tooth+(mate ? .75 : .25))*pitch;
    while(index+1<segments.length && station>segments[index].start+segments[index].span)index++;
    const seg=segments[index], t=(station-seg.start)/seg.span;
    const x=seg.x+t*seg.dx,y=seg.y+t*seg.dy, dx=seg.dx/seg.span, dy=seg.dy/seg.span;
    // Use the paper triangle's derivative, including right at a fabric edge.
    // This avoids searching for any samples outside the cut piece.
    const anchor=bind([x,y]), [a,b,c]=anchor.ids;
    const ux=12*(uv.getX(b)-uv.getX(a)),uy=-12*(uv.getY(b)-uv.getY(a));
    const vx=12*(uv.getX(c)-uv.getX(a)),vy=-12*(uv.getY(c)-uv.getY(a));
    const det=ux*vy-uy*vx, du=(dx*vy-dy*vx)/det,dv=(dy*ux-dx*uy)/det;
    anchors.push({anchor,direction:{ids:anchor.ids,weights:[-du-dv,du,dv]},side:seg.side*Math.sign(det)});
    const base=tooth*stride, top=base+shape.length;
    if(spiral){
      if(tooth)for(let i=0;i<stride;i++){
        const j=(i+1)%stride;
        indices.push(base-stride+i,base-stride+j,base+i,base+i,base-stride+j,base+j);
      }
      continue;
    }
    for(let i=0;i<shape.length;i++){
      const j=(i+1)%shape.length;
      indices.push(base+i,base+j,top+i,top+i,base+j,top+j);
    }
    for(let i=0;i<shape.length/2-1;i++){
      const k=shape.length-1-i;
      indices.push(top+i,top+i+1,top+k,top+k,top+i+1,top+k-1);
    }
  }
  const g=new BufferGeometry(), pos=new BufferAttribute(new Float32Array(samples*stride*3),3).setUsage(DynamicDrawUsage);
  g.setAttribute("position",pos);g.setIndex(indices);
  const mesh=new Mesh(g,metal);mesh.name="Dents de la glissière";mesh.frustumCulled=false;mesh.userData.finishPart=true;
  const origin=new Vector3(), tangent=new Vector3(), normal=new Vector3(), transverse=new Vector3(), p=new Vector3();
  // One continuous nylon helix per tape. Build the tube in the moving
  // frame of the fabric so even the back of an invisible zip has relief.
  const coil=spiral && Array.from({length:steps},(_,k)=>{
    const angle=(k/steps+(mate ? .5 : 0))*Math.PI*2, co=Math.cos(angle),si=Math.sin(angle);
    const axis=new Vector3(pitch/(2*Math.PI),-.14*size*si,.07*size*co).normalize();
    const radial=new Vector3(0,co,si).projectOnPlane(axis).normalize();
    const binormal=new Vector3().crossVectors(axis,radial);
    return Array.from({length:stride},(_,i)=>{
      const phi=i*Math.PI*2/stride;
      return new Vector3(0,.086+.14*co,.159+.07*si)
        .addScaledVector(radial,.035*Math.cos(phi)).addScaledVector(binormal,.035*Math.sin(phi));
    });
  });
  function update(){
    const {position,normal:n}=surface.attributes;
    for(let i=0;i<samples;i++){
      const {anchor,direction,side}=anchors[i];
      sampleAttribute(position,anchor,origin);
      sampleAttribute(n,anchor,normal).normalize();
      sampleAttribute(position,direction,tangent).projectOnPlane(normal).normalize();
      transverse.crossVectors(normal,tangent).multiplyScalar(side);
      for(let j=0;j<stride;j++){
        if(spiral){
          const {x,y,z}=coil[i%steps][j];
          p.copy(origin).addScaledVector(tangent,x*size).addScaledVector(transverse,y*size)
            .addScaledVector(normal,(zipStyle==="invisible" ? -1 : 1)*(.055+(z-.055)*size));
        }else{
          const [u,v]=shape[j%shape.length],top=j>=shape.length;
          p.copy(origin).addScaledVector(tangent,u*pitch/.44*(top ? .84 : 1))
            .addScaledVector(transverse,v*size*(top ? .91 : 1))
            .addScaledVector(normal,top ? .07+(zipStyle==="molded" ? .16 : .115)*size : .07);
        }
        pos.setXYZ(i*stride+j,p.x,p.y,p.z);
      }
    }
    pos.needsUpdate=true;
  }
  return {mesh,update,dispose:()=>g.dispose()};
}
