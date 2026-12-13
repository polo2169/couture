import React, { useEffect, useRef, useState } from "react";
import { Camera, Crosshair, Focus, Hand, Layers, Minus, Move, Pencil, Plus, RotateCw, Scan, UserRound } from "lucide-react";
import {
  Box3, CanvasTexture, DirectionalLight, DynamicDrawUsage, GridHelper, Group,
  HemisphereLight, MathUtils, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OrthographicCamera, PCFShadowMap, Plane, PlaneGeometry, Raycaster, Scene, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { makeAnatomicalMannequin } from "./mannequin-anatomical.js";
import { skinSections } from "./mannequin-contact.js";
import { arrangementPoints, pointFacesCamera } from "./studio-body-points.js";
import { paperAvatar, paperBodyHit } from "./studio-avatar-outline.js";
import { dimensions, mannequinLegLevels, modelBody } from "./mannequin-measurements.js";
import { pieceFabricProject, pieceMaterials } from "./fabric-zones.js";
import { selectedFabric } from "./fabrics.js";
import { createStudioCloth } from "./studio-cloth.js";
import { avatarCollider } from "./studio-collider.js";
import { fitPanel } from "./studio-fit-view.js";
import { bindCollarShoulders } from "./studio-folded-edge.js";
import { projectZipper } from "./studio-zipper.js";
import { zipperPosition } from "./studio-closure-state.js";
import { finishOwner, relatedFinishMarks } from "./studio-finish-selection.js";
import { strainStops } from "./studio-strain.js";
import { followPlacement, wrappedDegrees } from "./studio-placement-drag.js";
import { axisValue, placementAnchor, placementAxes, placementFrame, projectedHandles } from "./studio-placement-gizmo.js";
import { createPanelArrangement } from "./studio-arrangement.js";
import { mountAtBodyPoint } from "./studio-place-on-body.js";
import { DEFAULT_MOUNT } from "./custom-surface.js";
import { sewingGuides } from "./studio-sewing-guides.js";
import { garmentObj } from "./studio-garment-obj.js";
import { measuredLegGuides } from "./studio-leg-arrangement.js";
import "./studio-scene.css";

const directions = {perspective: [.32,.08,1], front: [0,0,1], back: [0,0,-1], side: [1,0,0], otherSide:[-1,0,0]};

function download(blob,projectName,ending) {
  const url=URL.createObjectURL(blob), link=document.createElement("a");
  link.download=(projectName || "essayage").replace(/[\\/:*?"<>|]/g,"-")+"-"+ending;
  link.href=url; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

function contactShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const shade = ctx.createRadialGradient(48,48,1,48,48,47);
  shade.addColorStop(0,"rgba(68,64,55,.22)");
  shade.addColorStop(.60,"rgba(68,64,55,.07)");
  shade.addColorStop(1,"rgba(68,64,55,0)");
  ctx.fillStyle = shade; ctx.fillRect(0,0,96,96);
  const texture = new CanvasTexture(canvas);
  const mesh = new Mesh(new PlaneGeometry(1,1),new MeshBasicMaterial({map:texture, transparent:true, depthWrite:false}));
  mesh.rotation.x = -Math.PI/2;
  return mesh;
}

function makeViewport(host, events) {
  const scene = new Scene(), camera = new OrthographicCamera(-90,90,90,-90,.1,1400);
  const renderer = new WebGLRenderer({antialias:true, alpha:true, powerPreference:"high-performance"});
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=PCFShadowMap;
  renderer.setClearColor(0,0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  const pointsLayer = host.parentElement.querySelector(".studio-body-points");
  const gizmo = host.parentElement.querySelector(".studio-placement-gizmo");
  const handles = Array.from(gizmo.querySelectorAll("button"));
  const ring = gizmo.querySelector("[data-rotation-ring]");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label","Essayage 3D. Glisser pour tourner, toucher pour sélectionner, double-cliquer sur une finition pour la modifier.");
  host.appendChild(canvas);
  const controls = new OrbitControls(camera,canvas);
  controls.rotateSpeed = .72;
  controls.minPolarAngle = Math.PI*.12; controls.maxPolarAngle = Math.PI*.86;
  controls.minZoom = .5; controls.maxZoom = 32;
  controls.enablePan = true;
  const key = new DirectionalLight(0xfffaf3, 2.15);
  key.position.set(-80,120,105);
  key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);
  Object.assign(key.shadow.camera,{left:-75,right:75,top:75,bottom:-75,near:10,far:300});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.08;
  key.shadow.bias=-.00029;
  key.shadow.radius=2;
  key.shadow.intensity=.65;
  const rim = new DirectionalLight(0xe9f1fb, 1.15);
  rim.position.set(65,75,-110);
  const fill = new DirectionalLight(0xfff6eb, .48);
  fill.position.set(70,30,85);
  scene.add(new HemisphereLight(0xfffdfa,0xb1aba0,1.30), key, rim, fill);
  const skinMaterial = new MeshStandardMaterial({color:0xd9dada,roughness:.90});
  const form = new Group(), fabric = new Group(), shadow = contactShadow();
  const surfaces = new Map();
  const floorGrid = new GridHelper(480,48,0xbcb7aa,0xcac6bc);
  floorGrid.material.transparent = true; floorGrid.material.opacity = .39;
  scene.add(form, fabric, floorGrid, shadow);
  let d, body, collider, skin, legGuides, garment, selection = "", running = false, inView = true;
  let height = 168, floor = -106, frame = 0, last = 0, elapsed = 0, disposed = false;
  let mode="cloth", guidesVisible=false, placementEnabled=false, guide, reading, mounts={};
  let settleCollars=null, activePoseKey;
  let settleZip=0,zipPreview=null,zipTravel;

  function readPoint() {
    events.reading(reading ? surfaces.get(reading.object.userData.pieceId)?.sample(reading) : null);
  }
  function redrawCloth(steps=0) {
    for (const surface of surfaces.values()) surface.update(steps,true);
    for (const surface of surfaces.values()) surface.details?.updateButtons();
    settleCollars?.();
    if (guide?.lines.visible) guide.update();
    if (reading) readPoint();
  }

  function draw() {
    if (disposed || renderer.getContext().isContextLost()) return;
    renderer.render(scene,camera);
    drawPoints();
    drawGizmo();
  }
  function queue() {
    if (!disposed && !frame && !document.hidden && inView) frame = requestAnimationFrame(animate);
  }
  function animate(now) {
    frame = 0;
    if (drag?.dirty) paintPreview();
    if ((running || settleZip>0) && garment) {
      elapsed += last ? Math.min((now-last)/1000, 2/30) : 0;
      last = now;
      try {
        if (elapsed >= 1/30) {
          const steps=Math.floor(elapsed*30);
          for(let tick=0;tick<steps;tick++) garment.step(!running);
          settleZip=Math.max(0,settleZip-steps);
          elapsed-=steps/30;
          redrawCloth(steps);
        }
      } catch (error) {
        running = false;settleZip=0;
        events.error(error.message || "Le calcul du tissu s’est interrompu.");
      }
    }
    draw();
    if ((running || settleZip>0) && garment) queue();
  }
  function resize() {
    const width = host.clientWidth, h = host.clientHeight;
    if (width < 2 || h < 2) return;
    renderer.setSize(width,h,false);
    const aspect = width/h, half = Math.max(height*.575, height*.30/aspect);
    camera.top = half; camera.bottom = -half; camera.left = -half*aspect; camera.right = half*aspect;
    camera.updateProjectionMatrix(); queue();
  }
  function aim(view) {
    const [x,y,z] = directions[view];
    camera.position.set(x,y,z).normalize().multiplyScalar(330).add(controls.target);
    controls.update(); queue();
  }
  function frameBody() {
    const offset = camera.position.clone().sub(controls.target);
    controls.target.set(0,floor+height*.51,0);
    camera.position.copy(controls.target).add(offset);
    camera.zoom = 1; camera.updateProjectionMatrix(); controls.update(); queue();
  }
  function frameCloth(finish,point,index="auto") {
    if (!surfaces.size) return false;
    const box=new Box3();
    const marks=relatedFinishMarks(projectPieces,finish);
    for (const [id,surface] of surfaces) {
      if(!finish || marks.get(id)?.has(surface.liningFinishId))box.expandByObject(surface.mesh,true);
      else if(marks.has(id)){
        surface.mesh.updateWorldMatrix(true,true);
        for(const part of surface.details?.pickables ?? [])
          if(marks.get(id).has(part.userData.finishId))box.expandByObject(part,true);
      }
    }
    if (box.isEmpty()) return false;
    // Inspect the touched button, even when its row spans the whole garment.
    const definition=finish && projectPieces.find(p=>p.id===finish.pieceId)?.finishes?.find(f=>f.id===finish.finishId);
    if(["zipper","fly"].includes(definition?.type) && (index==="runner" || index==="base")){
      const slider=surfaces.get(finish.pieceId)?.details?.sliders.find(s=>s.id===finish.finishId);
      if(slider){
        const centre=index==="base" ? slider.rail().at(-1).point : new Box3().setFromObject(slider.runner,true).getCenter(new Vector3());
        const span=Math.max(3.1,(definition.chainWidth ?? .5)*6.5);
        box.min.copy(centre).addScalar(-span);box.max.copy(centre).addScalar(span);
      }
    }
    if(!point && index!=="all" && ["button","buttonhole"].includes(definition?.type)){
      const targets=surfaces.get(finish.pieceId)?.details?.pickables.filter(object=>
        (object.userData.buttonCap || object.name==="Boutonnière brodée") && object.userData.finishId===finish.finishId);
      if(targets?.length){
        const target=targets[+index] ?? targets[Math.floor((targets.length-1)/2)];
        point=new Box3().setFromObject(target,true).getCenter(new Vector3());
      }
    }
    if(point && ["button","buttonhole"].includes(definition?.type)){
      const span=Math.max(2.5, (definition.diameter ?? 1.5)*2, (definition.length ?? 1.8)*2);
      box.min.copy(point).addScalar(-span);box.max.copy(point).addScalar(span);
    }
    const centre=box.getCenter(new Vector3()), offset=camera.position.clone().sub(controls.target);
    controls.target.copy(centre); camera.position.copy(centre).add(offset);
    camera.zoom=1; camera.updateProjectionMatrix(); controls.update();
    let extent=.01;
    for (const x of [box.min.x,box.max.x]) for (const y of [box.min.y,box.max.y]) for (const z of [box.min.z,box.max.z]) {
      const p=new Vector3(x,y,z).project(camera);
      extent=Math.max(extent,Math.abs(p.x),Math.abs(p.y));
    }
    camera.zoom=MathUtils.clamp(.82/extent,controls.minZoom,controls.maxZoom);
    camera.updateProjectionMatrix(); queue();
    return true;
  }
  function didOrbit() { events.orbit(); }
  function visibility() {
    last = elapsed = 0;
    if (document.hidden || !inView) { cancelPlacement(); releaseGrab(); cancelAnimationFrame(frame); frame = 0; }
    else queue();
  }
  function lost(e) {
    e.preventDefault(); cancelPlacement(); releaseGrab(); running = false;
    events.error("Le navigateur a interrompu la vue 3D. Réessaie pour rouvrir l’aperçu.");
  }
  const ray = new Raycaster(), ndc = new Vector2();
  let press = null, drag = null, grab=null, grabEnabled=false, zipGesture=null;
  let placementTool = "move";
  let gizmoPanel, anchor, gizmoMount, gizmoFrame, axes, rotationSign=1;
  let charts, bodyPoints, dropPiece=null, dropPoint=null, focusArrow=false;
  let fork;
  const getSections=()=>charts ??= skinSections(skin,fork);
  const getLegGuides=()=>legGuides ??= measuredLegGuides(skin,d,getSections());
  const grabTarget = new Vector3();
  function setRay(e) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(2*(e.clientX-rect.left)/rect.width-1, 1-2*(e.clientY-rect.top)/rect.height);
    ray.setFromCamera(ndc,camera);
  }
  function pick(e,withFinishes=false) {
    setRay(e);
    const objects=[];
    const inspect=withFinishes && events.canSelectFinish();
    ray.params.Line.threshold=(camera.top-camera.bottom)/camera.zoom/canvas.clientHeight*3;
    if(fabric.visible)for(const surface of surfaces.values()){
      if(!surface.mesh.visible)continue;
      if(inspect && surface.details?.group.visible){
        for(const part of surface.details.pickables){
          // Finish particles move independently of the host and its bounding sphere.
          if(part.geometry.attributes.position.usage===DynamicDrawUsage)part.geometry.computeBoundingSphere();
          objects.push(part);
        }
      }
      if(inspect && surface.inside?.visible && surface.liningFinishId)objects.push(surface.inside);
      objects.push(surface.mesh);
    }
    if (skin && form.visible) objects.push(skin);
    const hit=ray.intersectObjects(objects,false)[0];
    return hit?.object.userData.pieceId ? hit : null;
  }
  function finishHit(hit) {
    if(!hit || !events.canSelectFinish())return null;
    const {pieceId,finishId}=hit.object.userData;
    const id=finishId ?? (mode==="lining" && surfaces.get(pieceId)?.liningFinishId);
    return id ? finishOwner(pieceId,id) : null;
  }
  function inspectFinish(event) {
    if(!events.canSelectFinish() || grabEnabled || placementTool==="anchor" && placementEnabled)return;
    const hit=pick(event,true), finish=finishHit(hit);
    if(!finish)return;
    frameCloth(finish,hit.point);
    events.editFinish(finish.pieceId,finish.finishId);
  }
  function screenPoint(point) {
    const p=point.clone().project(camera), rect=canvas.getBoundingClientRect();
    return {x:rect.left+(p.x+1)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2};
  }
  function drawPoints() {
    pointsLayer.hidden=!skin || !form.visible || !fabric.visible || !placementEnabled || running ||
      (!dropPiece && (placementTool!=="anchor" || !surfaces.has(selection)));
    if(pointsLayer.hidden)return;
    if(!bodyPoints){
      bodyPoints=arrangementPoints(getSections(),d,body).map(point=>{
        const button=document.createElement("button");
        button.type="button"; button.setAttribute("aria-label",point.label); button.title=point.label;
        button.dataset.point=point.id;
        button.addEventListener("click",event=>{
          focusArrow=event.detail===0;
          placeAtPoint(selection,point);
        });
        pointsLayer.appendChild(button);
        return {...point,button};
      });
    }
    const towardCamera=camera.getWorldDirection(new Vector3()).negate();
    const rect=canvas.getBoundingClientRect();
    for (const point of bodyPoints) {
      const {x,y,z}=point.position.clone().project(camera);
      point.button.hidden=Math.abs(x)>1 || Math.abs(y)>1 || Math.abs(z)>1 ||
        !pointFacesCamera(point,towardCamera,charts,fork,skin.geometry.boundingBox);
      if(point.button.hidden)continue;
      point.sx=(x+1)*rect.width/2; point.sy=(1-y)*rect.height/2;
      point.button.style.left=point.sx+"px"; point.button.style.top=point.sy+"px";
    }
  }
  function placeAtPoint(id,point) {
    const panel=surfaces.get(id)?.panel;
    if(!placementEnabled || !panel || running || !form.visible)return false;
    const spot=placementAnchor(panel).paper;
    const patch=mountAtBodyPoint(panel.piece,{...DEFAULT_MOUNT,...mounts[id]},point.position,
      point.zone.endsWith("Arm"),d,body,getLegGuides,point.normal,{face:point.face,anchor:spot});
    if(id!==selection)events.select(id);
    events.place(id,patch); events.anchored(); clearDrop();
    return true;
  }
  function clearDrop() {
    if(!dropPiece && !dropPoint)return;
    if(dropPoint)delete dropPoint.button.dataset.target;
    dropPoint=null; dropPiece=null; queue();
  }
  function paperPlacement(e,id,commit) {
    if(!placementEnabled || !skin || !form.visible || running || !surfaces.has(id)){clearDrop();return "";}
    if(dropPiece!==id){dropPiece=id; drawPoints(); queue();}
    const rect=canvas.getBoundingClientRect();
    let nearest=null, distance=e.pointerType==="touch" ? 22 : 14;
    for(const point of bodyPoints ?? []){
      if(point.button.hidden)continue;
      const gap=Math.hypot(e.clientX-rect.left-point.sx,e.clientY-rect.top-point.sy);
      if(gap<=distance){nearest=point;distance=gap;}
    }
    if(dropPoint!==nearest){
      if(dropPoint)delete dropPoint.button.dataset.target;
      if(nearest)nearest.button.dataset.target="true";
      dropPoint=nearest;
    }
    const placed=nearest ? !commit || placeAtPoint(id,nearest) : placeOnBody(e,id,commit);
    if(commit)clearDrop();
    return placed ? nearest?.label ?? "le mannequin" : "";
  }
  function drawGizmo() {
    const surface=surfaces.get(selection);
    gizmo.hidden=!placementEnabled || placementTool==="anchor" || !!dropPiece || !!highlightedFinish || running || !fabric.visible || !surface?.mesh.visible;
    if (gizmo.hidden) return;
    if(focusArrow){handles[0]?.focus({preventScroll:true});focusArrow=false;}
    const {panel}=surface;
    const mount=drag?.id===selection ? drag.value ?? drag.start : mounts[selection];
    if (gizmoPanel!==panel || gizmoMount!==mount) {
      if (gizmoPanel!==panel) anchor=placementAnchor(panel);
      gizmoPanel=panel; gizmoMount=mount;
      gizmoFrame=placementFrame(panel,anchor,{...DEFAULT_MOUNT,...mounts[selection],...mount},d,body,getLegGuides);
    }
    const origin=screenPoint(gizmoFrame.origin), rect=canvas.getBoundingClientRect();
    const tips=Object.fromEntries(Object.entries(gizmoFrame.tips).map(([k,v])=>[k,screenPoint(v)]));
    const scale=rect.height*camera.zoom/(camera.top-camera.bottom);
    axes=drag?.axes ?? projectedHandles(origin,tips,scale);
    const cross=(tips.x.x-origin.x)*(tips.y.y-origin.y)-(tips.x.y-origin.y)*(tips.y.x-origin.x);
    rotationSign=cross<0 ? -1 : 1;
    ring.setAttribute("aria-valuenow",mount?.rotation ?? mounts[selection]?.rotation ?? 0);
    gizmo.style.left=origin.x-rect.left+"px"; gizmo.style.top=origin.y-rect.top+"px";
    for (const handle of handles) {
      const axis=axes[handle.dataset.axis];
      const angle=axis.angle+(handle.dataset.sign==="-1" ? Math.PI : 0);
      handle.style.setProperty("--angle",angle+"rad");
      handle.dataset.endOn=Boolean(axis.endOn);
    }
  }
  function paintPreview(restore=false) {
    if (!drag) return;
    drag.dirty=false;
    const mount=restore ? drag.start : {...drag.start,...drag.value};
    drag.surface.panel.previewMount(mount);
    drag.surface.update(0,true);
    for(const surface of surfaces.values())surface.details?.updateButtons();
    if (guide?.lines.visible) guide.update();
    queue();
  }
  function finishPlacement(commit) {
    if (!drag) return;
    const {pointer,id,value,start,capture=canvas}=drag;
    const changed=value && Object.entries(value).some(([k,v])=>v!==start[k]);
    if (drag.dirty || !commit && value) paintPreview(!commit);
    drag=null; press=null; canvas.style.cursor="";
    if(capture.hasPointerCapture(pointer)) capture.releasePointerCapture(pointer);
    controls.enabled=true;
    events.placing("");
    if (commit && changed) events.place(id,value);
    queue();
  }
  function cancelPlacement() { finishPlacement(false);endZip(false); }
  function keyboard(e) {
    if(e.key==="Escape" && placementTool==="anchor"){e.preventDefault();events.anchored();return;}
    if(e.key==="Escape" && (drag || zipGesture)) { e.preventDefault();e.stopPropagation();cancelPlacement();return; }
    const handle=e.target.closest("button[data-axis]");
    if(handle && !drag && !gizmo.hidden && (e.key==="Enter" || e.key===" ")) {
      e.preventDefault();e.stopPropagation();handle.click();return;
    }
    if(e.target!==ring || drag || gizmo.hidden) return;
    const rotation=mounts[selection]?.rotation ?? 0, step=e.shiftKey ? 15 : 1;
    const value={ArrowLeft:rotation-step,ArrowDown:rotation-step,ArrowRight:rotation+step,
      ArrowUp:rotation+step,Home:0}[e.key];
    if(value!==undefined) {e.preventDefault();e.stopPropagation();events.place(selection,{rotation:wrappedDegrees(value)});}
  }
  function placeOnBody(e,id=selection,commit=true) {
    if (!skin || !form.visible || !id) return false;
    setRay(e);
    const hit=ray.intersectObject(skin,false)[0], panel=surfaces.get(id)?.panel;
    if (!hit || !panel) return false;
    if(!commit)return true;
    if(id!==selection)events.select(id);
    events.place(id,mountForHit(id,panel,hit,{anchor:placementAnchor(panel).paper}));
    events.anchored();
    return true;
  }
  function mountForHit(id,panel,hit,paperDrop) {
    const region=skin.geometry.attributes.region;
    const arm=[hit.face.a,hit.face.b,hit.face.c].filter(i=>region.getX(i)===1).length>=2;
    return mountAtBodyPoint(panel.piece,{...DEFAULT_MOUNT,...mounts[id]},hit.point,arm,d,body,getLegGuides,hit.normal,paperDrop);
  }
  function releaseGrab() {
    if(!grab) return;
    const pointer=grab.pointer;
    grab=null; press=null; canvas.style.cursor="";
    garment?.releaseGrab();
    if(canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  }
  function handleDown(e) {
    const handle=e.target.closest("button,[data-rotation-ring]");
    if (!handle || !e.isPrimary || e.button!==0 || drag || grab || gizmo.hidden) return;
    press=[e.clientX,e.clientY];
    drag={id:selection,surface:surfaces.get(selection),pointer:e.pointerId,capture:handle,
      start:{...DEFAULT_MOUNT,rotation:0,...mounts[selection]}};
    if(handle===ring) {
      const {x,y}=gizmo.getBoundingClientRect();
      Object.assign(drag,{rotate:true,centre:{x,y},startAngle:Math.atan2(e.clientY-y,e.clientX-x),rotationSign});
    }else Object.assign(drag,{axis:handle.dataset.axis,axes,sign:Number(handle.dataset.sign)});
    controls.enabled=false;
    handle.focus({preventScroll:true}); handle.setPointerCapture(e.pointerId);
  }
  function handleClick(e) {
    // Pointer taps are committed on release. Native keyboard/AT activation sends detail 0.
    const button=e.target.closest("button");
    if (e.detail || !button || gizmo.hidden || drag) return;
    const {axis,sign}=button.dataset, start={...DEFAULT_MOUNT,...mounts[selection]};
    events.place(selection,{[axis]:axisValue(axis,start[axis],Number(sign))});
  }
  function startZip(e){
    if(mode!=="cloth" || !fabric.visible || grabEnabled || !events.canZip())return false;
    for(const [piece,surface] of surfaces)for(const slider of surface.details?.sliders ?? []){
      if(!events.canZip(piece,slider.id) || !surface.mesh.visible || !surface.details.group.visible)continue;
      const handle=slider.runner;
      handle.updateWorldMatrix(true,true);
      // Keep a finger-sized hit area even at whole-garment zoom.
      const center=new Box3().setFromObject(handle,true).getCenter(new Vector3());
      const visible=screenPoint(center);
      const scale=canvas.clientHeight*camera.zoom/(camera.top-camera.bottom);
      if(Math.hypot(visible.x-e.clientX,visible.y-e.clientY)>Math.max(12,scale*1.65))continue;
      setRay(e);
      const direct=ray.intersectObject(handle,true)[0];
      if(!direct && Math.hypot(visible.x-e.clientX,visible.y-e.clientY)>12)continue;
      const nearer=ray.intersectObjects([...surfaces.values()].filter(s=>s.mesh.visible && s.mesh.material.visible)
        .map(s=>s.mesh).concat(form.visible && skin ? [skin] : []),false)[0];
      if(nearer && nearer.distance+1<ray.ray.origin.distanceTo(center))continue;
      const rail=slider.rail().map(({point,fraction})=>({...screenPoint(point),fraction}));
      const current=screenPoint(handle.position);
      const f=events.zipState(piece,slider.id);
      zipGesture={pointer:e.pointerId,piece,key:slider.id,rail,dx:current.x-e.clientX,dy:current.y-e.clientY,
        original:f,value:f,moved:false};
      e.stopImmediatePropagation();controls.enabled=false;
      canvas.style.cursor="grabbing";canvas.setPointerCapture(e.pointerId);
      return true;
    }
    return false;
  }
  function slideZip(e){
    const g=zipGesture;
    if(g.pointer!==e.pointerId || !g.moved && Math.hypot(e.clientX-press[0],e.clientY-press[1])<3)return;
    const value=projectZipper(g.rail,e.clientX+g.dx,e.clientY+g.dy);
    if(value==null || value===g.value)return;
    g.value=value;g.moved=true;
    events.zip(g.piece,g.key,value);
  }
  function endZip(commit){
    const g=zipGesture;
    if(!g)return;
    zipGesture=null;press=null;controls.enabled=true;canvas.style.cursor="";
    if(canvas.hasPointerCapture(g.pointer))canvas.releasePointerCapture(g.pointer);
    if(!commit && g.moved)events.zip(g.piece,g.key,g.original);
    if(commit && !g.moved)events.selectFinish(g.piece,g.key);
  }
  function down(e) {
    if (drag || grab || zipGesture) {e.stopImmediatePropagation(); return;}
    if (!e.isPrimary || e.button!==0) return;
    press=[e.clientX,e.clientY];
    if(startZip(e))return;
    if (running ? !grabEnabled : !placementEnabled || placementTool==="anchor") return;
    const hit=pick(e);
    if (!hit) return;
    const id=hit.object.userData.pieceId, {panel}=surfaces.get(id);
    if (running) {
      if (!garment?.grab?.(id,hit.uv,hit.point)) return;
      const plane=new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()),hit.point);
      grab={pointer:e.pointerId,plane}; canvas.style.cursor="grabbing";
      events.select(id); e.stopImmediatePropagation(); canvas.setPointerCapture(e.pointerId);
      return;
    }
    const detail=events.canSelectFinish() && finishHit(pick(e,true));
    const start={...DEFAULT_MOUNT,rotation:0,...mounts[id]};
    const paper={x:hit.uv.x*12,y:-hit.uv.y*12};
    const screenAt=offset=>screenPoint(createPanelArrangement(panel.piece,{...start,...offset},d,body,getLegGuides).at(paper));
    const centre=screenPoint(hit.object.geometry.boundingSphere.center);
    const xTip=screenAt({x:start.x+.2}), yTip=screenAt({y:start.y+.2}), base=screenAt({});
    const faceSign=(xTip.x-base.x)*(yTip.y-base.y)-(xTip.y-base.y)*(yTip.x-base.x);
    drag={id,detail,pointer:e.pointerId,surface:surfaces.get(id),start,screenAt,centre,rotationSign:faceSign<0 ? -1 : 1,
      startAngle:Math.atan2(e.clientY-centre.y,e.clientX-centre.x),
      nearCentre:Math.hypot(e.clientX-centre.x,e.clientY-centre.y)<12};
    canvas.focus({preventScroll:true});
    if(!detail)events.select(id);
    e.stopImmediatePropagation(); canvas.setPointerCapture(e.pointerId);
  }
  function moved(e) {
    if(zipGesture){slideZip(e);return;}
    if (grab) {
      if (e.pointerId!==grab.pointer) return;
      setRay(e);
      if (ray.ray.intersectPlane(grab.plane,grabTarget)) garment.moveGrab(grabTarget);
      return;
    }
    if (!press) return;
    const dx=e.clientX-press[0], dy=e.clientY-press[1];
    if (Math.hypot(dx,dy)<=4 && !drag?.value) return;
    if (!drag) { if(e.buttons) didOrbit(); return; }
    if (drag.pointer!==e.pointerId) return;
    if(drag.detail){drag.detail=null;events.select(drag.id);}
    if (drag.axis) {
      const {axis,axes,start}=drag, {angle,scale}=axes[axis];
      const delta=(dx*Math.cos(angle)+dy*Math.sin(angle))/scale;
      drag.value={[axis]:axisValue(axis,start[axis],delta)};
      events.placing(placementAxes[axis].name+" "+drag.value[axis].toLocaleString("fr-FR")+" cm");
    } else if (drag.rotate || placementTool==="rotate") {
      const current=Math.atan2(e.clientY-drag.centre.y,e.clientX-drag.centre.x);
      const degrees=drag.start.rotation+drag.rotationSign*(drag.nearCentre ? dx*.6 : (current-drag.startAngle)*180/Math.PI);
      drag.value={rotation:wrappedDegrees(e.shiftKey ? Math.round(degrees/15)*15 : degrees)};
      events.placing(drag.value.rotation.toLocaleString("fr-FR")+"°");
    } else {
      drag.value=followPlacement(drag.screenAt,drag.start,{x:dx,y:dy},drag.value ?? drag.start);
      events.placing("Décalage "+drag.value.x.toLocaleString("fr-FR")+" cm · Descente "+drag.value.y.toLocaleString("fr-FR")+" cm");
    }
    drag.dirty=true; canvas.style.cursor="grabbing"; queue();
  }
  function end(e) {
    if(zipGesture){
      if(e.pointerId===zipGesture.pointer){
        if(e.type==="pointerup")slideZip(e);
        endZip(e.type==="pointerup");
      }
      return;
    }
    if (grab) {if(e.pointerId===grab.pointer) releaseGrab(); return;}
    if (e.type==="lostpointercapture" && !drag) return;
    if (drag) {
      if(drag.pointer===e.pointerId) {
        if(e.type==="pointerup") {
          moved(e);
          if (drag.axis && !drag.value) {
            drag.value={[drag.axis]:axisValue(drag.axis,drag.start[drag.axis],drag.sign)};
          }
        }
        const detail=e.type==="pointerup" && drag.detail;
        finishPlacement(e.type==="pointerup");
        if(detail)events.selectFinish(detail.pieceId,detail.finishId);
      }
      return;
    }
    if (e.type==="pointerup" && press && Math.hypot(e.clientX-press[0],e.clientY-press[1])<=4) {
      if (placementEnabled && placementTool==="anchor") placeOnBody(e);
      else {
        const hit=pick(e,true), detail=finishHit(hit);
        if(detail)events.selectFinish(detail.pieceId,detail.finishId);
        else if(hit)events.select(hit.object.userData.pieceId);
        if (mode==="strain") { reading=hit; readPoint(); }
      }
    }
    press=null;
  }

  function clearGarment(keepCloth=false) {
    settleCollars=null;
    cancelPlacement(); releaseGrab();
    gizmoPanel=null; gizmoFrame=null;
    for (const surface of surfaces.values()) surface.dispose(keepCloth);
    surfaces.clear();
    if (guide) {scene.remove(guide.lines); guide.dispose(); guide=null;}
    if(!keepCloth){garment=null;zipPreview=null;settleZip=0;zipTravel=undefined;}
    reading=null; drag=null; press=null; canvas.style.cursor="";
    readPoint();
    fabric.clear();
  }
  function colorize(project) {
    for (const [id,surface] of surfaces) {
      const paper=surface.paper;
      const roles=pieceMaterials(paper ?? {});
      const piece=pieceFabricProject(project,id,roles.includes("fabric") ? "fabric" : roles[0]);
      const choice=selectedFabric(piece);
      const lining=pieceFabricProject(project,surface.liningId,"lining");
      surface.textile(choice,piece.settings.color || "#62867c",queue,{choice:selectedFabric(lining),color:lining.settings.color},cutId=>{
        const cut=pieceFabricProject(project,cutId,"fabric");
        return {choice:selectedFabric(cut),color:cut.settings.color || "#62867c"};
      });
    }
    queue();
  }
  function fasten(pieces) {
    const travel=JSON.stringify(pieces?.flatMap(p=>(p.finishes??[]).filter(f=>
      (f.type==="zipper" || f.type==="fly") && f.target).map(f=>[p.id,f.id,zipperPosition(f)])));
    if(!running && garment?.draped && zipTravel!==undefined && zipTravel!==travel){
      // Briefly relax just the constraints in a paused fitting. Undoing
      // the slider movement restores the exact original pose and velocity.
      if(zipPreview?.key===travel){
        zipPreview.restore();zipPreview=null;settleZip=0;
        redrawCloth();
      }else{
        zipPreview ??= {key:zipTravel,restore:garment.savePose()};
        settleZip=10;
      }
    }
    zipTravel=travel;
    garment?.fasten(pieces);
    for(const [id,surface] of surfaces){
      surface.details?.fasten(pieces?.find(p=>p.id===id)?.finishes);
      surface.details?.updateButtons();
    }
    queue();
  }
  let highlightedEdge, highlightedSeam, highlightedFinish, explodedPocket=false, projectPieces=[];
  let cleanView=false;
  function highlight(id,edge,seam,finish,exploded=false,clean=cleanView) {
    cleanView=clean;
    if (drag && drag.id!==id) cancelPlacement();
    selection = id;
    highlightedEdge=edge;highlightedSeam=seam;highlightedFinish=finish;explodedPocket=exploded;
    const finishMarks=relatedFinishMarks(projectPieces,finish);
    for (const [piece,surface] of surfaces) {
      const indices=seam ? [seam.a,seam.b].filter(end=>end.pieceId===piece).map(end=>end.edge)
        : edge?.id===piece ? [edge.index] : [];
      if(clean)surface.select(false,[],false,null,true);
      else surface.select(id===piece || indices.length>0,indices,Boolean(seam),finishMarks.get(piece));
      surface.details?.explode(exploded && finish?.pieceId===piece ? finish.finishId : null);
    }
    queue();
  }
  const resizer = new ResizeObserver(resize); resizer.observe(host);
  const observer = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; visibility(); });
  observer.observe(host);
  controls.addEventListener("change", queue);
  canvas.addEventListener("pointerdown",down,true); canvas.addEventListener("pointerup",end);
  canvas.addEventListener("pointercancel",end); canvas.addEventListener("lostpointercapture",end);
  canvas.addEventListener("dblclick",inspectFinish);
  canvas.addEventListener("webglcontextlost",lost);
  canvas.addEventListener("pointermove",moved); canvas.addEventListener("keydown",keyboard);
  pointsLayer.addEventListener("keydown",keyboard);
  gizmo.addEventListener("pointerdown",handleDown); gizmo.addEventListener("pointermove",moved);
  gizmo.addEventListener("pointerup",end); gizmo.addEventListener("pointercancel",end);
  gizmo.addEventListener("lostpointercapture",end); gizmo.addEventListener("click",handleClick);
  gizmo.addEventListener("keydown",keyboard);
  window.addEventListener("blur",cancelPlacement);
  document.addEventListener("visibilitychange",visibility);
  controls.target.set(0,floor+height*.51,0); aim("perspective"); resize();

  return {
    avatar(project) {
      const oldCentre = floor+height*.51;
      d = dimensions(project); body = modelBody(d); floor = mannequinLegLevels(d).floor; height = d.height;
      if (skin) { skin.geometry.dispose(); form.remove(skin); }
      skin = makeAnatomicalMannequin(form, d, {body:skinMaterial}, body);
      skin.receiveShadow=true;
      clearDrop(); pointsLayer.replaceChildren(); bodyPoints=null; charts=null; fork=mannequinLegLevels(d).crotch;
      const outline=paperAvatar(skin.geometry,body.neckBase);
      events.profileOutline(outline && {...outline,mountAt(id,point,face,anchor){
        const panel=surfaces.get(id)?.panel;
        if(!panel || !skin || running || disposed)return null;
        const hit=paperBodyHit(skin,body.neckBase,point,face);
        return hit ? mountForHit(id,panel,hit,{face,anchor:{x:anchor[0],y:anchor[1]}}) : null;
      }});
      collider = avatarCollider(skin.geometry);
      legGuides=null;
      const shift = floor+height*.51-oldCentre;
      controls.target.y += shift; camera.position.y += shift; controls.update();
      floorGrid.position.y = floor-.18;
      shadow.position.y = floor-.12; shadow.scale.set(height*.45,height*.27,1);
      resize();
    },
    pattern(project, draft, poseKey) {
      if (renderer.getContext().isContextLost()) throw new Error("La vue 3D doit être rouverte.");
      // Finishes live on the panels. Rebuild their display without discarding
      // the solver positions and velocities when the sewing is unchanged.
      const keep=Boolean(garment?.draped && poseKey && activePoseKey===poseKey && draft?.pieces?.length);
      activePoseKey=poseKey;
      clearGarment(keep); last = elapsed = 0;
      mounts=project.settings?.customMounts ?? {};
      projectPieces=project.settings?.customPieces ?? [];
      if (!draft?.pieces?.length || !body) { queue(); return; }
      if(keep)garment.replaceFinishes(draft.finishLinks,projectPieces);
      else garment = createStudioCloth(draft, project.settings?.customMounts, dimensions(project), body, collider,
        getLegGuides);
      const faces = garment.panels.reduce((total,panel)=>total+panel.geometry.index.count/3,0);
      const subdivisions = faces < 3500 ? 2 : faces < 14000 ? 1 : 0;
      for (const panel of garment.panels) {
        const surface=fitPanel(panel,collider,subdivisions,draft.pieces.find(piece=>piece.id===panel.id),
          draft.pieces.filter(piece=>piece.finishSource===panel.id));
        surfaces.set(panel.id,surface); fabric.add(surface.mesh); surface.view(mode);
      }
      for(const link of draft.finishLinks ?? []){
        const mate=surfaces.get(link.targetId)?.details;
        if(link.type==="button" && mate)surfaces.get(link.pieceId)?.details?.bindButtonholes(link,mate);
      }
      settleCollars=bindCollarShoulders(surfaces);
      redrawCloth();
      fasten(project.settings.customPieces);
      guide=sewingGuides(garment,surfaces,draft.finishLinks);
      scene.add(guide.lines); guide.lines.visible=guidesVisible && fabric.visible;
      colorize(project);
      highlight(selection,highlightedEdge,highlightedSeam,highlightedFinish,explodedPocket);
      events.sewingDirections(project,garment.sewingGuides ?? []);
    },
    fasten,
    run(value) { if (value){cancelPlacement();zipPreview=null;settleZip=0;} running = value; if(!value) releaseGrab(); last = elapsed = 0; queue(); },
    reset() {
      cancelPlacement(); releaseGrab();
      zipPreview=null;settleZip=0;
      garment?.reset();
      redrawCloth();
      last = elapsed = 0; queue();
    },
    select: highlight, aim, frameBody, frameCloth, colorize, paperPlacement, clearDrop,
    sliding:()=>Boolean(zipGesture),
    isolate(finish){
      const marks=relatedFinishMarks(projectPieces,finish);
      for(const [id,panel] of surfaces)panel.isolate(Boolean(finish),marks.get(id));
      floorGrid.visible=!finish;
      queue();
    },
    rememberView(){
      controls.saveState();
      return ()=>{controls.reset();queue();};
    },
    faceCuff(finish){
      const button=surfaces.get(finish.pieceId)?.details?.pickables.find(o=>
        o.userData.finishId===finish.finishId && o.userData.buttonCap);
      if(!button)return;
      button.updateWorldMatrix(true,false);
      const normal=new Vector3(0,1,0).transformDirection(button.matrixWorld);
      camera.position.copy(controls.target).addScaledVector(normal,330);
      controls.update();
      frameCloth(finish);
    },
    display(next) {
      releaseGrab(); mode=next; reading=null; readPoint();
      for (const surface of surfaces.values()) surface.view(mode);
      settleCollars?.();
      queue();
    },
    hand(enabled) { grabEnabled=enabled; if(!enabled) releaseGrab(); },
    arrangement(enabled, showSeams, tool) {
      if (!enabled || placementTool!==tool) cancelPlacement();
      if(!enabled)clearDrop();
      placementTool=tool; placementEnabled=enabled; guidesVisible=showSeams;
      if (guide) {guide.lines.visible=guidesVisible && fabric.visible; if(guide.lines.visible) guide.update();}
      queue();
    },
    visible(avatar, cloth) {
      form.visible=avatar; fabric.visible=cloth; shadow.visible=avatar;
      if (guide) {guide.lines.visible=guidesVisible && cloth; if(guide.lines.visible) guide.update();}
      queue();
    },
    capture(projectName) {
      draw();
      const output=document.createElement("canvas");
      output.width=canvas.width; output.height=canvas.height;
      const ctx=output.getContext("2d");
      const ground=ctx.createRadialGradient(output.width*.42,output.height*.32,0,
        output.width*.42,output.height*.32,Math.max(output.width,output.height));
      ground.addColorStop(0,"#f7f6f1"); ground.addColorStop(1,"#e3e1d7");
      ctx.fillStyle=ground; ctx.fillRect(0,0,output.width,output.height); ctx.drawImage(canvas,0,0);
      if (mode==="strain" && fabric.visible) {
        const scale=Math.min(1.7,output.width/260), x=12, y=output.height/scale-57, w=166;
        ctx.save(); ctx.scale(scale,scale); ctx.fillStyle="#faf9f2"; ctx.fillRect(x,y,w+16,50);
        ctx.font="11px sans-serif"; ctx.fillStyle="#343c34"; ctx.fillText("Allongement maximal local",x+8,y+13);
        const band=ctx.createLinearGradient(x+8,0,x+8+w,0);
        for(const [v,c] of strainStops) band.addColorStop(v/.20,c);
        ctx.fillStyle=band; ctx.fillRect(x+8,y+20,w,7); ctx.fillStyle="#343c34";
        ctx.fillText("0 %",x+8,y+42); ctx.fillText("10 %",x+8+w*.5-10,y+42); ctx.fillText("≥ 20 %",x+8+w-34,y+42); ctx.restore();
      }
      return new Promise((resolve,reject)=>output.toBlob(blob=>{
        if(!blob) {reject(new Error("La capture de la vue a échoué.")); return;}
        const suffix=fabric.visible ? {cloth:"tissu",wire:"maillage",strain:"allongement",lining:"doublure"}[mode] : "mannequin";
        download(blob,projectName,suffix+".png"); resolve();
      },"image/png"));
    },
    exportObj(project) {
      const contents=garmentObj(surfaces,project?.settings?.customPieces ?? []);
      download(new Blob([contents],{type:"text/plain;charset=utf-8"}),project?.name,"vêtement.obj");
    },
    zoom(factor) {
      camera.zoom = MathUtils.clamp(camera.zoom*factor,controls.minZoom,controls.maxZoom);
      camera.updateProjectionMatrix(); queue();
    },
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); resizer.disconnect();
      document.removeEventListener("visibilitychange",visibility);
      canvas.removeEventListener("webglcontextlost",lost);
      canvas.removeEventListener("pointerdown",down,true); canvas.removeEventListener("pointerup",end);
      canvas.removeEventListener("pointercancel",end); canvas.removeEventListener("lostpointercapture",end);
      canvas.removeEventListener("dblclick",inspectFinish);
      canvas.removeEventListener("pointermove",moved); canvas.removeEventListener("keydown",keyboard);
      pointsLayer.removeEventListener("keydown",keyboard); pointsLayer.replaceChildren();
      window.removeEventListener("blur",cancelPlacement);
      gizmo.removeEventListener("pointerdown",handleDown); gizmo.removeEventListener("pointermove",moved);
      gizmo.removeEventListener("pointerup",end); gizmo.removeEventListener("pointercancel",end);
      gizmo.removeEventListener("lostpointercapture",end); gizmo.removeEventListener("click",handleClick);
      gizmo.removeEventListener("keydown",keyboard);
      controls.removeEventListener("change",queue); controls.dispose(); clearGarment();
      skin?.geometry.dispose(); skinMaterial.dispose();
      shadow.geometry.dispose(); shadow.material.map.dispose(); shadow.material.dispose();
      floorGrid.geometry.dispose(); floorGrid.material.dispose(); key.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
}

