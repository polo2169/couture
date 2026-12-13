import { Vector3 } from "three";
import { paperSampler } from "./studio-paper-anchor.js";
import { buttonFastened, zipperPosition } from "./studio-closure-state.js";
import { placketContacts, placketStays, separatePlackets } from "./studio-placket-contact.js";

// A button joins two points on the cloth. A zipper joins a succession of such points along its two tapes.
export function garmentFasteners(panels, links = [], initial) {
  const sources=new Map(panels.map(p=>[p.id,p])), samplers=new Map(), fasteners=[];
  const normal=new Vector3(), origin=new Vector3(), tangent=new Vector3();
  function buttonNormal(positions,nodes){
    origin.fromArray(positions,nodes[0]);
    tangent.fromArray(positions,nodes[1]).sub(origin);
    return normal.fromArray(positions,nodes[2]).sub(origin).cross(tangent).normalize();
  }
  function sampler(panel) {
    if (!samplers.has(panel)) samplers.set(panel,paperSampler(panel.geometry));
    return samplers.get(panel);
  }
  for(const link of links) {
    const a=sources.get(link.pieceId), b=sources.get(link.targetId);
    if (!a || !b || !link.points.length || link.points.length!==link.targetPoints.length) continue;
    const stays=link.type==="button" || link.tapePoints ?
      [...placketStays(a,link.points,initial,link.tapePoints),...placketStays(b,link.targetPoints,initial,link.targetTapePoints)] : [];
    const constraints=[];
    function pin(i,from,to) {
      const first=sampler(a)(from), second=sampler(b)(to);
      if(!first || !second)return;
      const nodes=first.ids.map(j=>a.offset+3*j).concat(second.ids.map(j=>b.offset+3*j));
      const weights=first.weights.concat(second.weights.map(w=>-w));
      const norm=weights.reduce((sum,w)=>sum+w*w,0);
      let thickness=0;
      if(link.type==="button" && initial){
        const gap=new Vector3();
        for(let j=0;j<nodes.length;j++)gap.addScaledVector(origin.fromArray(initial,nodes[j]),weights[j]);
        // A button lying directly under its bound hole retains the thickness
        // of that placket as the local surface turns during the simulation.
        if(gap.lengthSq()<.25**2)thickness=gap.dot(buttonNormal(initial,nodes));
      }
      return {index:i,nodes,weights,inv:1/norm,thickness,slider:link.type==="zipper"};
    }
    for(let i=0;i<link.points.length;i++) {
      const pair=pin(i,link.points[i],link.targetPoints[i]);
      if(!pair)continue;
      if(link.type==="zipper" && initial && link.tapePoints?.[i] && link.targetTapePoints?.[i]){
        // Project the opening direction from both inside tape edges in the
        // arranged pose. A front, a diagonal zip and a back open differently.
        const left=sampler(a)(link.tapePoints[i]), right=sampler(b)(link.targetTapePoints[i]);
        const axis=new Vector3();
        for(let k=0;k<3;k++){
          axis.addScaledVector(origin.fromArray(initial,a.offset+left.ids[k]*3),left.weights[k]);
          axis.addScaledVector(origin.fromArray(initial,b.offset+right.ids[k]*3),-right.weights[k]);
        }
        for(let k=0;k<6;k++)axis.addScaledVector(origin.fromArray(initial,pair.nodes[k]),-pair.weights[k]);
        if(axis.lengthSq()>.001)pair.outward=axis.normalize();
      }
      constraints.push(pair);
    }
    // Permanent stitches below a short zipper are independent of slider travel.
    const sewn=(link.sewnPoints ?? []).map((p,i)=>pin(i,p,link.targetSewnPoints[i])).filter(Boolean);
    fasteners.push({link,stays,constraints,pin,sewn,contacts:placketContacts(a,b,link,sampler,initial)});
  }
  let active=[], activeContacts=[],activeStays=[],opened=[];
  function configure(pieces) {
    activeContacts=[];activeStays=[];opened=[];
    active=fasteners.flatMap(({link,stays,constraints,contacts,pin,sewn})=>{
      const state=pieces?.find(p=>p.id===link.pieceId)?.finishes?.find(f=>f.id===link.id) ?? link;
      if(link.type==="button"){
        activeContacts.push(...contacts.filter(c=>buttonFastened(state,c.button)));
        const closed=constraints.filter(c=>buttonFastened(state,c.index));
        if(closed.length)activeStays.push(...stays);
        return closed;
      }
      activeStays.push(...stays);
      const fraction=zipperPosition(state);
      const free=fraction===0 && (state.separable ?? link.separable)!==false;
      const end=(1-fraction)*(link.points.length-1);
      if(link.type==="zipper" && end>0){
        const [a,b]=link.points;
        const pitch=Math.hypot(a[0]-b[0],a[1]-b[1]);
        for(const c of constraints){
          if(!c.outward || c.index>=end && !free)continue;
          const run=(end-c.index)*pitch;
          // Clear the teeth above the slider, then let the two tapes
          // diverge gently. There is no attraction across the open part.
          const gap=Math.min(8,(link.chainWidth ?? .5)*Math.min(1,run)+run*.23+(free ? 1 : 0));
          opened.push({pair:c,gap});
        }
      }
      if(free)return sewn;
      const locked=constraints.filter(c=>c.index>=end-1e-8);
      // The slider is itself a moving constraint between consecutive
      // teeth. A fixed bottom stop remains engaged even at zero travel.
      if(link.points.length>2 && Math.abs(end-Math.round(end))>1e-8){
        const lo=Math.floor(end);
        const at=path=>path[lo].map((v,k)=>v+(path[lo+1][k]-v)*(end-lo));
        const slider=pin(end,at(link.points),at(link.targetPoints));
        if(slider)locked.push(slider);
      }
      return locked.concat(sewn);
    });
  }
  configure();
  return {configure,reset(){for(const {stays} of fasteners)for(const stay of stays)stay.reset();},get closed(){return active.length>0;},constrain(positions,support){
    for(const stay of activeStays)stay.constrain(positions);
    separatePlackets(positions,activeContacts);
    for(const {pair:{nodes,weights,inv,outward},gap} of opened){
      let current=0;
      for(let j=0;j<6;j++)current+=weights[j]*origin.fromArray(positions,nodes[j]).dot(outward);
      const push=Math.min(.21,(gap-current)*inv*.22);
      if(push<=0)continue;
      for(let j=0;j<6;j++){
        const k=nodes[j], strength=push*weights[j];
        // Release the mannequin's static friction at the moving tape;
        // the normal contact constraint still prevents penetration.
        if(support && Math.abs(strength)>.003)support[k+1]=0;
        positions[k]+=strength*outward.x;
        positions[k+1]+=strength*outward.y;
        positions[k+2]+=strength*outward.z;
      }
    }
    for(const {nodes,weights,inv,thickness,slider} of active){
      if(thickness)buttonNormal(positions,nodes);
      for(let d=0;d<3;d++) {
        let gap=thickness ? -thickness*normal.getComponent(d) : 0;
        for(let j=0;j<nodes.length;j++) gap+=positions[nodes[j]+d]*weights[j];
        const correction=Math.max(-1.5,Math.min(1.5,.85*gap*inv));
        for(let j=0;j<nodes.length;j++) {
          const push=weights[j]*correction;
          if(support && slider && Math.abs(push)>.01)support[nodes[j]+1]=0;
          positions[nodes[j]+d]-=push;
        }
      }
    }
  }};
}
