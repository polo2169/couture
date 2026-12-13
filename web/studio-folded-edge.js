import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Line, Mesh, Vector3 } from "three";
import { sampleAttribute } from "./studio-paper-anchor.js";
import { stitchTrack } from "./studio-thread.js";

const lerp = (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];

// Each column follows one station along the sewn edge. The hem is turned to
// the wrong side of the panel. The collar extends from the neckline and rolls
// around the internal line of its own paper pattern.
export function foldedEdge(surface, mark, bind, fabric, edge, thread, standFabric, collider, stitchMaterial) {
  const hem = mark.type === "hem";
  const seam = mark.paths.find(p=>p.role===(hem ? "fold" : "neckline"))?.points;
  const priorFold = mark.paths.find(p=>p.role==="fold")?.points;
  // Previously drafted collars describe the fold on the outside of the neckline.
  const guide = hem ? mark.returnEdge : mark.inside ?? (priorFold?.length===seam?.length
    ? priorFold?.map((outer,i)=>lerp(seam[i],outer,-1)) : null);
  if (!seam || !guide || seam.length!==guide.length || seam.length<2) return null;
  const width = hem ? mark.depth : mark.height ?? Math.hypot(seam[0][0]-guide[0][0],seam[0][1]-guide[0][1]);
  const turnup=hem && mark.style==="turnup";
  const secondTurn=hem && mark.style==="double" && mark.turnUnder;
  const rows = hem ? [-1,-.75,-.5,-.25,0,.2,.42,.62,.85,1]
    : mark.standOnly ? [0,.12,.35,.6,.85,1] : [0,.50,.84,.94,1,1.06,1.16,1.5,1.75,2];
  const lip=rows.length-1;
  if(secondTurn)rows.push(1,1,1,1-secondTurn/width*.5,1-secondTurn/width);
  const profile = mark.collarProfile;
  const stations = [];
  const runs=seam.slice(1).map((b,i)=>Math.hypot(b[0]-seam[i][0],b[1]-seam[i][1]));
  const total=runs.reduce((a,b)=>a+b,0);
  let length = 0;
  let section = 0;
  for (let i=1;i<seam.length;i++) {
    const a=seam[i-1], b=seam[i], run=runs[i-1];
    if(!run)continue;
    const count=Math.max(1,Math.ceil(run/(hem ? .75 : .5)));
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
      const anchors=hem ? rows.map(s=>bind(lerp(origin,inside,Math.max(0,s)))) : [bind(origin),bind(inside)];
      let drop=width, advance=0, stand=width;
      if(profile) {
        const at=distance/total;
        while(section<profile.length-2 && profile[section+1][0]<at)section++;
        const [start,d0,a0,h0=width]=profile[section], [end,d1,a1,h1=width]=profile[section+1];
        const mix=(at-start)/(end-start);
        drop=d0+(d1-d0)*mix; advance=a0+(a1-a0)*mix; stand=h0+(h1-h0)*mix;
      }
      stations.push({origin,inside,anchors,distance,drop,advance,stand});
    }
    length+=run;
  }
  if(stations.length<2)return null;
  const geo=new BufferGeometry(), indices=[], standIndices=[], uv=[], uv1=[];
  const stride=rows.length;
  const pos=new BufferAttribute(new Float32Array(stations.length*stride*3),3).setUsage(DynamicDrawUsage);
  geo.setAttribute("position",pos);
  for (let i=0;i<stations.length;i++) {
    const {origin,inside,distance,drop,advance,stand}=stations[i];
    for (let j=0;j<stride;j++) {
      const s=rows[j], leaf=Math.max(0,s-1);
      const [x,y]=hem ? lerp(origin,inside,Math.max(0,s)) : [(mark.collarStart ?? 0)+distance+leaf*advance,stand*Math.min(s,1)+leaf*drop];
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
  mesh.name=hem ? turnup ? "Revers extérieur" : "Rentré d’ourlet" : mark.standOnly ? "Col mao" : "Col et tombant";
  mesh.frustumCulled=false; mesh.userData.finishPart=true;
  const lines=[];
  function rail(row,material,label) {
    const g=new BufferGeometry(), linePos=new BufferAttribute(new Float32Array(stations.length*3),3).setUsage(DynamicDrawUsage);
    g.setAttribute("position",linePos);
    g.setAttribute("lineDistance",new BufferAttribute(Float32Array.from(stations,s=>s.distance),1));
    const line=new Line(g,material); line.name=label; line.frustumCulled=false;
    mesh.add(line); lines.push({row,pos:linePos,g});
  }
  if (hem && !turnup && mark.rows!==0) rail(rows.indexOf(.85),thread,"Piqûre sur l’envers");
  if (standMaterial) rail(rows.indexOf(1),thread,"Assemblage pied et tombant");
  rail(lip,edge,hem ? "Bord rentré" : mark.standOnly ? "Haut du col" : "Bord du tombant");
  const endLines=[];
  if(!hem) {
    const ends=[];
    if(mark.collarSection==null || mark.collarSection===0)ends.push(0);
    if(mark.collarSection==null || mark.collarSection===2)ends.push(stations.length-1);
    for(const station of ends) {
      const g=new BufferGeometry(), attr=new BufferAttribute(new Float32Array(stride*3),3).setUsage(DynamicDrawUsage);
      g.setAttribute("position",attr);
      const line=new Line(g,edge); line.name="Bout du col"; line.frustumCulled=false;
      mesh.add(line);endLines.push({g,attr,station});
    }
  }
  const point=new Vector3(), base=new Vector3(), normal=new Vector3(), outward=new Vector3(), tangent=new Vector3();
  const shoulders=mark.shoulders?.map(p=>bind(p));
  const center=new Vector3(), radial=new Vector3(), upright=new Vector3(0,1,0), clothNormal=new Vector3();
  const before=new Vector3(), after=new Vector3(), fairing=new Vector3(), guideNormal=new Vector3();
  const stitching=[];
  if(stitchMaterial && (!hem || turnup)){
    const distances=stations.map(s=>s.distance);
    for(let row=0;row<mark.rows;row++){
      const samples=stations.map((station,i)=>{
        const depth=mark.standOnly ? station.stand : station.drop;
        const inset=Math.min(.65,(.25+.4*row)/Math.hypot(depth,station.advance));
        const target=turnup ? .85-row*Math.min(.4/width,.35) : rows[lip]-inset;
        let end=lip;
        while(end>1 && rows[end-1]>target)end--;
        const mix=(target-rows[end-1])/(rows[end]-rows[end-1]);
        return {index:i*stride+end,mix};
      });
      const other=new Vector3(), scratch=new Vector3();
      function at(attribute,i,v) {
        const {index,mix}=samples[i];
        return v.fromBufferAttribute(attribute,index-1).lerp(scratch.fromBufferAttribute(attribute,index),mix);
      }
      const track=stitchTrack(distances,mark.stitchLength,stitchMaterial,(a,b,t,p,n)=>{
        at(pos,a,p).lerp(at(pos,b,other),t);
        at(geo.attributes.normal,a,n).lerp(at(geo.attributes.normal,b,other),t).normalize();
        // Front and back neckline sections can have opposite winding.
        sampleAttribute(surface.attributes.normal,stations[a].anchors[0],other);
        if(n.dot(other)<0)n.negate();
      });
      mesh.add(track.mesh);
      stitching.push(track);
    }
  }
  function refresh(){
    pos.needsUpdate=true;
    geo.computeVertexNormals();
    for(const track of stitching)track.update();
  }
  let sharedNeck;
  const frontMid=new Vector3(),sideAxis=new Vector3(),forward=new Vector3(),rollPoint=new Vector3();
  const leafAxis=new Vector3(),rollNormal=new Vector3(),rollTangent=new Vector3();
  // An interfaced stand spans several cloth triangles. Estimate its direction
  // across a measured length of the neckline, including on an unevenly
  // sampled Bézier curve and at the end of a button placket.
  if(shoulders && mark.splitFront) {
    function anchorAt(distance) {
      let end=1;
      while(end<stations.length-1 && stations[end].distance<distance)end++;
      const a=stations[end-1], b=stations[end];
      return bind(lerp(a.origin,b.origin,(distance-a.distance)/(b.distance-a.distance)));
    }
    for(const station of stations) {
      const lo=Math.max(0,station.distance-2.8), hi=Math.min(total,station.distance+2.8);
      station.frame={before:anchorAt(lo),after:anchorAt(hi),mix:(station.distance-lo)/(hi-lo)};
    }
  }
  const angle=(mark.foldAngle ?? 155)*Math.PI/180;
  function update() {
    const {position,normal:normals}=surface.attributes;
    const assembled=sharedNeck?.(center,frontMid,sideAxis) ?? 0;
    // Interfacing smooths the roll between the two shoulders and the top
    // of the placket. Keep the mounting line attached particle by particle.
    const shoulderRadius=sideAxis.length();
    const neckDepth=forward.subVectors(frontMid,center).setY(0).length();
    const roll=assembled && neckDepth>1 && shoulderRadius>1 ? assembled : 0;
    if(roll){
      sideAxis.normalize();
      forward.projectOnPlane(sideAxis).normalize();
    }
    if(shoulders && !mark.splitFront) {
      sampleAttribute(position,shoulders[0],center);
      sampleAttribute(position,shoulders[1],point);
      center.lerp(point,.5);
    }
    for (let i=0;i<stations.length;i++) {
      const {anchors,drop,advance,stand}=stations[i];
      if (hem) {
        sampleAttribute(position,anchors[0],base);
        sampleAttribute(normals,anchors[0],normal).normalize();
        sampleAttribute(position,anchors[lip],outward).subVectors(base,outward).projectOnPlane(normal).normalize();
      } else {
        sampleAttribute(position,anchors[0],base);
        sampleAttribute(normals,anchors[0],normal).normalize();
        sampleAttribute(position,anchors[1],outward);
        outward.subVectors(base,outward).projectOnPlane(normal).normalize();
        clothNormal.copy(normal);
        const frame=stations[i].frame;
        if(frame) {
          sampleAttribute(position,frame.before,before);
          sampleAttribute(position,frame.after,after);
          tangent.subVectors(after,before).normalize();
          fairing.lerpVectors(before,after,frame.mix).sub(base).multiplyScalar(.7).clampLength(0,1);
          sampleAttribute(normals,frame.before,before);
          sampleAttribute(normals,frame.after,after);
          guideNormal.lerpVectors(before,after,frame.mix).lerp(clothNormal,.25).normalize();
        }
        if(shoulders) {
          // A stand encircling the neck rises above the shoulders. The leaf
          // opens away from the neck axis onto the supporting fabric.
          outward.lerp(upright,.9).normalize();
          if(frame) {
            radial.copy(guideNormal);
            if(assembled) {
              // The cloth of an overlapping placket can turn inwards at the
              // first button. The mounted stand still opens away from the
              // axis between the two sewn shoulders.
              point.subVectors(base,center).setY(0).normalize();
              radial.lerp(point,assembled).normalize();
              if(clothNormal.dot(point)<.35)clothNormal.lerp(point,assembled).normalize();
              // At a sloping front neckline the stand is cut across the
              // sewing line. Rising straight up would shear the leaf into a
              // narrow stripe when viewed from the front.
              point.crossVectors(tangent,radial);
              if(point.y<0)point.negate();
              if(point.lengthSq()>.1) {
                point.normalize();
                outward.lerp(point,.8*assembled*Math.min(1,point.y/.35)).normalize();
              }
            }
          }
          else {
            radial.subVectors(base,center);
            radial.y=0;
            if(radial.lengthSq()>.02)radial.normalize();
            radial.addScaledVector(normal,.25);
          }
          radial.projectOnPlane(outward).normalize();
          if(radial.lengthSq()>.5)normal.copy(radial);
        }
        if(advance && !frame) {
          sampleAttribute(position,stations[Math.min(i+1,stations.length-1)].anchors[0],tangent);
          sampleAttribute(position,stations[Math.max(i-1,0)].anchors[0],point);
          tangent.sub(point).projectOnPlane(clothNormal).normalize();
        }
      }
      leafAxis.copy(outward);
      if(roll){
        const section=mark.collarSection===0 ? 1 : -1;
        const t=section===1 ? stations[i].distance/total : 1-stations[i].distance/total;
        const angle=t*Math.PI/2, u=Math.sin(angle), v=Math.cos(angle);
        const amount=roll*Math.min(1,(1-t)*4);
        rollPoint.copy(center).addScaledVector(sideAxis,.18+(shoulderRadius-.18)*u)
          .addScaledVector(forward,(neckDepth-.15)*v);
        rollPoint.y=frontMid.y+(center.y-frontMid.y)*u**1.6+stand*(1.18-.24*u);
        rollNormal.copy(sideAxis).multiplyScalar(u).addScaledVector(forward,v);
        rollTangent.copy(sideAxis).multiplyScalar(v*section).addScaledVector(forward,-u*section);
        // Only the roll and leaf are eased. Each front keeps its sewing line
        // and separates normally once the two button plackets move apart.
        fairing.lerp(rollPoint.sub(base).addScaledVector(outward,-stand),amount);
        normal.lerp(rollNormal,amount).normalize();
        tangent.lerp(rollTangent,amount).normalize();
        leafAxis.lerp(upright,amount).normalize();
        clothNormal.lerp(rollNormal,amount).normalize();
      }
      for (let j=0;j<stride;j++) {
        const s=rows[j];
        if (hem) {
          // A semicircular fold joins the face of the panel to its turned
          // allowance. Its thickness stays independent of the return depth.
          const radius=Math.min(.075,width*.12);
          sampleAttribute(position,anchors[j],point);
          sampleAttribute(normals,anchors[j],normal).normalize();
          const turn=(Math.min(0,s)+1)*Math.PI;
          point.addScaledVector(normal,(turnup ? 1 : -1)*radius*(1-Math.cos(turn)))
            .addScaledVector(outward,radius*Math.sin(turn));
          if(secondTurn && j>lip){
            const bend=Math.min(1,(j-lip)/3)*Math.PI;
            point.addScaledVector(normal,.5*radius*(1-Math.cos(bend)))
              .addScaledVector(outward,-.5*radius*Math.sin(bend));
          }
        } else {
          const leaf=Math.max(0,s-1), offset=leaf*drop;
          const travel=(s-1)*(s<1 ? stand : drop);
          const radius=Math.min(.42,stand*.20,drop*.20);
          const blend=radius>0 && Math.abs(travel)<radius ? (travel+radius)**2/(4*radius) : offset;
          const roll=radius>0 ? Math.max(0,1-Math.abs(travel)/radius)**2*radius*.5*(1-Math.cos(angle)) : 0;
          const thickness=.08*Math.min(1,offset*2)*(1-Math.cos(angle));
          point.copy(base).addScaledVector(outward,stand+travel-offset)
            .addScaledVector(leafAxis,offset+(Math.cos(angle)-1)*blend)
            .addScaledVector(normal,Math.sin(angle)*blend+thickness+roll)
            .addScaledVector(tangent,leaf*advance)
            .addScaledVector(fairing,Math.min(1,s));
          if(shoulders && leaf) {
            const clearance=(point.x-base.x)*clothNormal.x+(point.y-base.y)*clothNormal.y+(point.z-base.z)*clothNormal.z;
            if(clearance<.10*leaf)point.addScaledVector(clothNormal,.10*leaf-clearance);
          }
          if(j && collider)collider(point);
        }
        pos.setXYZ(i*stride+j,point.x,point.y,point.z);
      }
      for (const line of lines) {
        point.fromBufferAttribute(pos,i*stride+line.row);
        if(hem)point.addScaledVector(normal,turnup ? .015 : -.025);
        line.pos.setXYZ(i,point.x,point.y,point.z);
      }
    }
    for (const line of lines) line.pos.needsUpdate=true;
    for(const {station,attr} of endLines) {
      attr.array.set(pos.array.subarray(station*stride*3,(station+1)*stride*3));
      attr.needsUpdate=true;
    }
    refresh();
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
      joins.push({key:mark.cutId+"/"+key,cutId:mark.cutId,shoulder:key,stride,
        setNeckCenter(fn){if(mark.splitFront)sharedNeck=fn;},
        placketPoint:mark.splitFront ? out=>mesh.localToWorld(sampleAttribute(surface.attributes.position,
          stations[mark.collarSection===0 ? 0 : stations.length-1].anchors[0],out)) : null,
        sewnPoint(out){return mesh.localToWorld(sampleAttribute(surface.attributes.position,stations[station].anchors[0],out));},
        toPanelSpace(out){return mesh.worldToLocal(out);},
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
        refresh
      });
    }
    if(mark.collarSection>0)shoulder(mark.collarSection,0);
    if(mark.collarSection<2)shoulder(mark.collarSection+1,stations.length-1);
  }
  return {mesh,update,standMaterial,collarJoins:joins,dispose(){
    geo.dispose();
    for(const line of [...lines,...endLines])line.g.dispose();
    for(const track of stitching)track.dispose();
  }};
}

