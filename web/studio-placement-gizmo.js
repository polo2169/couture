import { Vector3 } from "three";
import { createPanelArrangement } from "./studio-arrangement.js";

export const placementAxes = {
  x: {name:"Décalage latéral", limits:[-150,150], actions:["Décaler de −1 cm","Décaler de +1 cm"]},
  y: {name:"Descente", limits:[-150,150], actions:["Remonter de 1 cm","Descendre de 1 cm"]},
  ease: {name:"Écart au corps", limits:[0,30], actions:["Rapprocher du corps de 1 cm","Éloigner du corps de 1 cm"]},
};

export function axisValue(key,start,delta) {
  const [min,max]=placementAxes[key].limits;
  return Math.round(10*Math.max(min,Math.min(max,start+delta)))/10;
}

// Follow a real mesh vertex near the paper centre, including on concave pieces.
export function placementAnchor(panel) {
  const {uv}=panel.geometry.attributes, {seam}=panel.piece;
  const xs=seam.map(p=>p[0]), ys=seam.map(p=>p[1]);
  const x=(Math.min(...xs)+Math.max(...xs))/2, y=(Math.min(...ys)+Math.max(...ys))/2;
  let index=0, best=Infinity;
  for (let i=0;i<uv.count;i++) {
    const distance=(12*uv.getX(i)-x)**2+(-12*uv.getY(i)-y)**2;
    if (distance<best) { best=distance; index=i; }
  }
  return {index,paper:{x:12*uv.getX(index),y:-12*uv.getY(index)}};
}

export function placementFrame(panel,anchor,mount,d,body,legs) {
  const at=patch=>createPanelArrangement(panel.piece,{...mount,...patch},d,body,legs).at(anchor.paper);
  const reference=at({}), origin=new Vector3().fromBufferAttribute(panel.geometry.attributes.position,anchor.index);
  const tips={};
  for (const key of Object.keys(placementAxes)) {
    const derivative=at({[key]:mount[key]+.25}).sub(reference).multiplyScalar(4);
    tips[key]=origin.clone().add(derivative);
  }
  return {origin,tips};
}

const halfTurn=angle=>(angle%Math.PI+Math.PI)%Math.PI;
const clearance=Math.cos(38*Math.PI/180);

// An end-on axis has no usable projected arrow. Give its +/− handles the
// empty sector between the visible axes and use the viewport's cm scale.
export function projectedHandles(origin,tips,pixelsPerCm) {
  const handles={}, visible=[], deferred=[];
  const candidates=Object.entries(tips).map(([key,point])=>{
    const dx=point.x-origin.x,dy=point.y-origin.y;
    return {key,angle:Math.atan2(dy,dx),scale:Math.hypot(dx,dy)};
  }).sort((a,b)=>b.scale-a.scale);
  for (const h of candidates) {
    if (h.scale<.28*pixelsPerCm || visible.some(a=>Math.abs(Math.cos(a-h.angle))>clearance)) deferred.push(h);
    else { handles[h.key]=h; visible.push(h.angle); }
  }
  for (const h of deferred) {
    const angles=visible.map(halfTurn).sort((a,b)=>a-b);
    let angle=Math.PI/4, gap=0;
    for (let i=0;i<angles.length;i++) {
      const end=angles[i+1] ?? angles[0]+Math.PI;
      if (end-angles[i]>gap+.001) { gap=end-angles[i]; angle=angles[i]+gap/2; }
    }
    angle=halfTurn(angle);
    // Keep + on the same side as its real projection while that is discernible.
    if (h.scale>.1*pixelsPerCm && Math.cos(h.angle-angle)<0) angle+=Math.PI;
    handles[h.key]={...h,angle,scale:pixelsPerCm,endOn:true};
    visible.push(angle);
  }
  return handles;
}
