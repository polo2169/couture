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
    const stays=link.type==="button" ?
      [...placketStays(a,link.points,initial),...placketStays(b,link.targetPoints,initial)] : [];
    const constraints=[];
    for(let i=0;i<link.points.length;i++) {
      const first=sampler(a)(link.points[i]), second=sampler(b)(link.targetPoints[i]);
      if(!first || !second) continue;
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
      constraints.push({index:i,nodes,weights,inv:1/norm,thickness});
    }
    fasteners.push({link,stays,constraints,contacts:placketContacts(a,b,link,sampler,initial)});
  }
  let active=[], activeContacts=[],activeStays=[];
  function configure(pieces) {
    activeContacts=[];activeStays=[];
    active=fasteners.flatMap(({link,stays,constraints,contacts})=>{
      const state=pieces?.find(p=>p.id===link.pieceId)?.finishes?.find(f=>f.id===link.id) ?? link;
      if(link.type==="button"){
        activeContacts.push(...contacts.filter(c=>buttonFastened(state,c.button)));
        const closed=constraints.filter(c=>buttonFastened(state,c.index));
        if(closed.length)activeStays.push(...stays);
        return closed;
      }
      const fraction=zipperPosition(state);
      return fraction===0 ? [] : constraints.filter(c=>c.index/(link.points.length-1)>=1-fraction-1e-8);
    });
  }
  configure();
  return {configure,reset(){for(const {stays} of fasteners)for(const stay of stays)stay.reset();},get closed(){return active.length>0;},constrain(positions){
    for(const stay of activeStays)stay.constrain(positions);
    separatePlackets(positions,activeContacts);
    for(const {nodes,weights,inv,thickness} of active){
      if(thickness)buttonNormal(positions,nodes);
      for(let d=0;d<3;d++) {
        let gap=thickness ? -thickness*normal.getComponent(d) : 0;
        for(let j=0;j<nodes.length;j++) gap+=positions[nodes[j]+d]*weights[j];
        const correction=Math.max(-1.5,Math.min(1.5,.85*gap*inv));
        for(let j=0;j<nodes.length;j++) positions[nodes[j]+d]-=weights[j]*correction;
      }
    }
  }};
}