export function bindCollarShoulders(surfaces) {
  const ends=new Map(), pairs=[], a=new Vector3(), b=new Vector3();
  for(const {details} of surfaces.values())for(const join of details?.collarJoins ?? []){
    if(ends.has(join.key))pairs.push([ends.get(join.key),join]);
    else ends.set(join.key,join);
  }
  const necks=new Map();
  for(const pair of pairs) {
    const {cutId,shoulder}=pair[0];
    if(!necks.has(cutId))necks.set(cutId,[]);
    necks.get(cutId)[shoulder-1]=pair;
  }
  for(const [left,right] of necks.values()) {
    if(!left || !right)continue;
    const near=new Vector3(), far=new Vector3();
    const shoulders=[left,right];
    const plackets=shoulders.map(pair=>pair.find(end=>end.placketPoint));
    for(const join of [...left,...right])join.setNeckCenter((out,front,side)=>{
      let gap=0;
      out.set(0,0,0);
      for(const pair of shoulders) {
        gap=Math.max(gap,pair[0].sewnPoint(near).distanceTo(pair[1].sewnPoint(far)));
        out.add(near).add(far);
      }
      join.toPanelSpace(out.multiplyScalar(.25));
      if(plackets.every(Boolean)){
        plackets[0].placketPoint(near);
        plackets[1].placketPoint(far);
        gap=Math.max(gap,near.distanceTo(far)-1.5);
        join.toPanelSpace(front.lerpVectors(near,far,.5));
        join.toPanelSpace(join.sewnPoint(side)).sub(out).setY(0);
      }
      return Math.max(0,Math.min(1,(6-gap)/3));
    });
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
