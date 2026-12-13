import {
  BackSide, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, LineBasicMaterial,
  LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial,
} from "three";
import { metricFabricUV, motifTexture, weave } from "./scene-textile.js";
import { motif } from "./fabrics.js";
import { finishSurface } from "./studio-finish-surface.js";
import { clothDisplay } from "./studio-cloth-display.js";
import { paperStretch, strainStops } from "./studio-strain.js";

const palette = strainStops.map(([factor,hex])=>[factor,new Color(hex)]);

function boundaryIndices(geometry) {
  const edges = new Map(), index = geometry.index.array, count = geometry.attributes.position.count;
  for (let i=0; i<index.length; i+=3) for (let k=0; k<3; k++) {
    const a=index[i+k], b=index[i+(k+1)%3], key=Math.min(a,b)*count+Math.max(a,b);
    if (edges.has(key)) edges.delete(key);
    else edges.set(key,[a,b]);
  }
  return [...edges.values()].flat();
}

function linesOn(surface, indices, properties) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position",surface.getAttribute("position"));
  geometry.setIndex(indices);
  const line = new LineSegments(geometry,new LineBasicMaterial({transparent:true,...properties}));
  line.frustumCulled=false;
  return line;
}

function markExtension(surface, paper) {
  const strain=paperStretch(paper);
  const local=new Float32Array(surface.geometry.attributes.position.count);
  const color=new BufferAttribute(new Float32Array(local.length*3),3).setUsage(DynamicDrawUsage);
  const tint=new Color();
  surface.geometry.setAttribute("color",color);
  function update() {
    surface.interpolateScalar(strain.update(),local);
    for (let i=0; i<local.length; i++) {
      const value=local[i];
      let n=1;
      while (n<palette.length-1 && value>palette[n][0]) n++;
      const [x0,c0]=palette[n-1], [x1,c1]=palette[n];
      tint.lerpColors(c0,c1,Math.min(1,(value-x0)/(x1-x0)));
      color.setXYZ(i,tint.r,tint.g,tint.b);
    }
    color.needsUpdate=true;
  }
  function sample({face, barycoord}) {
    return face && barycoord ? local[face.a]*barycoord.x + local[face.b]*barycoord.y + local[face.c]*barycoord.z : null;
  }
  return {update,sample};
}

