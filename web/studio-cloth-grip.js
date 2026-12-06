// Pick in paper space so that two folds lying against one another remain
// independently graspable. The particles retain their relative positions
// under the fingers and neighbouring material follows the cloth constraints.
export function clothGrip(panels, positions, previous, supportNormals) {
  let held = [], origin, target;
  function grab(id, uv, point) {
    held=[];
    const panel=panels.find(p=>p.id===id);
    if(!panel || !uv || !point) return false;
    const coords=panel.geometry.getAttribute("uv");
    let nearest=Infinity;
    const candidates=[];
    for(let i=0;i<coords.count;i++) {
      const cm=12*Math.hypot(coords.getX(i)-uv.x,coords.getY(i)-uv.y);
      nearest=Math.min(nearest,cm);
      candidates.push({offset:panel.offset+3*i,cm});
    }
    origin=[point.x,point.y,point.z]; target=origin.slice();
    for(const {offset,cm} of candidates) {
      if(cm>nearest+3) continue;
      held.push({offset,anchor:positions.slice(offset,offset+3),weight:1-(cm-nearest)/4});
    }
    return held.length>0;
  }
  function move(point) { if(held.length) target=[point.x,point.y,point.z]; }
  function apply() {
    for(const {offset,anchor,weight} of held) {
      const dx=anchor[0]+target[0]-origin[0]-positions[offset];
      const dy=anchor[1]+target[1]-origin[1]-positions[offset+1];
      const dz=anchor[2]+target[2]-origin[2]-positions[offset+2];
      const factor=weight*Math.min(.78,.65/(Math.hypot(dx,dy,dz)||1));
      const x=dx*factor, y=dy*factor, z=dz*factor;
      positions[offset]+=x; positions[offset+1]+=y; positions[offset+2]+=z;
      previous[offset]+=x; previous[offset+1]+=y; previous[offset+2]+=z;
      supportNormals.fill(0,offset,offset+3);
    }
  }
  return {grab,move,apply,release:()=>{held=[];}};
}
