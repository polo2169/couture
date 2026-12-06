import { Raycaster, Vector3 } from "three";

// The vertical centre line of the avatar on the pattern table, in centimetres.
export const avatarCentreX=24;

export function paperPlacementAnchor(seam,origin,grabbed,contains) {
  const xs=seam.map(p=>p[0]), ys=seam.map(p=>p[1]);
  const y=(Math.min(...ys)+Math.max(...ys))/2, x=(Math.min(...xs)+Math.max(...xs))/2;
  const crossings=[];
  for(let i=0;i<seam.length;i++){
    const a=seam[i],b=seam[(i+1)%seam.length];
    if((a[1]>y)!==(b[1]>y))crossings.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));
  }
  crossings.sort((a,b)=>a-b);
  // Keep the registration point on fabric when the middle of a concave piece is empty.
  let center=null, nearest=Infinity;
  for(let i=0;i+1<crossings.length;i+=2){
    const a=crossings[i],b=crossings[i+1];
    const inside=x>=a && x<=b ? x : (a+b)/2;
    if(Math.abs(x-inside)<nearest){center=[inside,y];nearest=Math.abs(x-inside);}
  }
  for(const anchor of [center,grabbed]){
    if(!anchor)continue;
    const point=[origin[0]+anchor[0],origin[1]+anchor[1]];
    if(contains(point))return {anchor,point};
  }
  return null;
}

export function paperBodyHit(skin,shoulderY,point,face) {
  const back=face==="back", bounds=skin.geometry.boundingBox;
  const x=(back ? -1 : 1)*(point[0]-avatarCentreX), y=shoulderY-point[1];
  if(x<bounds.min.x || x>bounds.max.x || y<bounds.min.y || y>bounds.max.y)return null;
  const origin=new Vector3(x,y,back ? bounds.min.z-1 : bounds.max.z+1);
  return new Raycaster(origin,new Vector3(0,0,back ? 1 : -1)).intersectObject(skin,false)[0] ?? null;
}

// Project the fitted mesh in centimetres so the reference shares the paper scale.
export function paperAvatar(geometry,shoulderY) {
  geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox, width=max.x-min.x, height=max.y-min.y;
  const canvas=document.createElement("canvas");
  canvas.height=640;canvas.width=Math.ceil(640*width/height);
  const ctx=canvas.getContext("2d");
  if(!ctx)return null;
  const scale=canvas.height/height;
  ctx.setTransform(scale,0,0,-scale,-min.x*scale,max.y*scale);
  ctx.beginPath();
  const positions=geometry.attributes.position, indices=geometry.index.array;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    const ax=positions.getX(a),ay=positions.getY(a),bx=positions.getX(b),by=positions.getY(b),cx=positions.getX(c),cy=positions.getY(c);
    if((bx-ax)*(cy-ay)<=(by-ay)*(cx-ax))continue;
    ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineTo(cx,cy);ctx.closePath();
  }
  ctx.fillStyle="#44515b";ctx.fill();
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  function contains(point,face) {
    const worldX=(face==="back" ? -1 : 1)*(point[0]-avatarCentreX);
    const col=Math.floor((worldX-min.x)*scale), row=Math.floor((point[1]+max.y-shoulderY)*scale);
    return col>=0 && col<canvas.width && row>=0 && row<canvas.height && pixels[4*(row*canvas.width+col)+3]>127;
  }
  return {url:canvas.toDataURL(),x:avatarCentreX+min.x,y:shoulderY-max.y,width:canvas.width/scale,height,contains};
}