export function fitPanel(panel, collider, subdivisions, paper={}, cuts=[]) {
  const surface=clothDisplay(panel.geometry,collider,subdivisions);
  const offset={side:DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1};
  const cloth=new MeshStandardMaterial({...offset,roughness:.88});
  const map=new MeshBasicMaterial({...offset,vertexColors:true,toneMapped:false});
  const mesh=new Mesh(surface.geometry,cloth);
  mesh.userData.pieceId=panel.id;
  mesh.receiveShadow=true;mesh.castShadow=true;
  cloth.shadowSide=BackSide;
  const border=linesOn(mesh.geometry,boundaryIndices(mesh.geometry),{});
  const wire=linesOn(mesh.geometry,surface.wireIndices,{color:0x263839,opacity:.65});
  const edgeIndices=[], edgeRanges=(panel.edges ?? []).map(nodes=>{
    const start=edgeIndices.length;
    for(let i=1;i<nodes.length;i++)edgeIndices.push(nodes[i-1].index,nodes[i].index);
    return [start,edgeIndices.length-start];
  });
  const edgeHighlight=linesOn(mesh.geometry,edgeIndices,{color:0x009dbb,opacity:1});
  edgeHighlight.visible=false;
  edgeHighlight.frustumCulled=false;
  mesh.add(wire,border,edgeHighlight);
  const marks=paper.finishMarks ?? [];
  const details=marks.some(mark=>mark.type!=="lining") ? finishSurface(surface.geometry,marks,panel.id,collider) : null;
  if(details)mesh.add(details.group);
  const materials=(paper.materialCuts ?? []).map(cut=>cut.material);
  const liningOnly=paper.material==="lining" || materials.length>0 && materials.every(m=>m==="lining");
  const liningCut=cuts.find(c=>c.material==="lining");
  const lined=liningOnly || !!liningCut || materials.includes("lining") || marks.some(mark=>mark.type==="lining");
  const inside=lined && !liningOnly ? new Mesh(surface.geometry,new MeshStandardMaterial({
    side:BackSide,roughness:.36,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  })) : null;
  const liningFinishId=marks.find(mark=>mark.type==="lining")?.id;
  if(inside && liningFinishId)Object.assign(inside.userData,{pieceId:panel.id,finishId:liningFinishId});
  if(inside)mesh.add(inside);
  let mode="cloth", analysis;
  function paintMaterial(material,choice,color,paint) {
    const printed=motif(choice.kind);
    const key=printed ? JSON.stringify([choice.kind,choice.sampleId,color,choice.angle,choice.widthCm]) : choice.kind;
    if (material.userData.textureKey!==key) {
      material.map?.dispose();
      if (printed) {
        metricFabricUV(surface.geometry,12,12);
        material.map=motifTexture(choice,color,paint);
        material.map.repeat.setScalar(1/choice.widthCm);
        material.map.rotation=choice.angle*Math.PI/180;
      } else {
        material.map=weave(choice.kind);
        material.map.repeat.set(3,3);
      }
      material.needsUpdate=true;
      material.userData.textureKey=key;
    }
    material.color.set(printed ? 0xffffff : color);
    material.roughness=choice.kind==="satin" ? .32 : .88;
  }
  function textile(choice,color,paint,lining,finishingFabric) {
    paintMaterial(cloth,choice,color,paint);
    details?.threadColor(color);
    if(inside && lining)paintMaterial(inside.material,lining.choice,lining.color,paint);
    for(const [id,material] of details?.covers ?? []) {
      const cut=cuts.find(c=>c.finishId===id && c.material==="fabric");
      const cutId=id.includes(":") ? id : cut?.id;
      const finish=cutId && finishingFabric?.(cutId);
      paintMaterial(material,finish?.choice ?? choice,finish?.color ?? color,paint);
      material.color.multiplyScalar(.94);
    }
  }
  function view(next) {
    mode=next;
    wire.visible=mode==="wire";
    mesh.visible=mode!=="lining" || lined;
    if(inside){
      inside.visible=mode==="cloth";
      inside.material.side=mode==="lining" ? DoubleSide : BackSide;
    }
    if(details){details.group.visible=mode==="cloth";if(details.group.visible)details.update();}
    mesh.material=mode==="strain" ? map : mode==="lining" && inside ? inside.material : cloth;
    if (mode==="strain") {
      analysis ??= markExtension(surface,panel.geometry);
      analysis.update();
    }
  }
  function isolate(enabled,ids){
    cloth.visible=!enabled;
    mesh.castShadow=!enabled;
    if(inside)inside.material.visible=!enabled;
    for(const object of details?.pickables ?? []){
      object.visible=!enabled || Boolean(ids?.has(object.userData.finishId));
    }
  }
  function select(selected,edges=[],seam=false,finishIds,clean=false) {
    border.visible=!clean;
    details?.select(finishIds);
    if(inside)inside.material.emissive.setHex(finishIds?.has(liningFinishId) ? 0x5c400a : 0);
    cloth.emissive.setHex(selected ? 0x132c28 : 0x000000); cloth.emissiveIntensity=.35;
    border.material.color.setHex(selected ? 0xb67517 : 0x555044);
    border.material.opacity=selected ? .92 : .44;
    // Both ends of a sleeve seam can belong to the same panel.
    const index=edgeHighlight.geometry.getIndex();
    let count=0;
    for(const edge of edges) {
      const range=edgeRanges[edge];
      if(!range)continue;
      const [start,size]=range;
      for(let i=0;i<size;i++)index.setX(count++,edgeIndices[start+i]);
    }
    edgeHighlight.visible=count>0;
    if(count){
      index.needsUpdate=true;
      edgeHighlight.material.color.setHex(seam ? 0xbc5920 : 0x009dbb);
      edgeHighlight.geometry.setDrawRange(0,count);
    }
  }
  function update(steps=0,deferButtons=false) {
    surface.update();
    details?.update(steps,deferButtons);
    if (mode==="strain") analysis.update();
  }
  function dispose(keepCloth=false) {
    for (const line of [border,wire,edgeHighlight]) { line.geometry.dispose(); line.material.dispose(); }
    details?.dispose();inside?.material.map?.dispose();inside?.material.dispose();
    surface.geometry.dispose(); cloth.map?.dispose(); cloth.dispose(); map.dispose();
    if(!keepCloth)panel.geometry.dispose();
  }
  view(mode);
  return {mesh, panel, paper, inside, liningFinishId, liningId:liningCut?.id ?? paper.nativeLiningId ?? panel.id, details, view, select, isolate, update, dispose, textile,
    sample:hit=>analysis?.sample(hit)};
}
