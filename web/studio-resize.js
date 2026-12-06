// Corner order follows the outline clockwise from the upper left.
export function boxCorners({x,y,width,height}) {
  return [[x,y],[x+width,y],[x+width,y+height],[x,y+height]];
}

export function cornerTransform(box, index, target, proportional) {
  if (!(box?.width > 0 && box.height > 0) || !Number.isInteger(index) || index<0 || index>3
    || !Array.isArray(target) || target.length!==2 || !target.every(Number.isFinite)) return null;
  const corners = boxCorners(box), origin = corners[(index+2)%4];
  const [vx,vy] = corners[index].map((v,k)=>v-origin[k]);
  const [tx,ty] = target.map((v,k)=>v-origin[k]);
  // Keep the panel on its original side of the anchor when the pointer crosses it.
  const minX = Math.min(1,.1/box.width), minY = Math.min(1,.1/box.height);
  let sx = Math.max(minX,tx/vx), sy = Math.max(minY,ty/vy);
  if (proportional) {
    const projection = (tx*vx+ty*vy)/(vx*vx+vy*vy);
    sx = sy = Math.max(minX,minY,projection);
  }
  return {sx,sy,dx:(1-sx)*origin[0],dy:(1-sy)*origin[1]};
}