export function StudioScene({project, draft, poseKey, editingFinish=false, running, resetKey, selectedPieceId, selectedEdge, selectedSeam, selectedFinish, onSelectPiece, onSelectFinish, onEditFinish, onMoveZipper, onError,
  placementEnabled=false, onPlacePiece, showSeams=false, captureRef, exportObjRef, paperDropRef, onProfileOutline, onSewingDirections, avatarOnly=false, fittingEnabled=false}) {
  const host = useRef(null), viewport = useRef(null), callbacks = useRef({}), activeAvatar = useRef(null);
  const pendingFrame=useRef(null), framedEditor=useRef(null), touched=useRef(null);
  const [rowView,setRowView]=useState("auto");
  const frameKey=selectedFinish ? selectedFinish.pieceId+":"+selectedFinish.finishId : null;
  const detail=project?.settings?.customPieces?.find(p=>p.id===selectedFinish?.pieceId)
    ?.finishes?.find(f=>f.id===selectedFinish.finishId);
  const isZip=["zipper","fly"].includes(detail?.type);
  const isRow=["button","buttonhole"].includes(detail?.type) && detail.count>1;
  function frameGarment(index=rowView){
    pendingFrame.current=viewport.current?.frameCloth(selectedFinish,null,index) ? null : frameKey;
  }
  const [error,setError] = useState(""), [attempt,retry] = useState(0), [angle,setAngle] = useState("perspective");
  const [mode,setMode]=useState("cloth"), [reading,setReading]=useState(null), [captureError,setCaptureError]=useState("");
  const [avatarVisible,setAvatarVisible]=useState(true);
  const [solo,setSolo]=useState(null);
  const isolated=Boolean(solo && solo===frameKey && editingFinish && mode==="cloth" && detail && detail.type!=="lining" && !avatarOnly);
  useEffect(()=>{if(!isolated)setSolo(null);},[isolated]);
  const [exploded,setExploded]=useState(false);
  const pocketSelected=project?.settings?.customPieces?.some(p=>p.id===selectedFinish?.pieceId &&
    p.finishes?.some(f=>f.id===selectedFinish.finishId && f.type==="pocket"));
  useEffect(()=>setExploded(false),[selectedFinish?.pieceId,selectedFinish?.finishId]);
  const [hand,setHand]=useState(false);
  const [placementTool,setPlacementTool]=useState("move"), [placementReadout,setPlacementReadout]=useState("");
  const [dropHint,setDropHint]=useState("");
  useEffect(()=>{
    if(!paperDropRef)return;
    paperDropRef.current=(e,id,commit=false)=>{
      const rect=host.current?.getBoundingClientRect();
      const inside=e && rect?.width && e.clientX>=rect.left && e.clientX<=rect.right && e.clientY>=rect.top && e.clientY<=rect.bottom;
      if(!inside || running){viewport.current?.clearDrop();setDropHint("");return false;}
      const target=viewport.current?.paperPlacement(e,id,commit);
      setDropHint(commit ? "" : target ? "Déposer sur "+target : "Vise un point bleu ou la surface du mannequin.");
      return true;
    };
    return ()=>{paperDropRef.current=null;};
  },[paperDropRef,running]);
  const avatarKey = JSON.stringify([project?.profile,project?.measures]);
  const closuresKey=JSON.stringify(project?.settings?.customPieces?.flatMap(p=>(p.finishes??[]).filter(f=>f.target || f.type==="fly").map(f=>[p.id,f.id,f.closed,f.buttonStates,f.zipPosition])));
  const hasLining=draft?.pieces?.some(p=>p.material==="lining" || p.materialCuts?.some(c=>c.material==="lining") || p.finishMarks?.some(m=>m.type==="lining"));
  const placementKey = JSON.stringify([project?.settings?.customMounts,project?.settings?.clothPhysics]);
  callbacks.current = {onSelectPiece, onSelectFinish, onEditFinish, onMoveZipper, editingFinish, selectedFinish, onError, onPlacePiece, onProfileOutline, onSewingDirections, project};
  function report(message) { setError(message); callbacks.current.onError?.(message); }
  async function capture() {
    try {setCaptureError(""); await viewport.current?.capture(callbacks.current.project?.name);}
    catch(e) {setCaptureError(e.message || "Impossible d’enregistrer la vue.");}
  }

  useEffect(() => {
    try {
      viewport.current = makeViewport(host.current,{
        select: id => callbacks.current.onSelectPiece?.(id),
        canSelectFinish:()=>Boolean(callbacks.current.onSelectFinish),
        canZip:(piece,key)=>{
          const {onMoveZipper,editingFinish,selectedFinish}=callbacks.current;
          return !!onMoveZipper && (!piece || !editingFinish || piece===selectedFinish?.pieceId && key===selectedFinish?.finishId);
        },
        zipState:(piece,key)=>zipperPosition(callbacks.current.project.settings.customPieces.find(p=>p.id===piece)?.finishes?.find(f=>f.id===key)),
        zip:(piece,key,v)=>callbacks.current.onMoveZipper?.(piece,key,v),
        selectFinish:(piece,id)=>callbacks.current.onSelectFinish?.(piece,id),
        editFinish:(piece,id)=>{
          touched.current=piece+":"+id;
          callbacks.current.onEditFinish?.(piece,id);
        },
        profileOutline: shape=>callbacks.current.onProfileOutline?.(shape),
        place: (id,mount) => callbacks.current.onPlacePiece?.(id,mount),
        placing:setPlacementReadout, anchored:()=>setPlacementTool("move"),
        sewingDirections: (project,guides)=>callbacks.current.onSewingDirections?.(project,guides),
        reading: value => setReading(value==null ? null : Math.round(value*1000)/10),
        error: report, orbit: () => setAngle("free"),
      });
      setError(""); callbacks.current.onError?.(""); setAngle("perspective");
    } catch {
      report("La vue 3D nécessite WebGL. Active l’accélération graphique pour afficher le mannequin.");
    }
    return () => { viewport.current?.dispose(); viewport.current = null; activeAvatar.current = null; };
  },[attempt]);
  useEffect(() => {
    if (!viewport.current || !project) return;
    try {
      if (activeAvatar.current !== avatarKey) {
        viewport.current.avatar(project);
        activeAvatar.current = avatarKey;
      }
      viewport.current.pattern(project,draft,poseKey);
      report("");
    }
    catch (e) { report(e.message || "Les pièces n’ont pas pu être placées."); }
  },[avatarKey,draft,placementKey,poseKey,attempt]);
  useEffect(() => {viewport.current?.colorize(project);},[project?.settings?.color,project?.settings?.fabric,project?.settings?.fabricZones,project?.settings?.materialFabrics,project?.settings?.pieceFabrics,attempt]);
  useEffect(()=>{viewport.current?.fasten(project?.settings?.customPieces);},[closuresKey,attempt]);
  useEffect(()=>{
    if(editingFinish && isZip && rowView==="runner" && !viewport.current?.sliding())frameGarment("runner");
  },[closuresKey]);
  useEffect(()=>{if(mode==="lining" && !hasLining)setMode("cloth");},[hasLining,mode]);
  const showExploded=Boolean(exploded && pocketSelected && mode==="cloth" && !avatarOnly);
  useEffect(() => {viewport.current?.select(selectedPieceId,selectedEdge,selectedSeam,selectedFinish,showExploded,editingFinish || fittingEnabled);},
    [selectedPieceId,selectedEdge,selectedSeam,selectedFinish,showExploded,editingFinish,fittingEnabled,attempt]);
  // Restore the working camera before framing another finish.
  useEffect(()=>{
    const view=viewport.current;
    if(!isolated || !view)return;
    const restore=view.rememberView(), previousAngle=angle;
    if(detail.type==="cuff" && detail.style==="buttoned"){
      view.faceCuff(selectedFinish);setAngle("free");
    }else frameGarment();
    return ()=>{
      if(view===viewport.current){restore();setAngle(previousAngle);}
    };
  },[isolated,frameKey,attempt]);
  // Reframe once on entry, never on each parameter change or while
  // dragging the paper control points. Keep the exact button picked in 3D.
  useEffect(()=>{
    if(!editingFinish){framedEditor.current=null;setRowView("auto");return;}
    if(!frameKey || !detail || !draft?.pieces?.length)return;
    const id=frameKey+"/"+detail.type;
    if(framedEditor.current===id)return;
    framedEditor.current=id;
    setRowView("auto");
    if(touched.current!==frameKey)frameGarment("auto");
    touched.current=null;
  },[editingFinish,frameKey,detail?.type,draft,attempt]);
  useEffect(()=>{
    if(!pendingFrame.current)return;
    if(pendingFrame.current!==frameKey)pendingFrame.current=null;
    else if(draft?.pieces?.length)frameGarment();
  },[draft,frameKey,attempt]);
  useEffect(() => { viewport.current?.run(running); },[running,attempt]);
  useEffect(() => { viewport.current?.reset(); },[resetKey,attempt]);
  useEffect(() => { viewport.current?.display(mode); },[mode,attempt]);
  const canPlace=Boolean(placementEnabled && onPlacePiece && !running);
  useEffect(() => {viewport.current?.arrangement(canPlace,!editingFinish && (showSeams || canPlace),placementTool);},[canPlace,placementTool,showSeams,editingFinish,attempt]);
  useEffect(() => {viewport.current?.visible(avatarOnly || (avatarVisible && !isolated),!avatarOnly);},[avatarOnly,avatarVisible,isolated,attempt]);
  useEffect(()=>{viewport.current?.isolate(isolated ? selectedFinish : null);},[isolated,selectedFinish,draft,mode,attempt]);
  const selectedName=project?.settings?.customPieces?.find(p=>p.id===selectedPieceId)?.name;
  const selectedMount={...DEFAULT_MOUNT,...project?.settings?.customMounts?.[selectedPieceId]};
  const canGrab=fittingEnabled && running && hand;
  useEffect(() => {viewport.current?.hand(canGrab);},[canGrab,attempt]);
  useEffect(() => {
    if (!captureRef) return;
    captureRef.current=viewport.current && !error ? capture : null;
    return () => {captureRef.current=null;};
  },[captureRef,attempt,error]);
  useEffect(() => {
    if (!exportObjRef) return;
    exportObjRef.current=viewport.current && !error ? ()=>viewport.current.exportObj(callbacks.current.project) : null;
    return () => {exportObjRef.current=null;};
  },[exportObjRef,attempt,error]);

  return <div className="studio-scene" data-placement={canPlace || canGrab} data-placement-tool={canPlace ? placementTool : undefined}>
    <div className="studio-scene-host" ref={host}/>
    <div className="studio-body-points" role="group" aria-label="Points de placement sur le mannequin" hidden/>
    {dropHint && <div className="studio-drop-target" role="status">{dropHint}</div>}
    <div className="studio-placement-gizmo" role="group" aria-label="Déplacer et pivoter la pièce" hidden>
      <svg className="studio-placement-ring" viewBox="0 0 160 160" aria-label="Rotation de la pièce">
        <circle className="studio-ring-line" cx="80" cy="80" r="68" aria-hidden="true"/>
        <circle data-rotation-ring="" cx="80" cy="80" r="68" tabIndex="0" role="slider"
          aria-label="Rotation de la pièce en degrés" aria-valuemin="-180" aria-valuemax="180" aria-valuenow="0">
          <title>Pivoter la pièce · Maj pour un pas de 15°</title>
        </circle>
      </svg>
      {Object.entries(placementAxes).flatMap(([axis,{actions}])=>actions.map((label,i)=>
        <button key={axis+i} data-axis={axis} data-sign={i ? 1 : -1} type="button" aria-label={label} title={label}>
          <svg aria-hidden="true" viewBox="0 0 22 22"><path d="M3 6 L18 11 L3 16 L6 11 Z"/></svg>
          <span aria-hidden="true">{i ? "+" : "−"}</span>
        </button>))}
    </div>
    {error ? <div className="studio-scene-error" role="alert">
      <span>{error}</span><button type="button" onClick={()=>retry(n=>n+1)}>Réessayer la 3D</button>
    </div> : <>
    <div className="studio-scene-display">
      {!avatarOnly && <select aria-label="Affichage du vêtement" value={mode} onChange={event=>setMode(event.target.value)}>
        <option value="cloth">Tissu</option>{hasLining && <option value="lining">Doublure seule</option>}<option value="wire">Maillage</option><option value="strain">Allongement</option>
      </select>}
      {!avatarOnly && !isolated && <button type="button" onClick={()=>setAvatarVisible(v=>!v)} aria-pressed={avatarVisible}
        title={avatarVisible ? "Masquer le mannequin" : "Afficher le mannequin"} aria-label="Afficher le mannequin"><UserRound size={16}/></button>}
      {fittingEnabled && <button type="button" disabled={!running} aria-pressed={canGrab} onClick={()=>setHand(value=>!value)}
        title={running ? "Saisir et tirer le tissu" : "Lancer la simulation pour saisir le tissu"} aria-label="Saisir le tissu"><Hand size={16}/></button>}
      <button type="button" onClick={capture} title="Télécharger la vue en PNG" aria-label="Télécharger la vue en PNG"><Camera size={16}/></button>
      {selectedFinish && onEditFinish && !avatarOnly && <button type="button" aria-label="Modifier la finition en 3D"
        title="Cadrer et modifier la finition" onClick={()=>{frameGarment();onEditFinish(selectedFinish.pieceId,selectedFinish.finishId);}}>
        <Pencil size={16}/>
      </button>}
      {editingFinish && detail && detail.type!=="lining" && mode==="cloth" && !avatarOnly &&
        <button className="studio-pocket-explode" type="button" title="Isoler la finition" aria-pressed={Boolean(isolated)}
          onClick={()=>setSolo(isolated ? null : frameKey)}><Layers size={15}/>{isolated ? "Tout afficher" : "Isoler"}</button>}
      {editingFinish && isZip && !avatarOnly && mode==="cloth" && <select aria-label="Cadrage du zip"
        value={rowView} onChange={e=>{setRowView(e.target.value);frameGarment(e.target.value);}}>
        <option value="auto">Zip entier</option><option value="runner">Curseur</option><option value="base">Base du zip</option>
      </select>}
      {editingFinish && isRow && !avatarOnly && <select aria-label="Cadrage de la rangée"
        value={rowView} onChange={e=>{setRowView(e.target.value);frameGarment(e.target.value);}}>
        <option value="auto">Détail</option><option value="all">Rangée entière</option>
        {Array.from({length:detail.count},(_,i)=><option key={i} value={i}>
          {detail.type==="button" ? "Bouton" : "Fente"} {i+1}
        </option>)}
      </select>}
      {pocketSelected && !avatarOnly && mode==="cloth" && <button type="button" className="studio-pocket-explode"
        aria-pressed={showExploded} title="Écarter la poche pour voir ses coutures de montage"
        onClick={()=>setExploded(value=>!value)}><Layers size={15}/>Vue éclatée</button>}
    </div>
    {!avatarOnly && mode==="strain" && <div className="studio-strain-legend" aria-label="Allongement dans la direction la plus étirée, par rapport au patron à plat.">
      <strong>Allongement maximal local</strong>
      <div className="studio-strain-band"/>
      <div className="studio-strain-labels"><span>0 %</span><span>10 %</span><span>≥ 20 %</span></div>
      <small>{reading===null ? "Toucher le tissu pour mesurer" : "Point mesuré · "+reading.toLocaleString("fr-FR")+" %"}</small>
    </div>}
    {captureError && <p className="studio-scene-notice" role="status">{captureError}</p>}
    {canPlace && draft?.pieces?.length>0 && <>
      <div className="studio-placement-tools" role="group" aria-label="Placement sur le mannequin">
        {[[Move,"move","Déplacer"],[RotateCw,"rotate","Pivoter"],[Crosshair,"anchor","Poser sur le corps"]].map(([Icon,id,label])=>
          <button type="button" key={id} title={label} aria-label={label} aria-pressed={placementTool===id} onClick={()=>{
            if (id==="anchor") setAvatarVisible(true);
            setPlacementTool(id);
          }}><Icon size={16}/><span>{label}</span></button>)}
        <button type="button" aria-label="Pièce à plat" title="Déplacer la pièce à plat dans l’espace"
          aria-pressed={!!selectedMount.flatAt} onClick={()=>{
            const {x,y,ease,flatAt}=selectedMount;
            onPlacePiece(selectedPieceId,{flatAt:flatAt ? null : {x,y,ease}});
            setPlacementTool("move");
          }}><Layers size={16}/><span>Pièce à plat</span></button>
      </div>
      {!dropHint && <span className="studio-drag-hint">{placementReadout || (placementTool==="anchor"
        ? "Choisis un point bleu pour placer "+(selectedName ? "« "+selectedName+" »." : "la pièce.")+" Tourne le mannequin pour accéder au dos."
        : placementTool==="rotate" ? "Fais glisser l’anneau ou le bord de la pièce. Maj règle l’angle par pas de 15°."
        : "Glisse une flèche pour déplacer la pièce, ou l’anneau pour la pivoter.")}</span>}
    </>}
    <div className="studio-scene-controls">
      <select aria-label="Angle de vue du mannequin" value={angle} onChange={e=>{
        const next = e.target.value; setAngle(next); viewport.current?.aim(next);
      }}>
        {angle==="free" && <option value="free">Vue libre</option>}
        <option value="perspective">Perspective</option><option value="front">Devant</option>
        <option value="back">Dos</option><option value="side">Profil gauche</option><option value="otherSide">Profil droit</option>
      </select>
      <div>
        <button type="button" title="Dézoomer" aria-label="Dézoomer le mannequin" onClick={()=>viewport.current?.zoom(1/1.2)}><Minus size={16}/></button>
        <button type="button" title="Zoomer" aria-label="Zoomer sur le mannequin" onClick={()=>viewport.current?.zoom(1.2)}><Plus size={16}/></button>
        <button type="button" title="Cadrer le mannequin entier" aria-label="Cadrer le mannequin entier" onClick={()=>viewport.current?.frameBody()}><Focus size={16}/></button>
        {!avatarOnly && <button type="button" title={selectedFinish ? "Cadrer la finition en 3D" : "Cadrer le vêtement"}
          aria-label={selectedFinish ? "Cadrer la finition en 3D" : "Cadrer le vêtement"} disabled={!frameKey && !draft?.pieces?.length}
          onClick={()=>frameGarment()}><Scan size={16}/></button>}
      </div>
    </div></>}
  </div>;
}
