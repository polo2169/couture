// Recover centimetres along the two placement axes from their projection in
// the viewport. In a side-on view only the visible direction is draggable.
export function placementDelta(across, down, dx, dy) {
  const aa=across.x*across.x+across.y*across.y;
  const bb=down.x*down.x+down.y*down.y;
  const ab=across.x*down.x+across.y*down.y;
  const trace=aa+bb, det=aa*bb-ab*ab;
  if (trace<1e-10) return {x:0,y:0};
  const da=across.x*dx+across.y*dy, db=down.x*dx+down.y*dy;
  if (det>trace*trace*.012) return {x:(bb*da-ab*db)/det,y:(aa*db-ab*da)/det};
  // Use only the dominant eigenvector as the second direction disappears.
  const largest=(trace+Math.sqrt(Math.max(0,trace*trace-4*det)))/2;
  const vx=aa>=bb ? largest-bb : ab, vy=aa>=bb ? ab : largest-aa;
  const factor=(vx*da+vy*db)/((vx*vx+vy*vy)*largest);
  return {x:vx*factor,y:vy*factor};
}

// Keep the material point that was picked under the cursor as the panel wraps around the body.
export function followPlacement(project, start, shift, previous=start) {
  const root=project(start), goal={x:root.x+shift.x, y:root.y+shift.y};
  let mount={x:previous.x,y:previous.y};
  const step=.2;
  for (let i=0;i<8;i++) {
    const p=project(mount), dx=goal.x-p.x, dy=goal.y-p.y;
    if (dx*dx+dy*dy<.1) break;
    const px=project({...mount,x:mount.x+step}), py=project({...mount,y:mount.y+step});
    const delta=placementDelta({x:(px.x-p.x)/step,y:(px.y-p.y)/step},
      {x:(py.x-p.x)/step,y:(py.y-p.y)/step},dx,dy);
    let scale=Math.min(1,8/Math.max(.001,Math.hypot(delta.x,delta.y)));
    let improved=false;
    for (let j=0;j<4;j++,scale*=.5) {
      const next={x:Math.min(150,Math.max(-150,mount.x+scale*delta.x)),
        y:Math.min(150,Math.max(-150,mount.y+scale*delta.y))};
      const proj=project(next);
      if ((goal.x-proj.x)**2+(goal.y-proj.y)**2 < dx*dx+dy*dy-.001) {
        mount=next; improved=true; break;
      }
    }
    if (!improved) break;
  }
  return {x:Math.round(mount.x*10)/10,y:Math.round(mount.y*10)/10};
}

export function wrappedDegrees(value) {
  return Math.round((((value+180)%360+360)%360-180)*10)/10;
}
