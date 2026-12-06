import { MathUtils, Vector3 } from "three";
import { mannequinLegLevels } from "./mannequin-measurements.js";
import { createPanelArrangement } from "./studio-arrangement.js";

function nearestLevel(levels,y) {
  return Object.keys(levels).reduce((a,b)=>Math.abs(levels[a]-y)<=Math.abs(levels[b]-y) ? a : b);
}

export function mountAtBodyPoint(piece, current, target, arm, d, body, getLegGuides, skinNormal, paperDrop) {
  const {crotch,knee,ankle}=mannequinLegLevels(d);
  const side=target.x>=0 ? "left" : "right";
  const zone=arm ? side+"Arm" : target.y<crotch ? side+"Leg" : "torso";
  const leg=zone.endsWith("Leg");
  const levels=leg ? {waist:0,hip:-d.hipDepth,crotch,knee,ankle} :
    {shoulder:body.neckBase,chest:body.sections.find(r=>r.key==="chest").y,waist:0,hip:-d.hipDepth};
  const xs=piece.seam.map(p=>p[0]), ys=piece.seam.map(p=>p[1]);
  const top=Math.min(...ys);
  const anchor=paperDrop?.anchor ?? {x:(Math.min(...xs)+Math.max(...xs))/2, y:(top+Math.max(...ys))/2};
  const level=arm ? "shoulder" : nearestLevel(levels,target.y+anchor.y-top);
  let best, cost=Infinity;
  // The chosen face is the side the user actually touched. Translating a remote face
  // all the way around a cylinder can otherwise fit the same screen point.
  const radial=zone==="torso" ? target : skinNormal;
  const direction=paperDrop?.face ?? (radial && Math.hypot(radial.x,radial.z)>.15 ?
    (Math.abs(radial.x)>Math.abs(radial.z) ? radial.x>0 ? "left" : "right" : radial.z>0 ? "front" : "back") : null);
  for (const face of direction ? [direction] : ["front","left","back","right"]) {
    const mount={...current,flatAt:null,surfaceDepth:null,zone,level,face,x:0,y:0};
    const at=(x,y)=>createPanelArrangement(piece,{...mount,x,y},d,body,getLegGuides).at(anchor);
    const displacement=new Vector3();
    for (let n=0;n<10;n++) {
      const centre=at(mount.x,mount.y);
      const u=at(mount.x+.25,mount.y).sub(centre).multiplyScalar(4);
      const v=at(mount.x,mount.y+.25).sub(centre).multiplyScalar(4);
      displacement.subVectors(target,centre);
      // Orthographic paper fixes X and height. Depth comes from the chosen
      // face of the form and the panel's clearance, even when the camera orbits.
      if(paperDrop){u.z=0;v.z=0;displacement.z=0;}
      const a=u.dot(u), b=u.dot(v), c=v.dot(v), du=displacement.dot(u), dv=displacement.dot(v);
      const det=a*c-b*b;
      if(det<1e-5) break;
      const dx=(c*du-b*dv)/det, dy=(a*dv-b*du)/det;
      if(Math.hypot(dx,dy)<.04) break;
      const scale=Math.min(1,12/Math.max(1,Math.hypot(dx,dy)));
      mount.x=MathUtils.clamp(mount.x+scale*dx,-150,150);
      mount.y=MathUtils.clamp(mount.y+scale*dy,-150,150);
    }
    const distance=at(mount.x,mount.y).distanceToSquared(target);
    const score=distance+.016*mount.x**2+.0001*mount.y**2;
    if(score<cost) {cost=score;best=mount;}
  }
  const result={zone,level,face:best.face,x:Math.round(best.x*10)/10,y:Math.round(best.y*10)/10,...(current.flatAt ? {flatAt:null} : {})};
  if(paperDrop){
    const fitted=createPanelArrangement(piece,{...best,...result},d,body,getLegGuides).at(anchor);
    const outward=best.face==="back" ? -1 : 1;
    // Register the third coordinate against the actual triangle instead of
    // leaving a small pocket suspended on the torso's arrangement cylinder.
    const clearance=.6+(current.ease ?? 1);
    result.surfaceDepth=Math.round(10*MathUtils.clamp((target.z-fitted.z)*outward+clearance,-60,60))/10;
  }else if(current.surfaceDepth!=null)result.surfaceDepth=null;
  return result;
}
