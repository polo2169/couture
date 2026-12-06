// Fabric UVs use twelve paper centimetres per unit, with Y pointing up in texture space.
export function paperSampler(geometry) {
  const uv=geometry.getAttribute("uv"), index=geometry.index.array;
  const points=Array.from({length:uv.count},(_,i)=>[12*uv.getX(i),-12*uv.getY(i)]);
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x0=Math.min(...xs), y0=Math.min(...ys);
  const cell=Math.max(.5,(Math.max(...xs)-x0)/24,(Math.max(...ys)-y0)/24);
  const column=x=>Math.floor((x-x0)/cell), row=y=>Math.floor((y-y0)/cell);
  const cells=new Map(), faces=[];
  for (let k=0;k<index.length;k+=3) {
    const ids=[index[k],index[k+1],index[k+2]], [a,b,c]=ids.map(i=>points[i]);
    const ux=b[0]-a[0], uy=b[1]-a[1], vx=c[0]-a[0], vy=c[1]-a[1], det=ux*vy-uy*vx;
    if (Math.abs(det)<1e-10) continue;
    const face={ids,a,ux,uy,vx,vy,det}; faces.push(face);
    const x1=column(Math.max(a[0],b[0],c[0])), y1=row(Math.max(a[1],b[1],c[1]));
    for(let i=column(Math.min(a[0],b[0],c[0]));i<=x1;i++) for(let j=row(Math.min(a[1],b[1],c[1]));j<=y1;j++) {
      const key=i+":"+j;
      if (!cells.has(key)) cells.set(key,[]);
      cells.get(key).push(face);
    }
  }
  function weights(face,x,y) {
    const {a,ux,uy,vx,vy,det}=face, dx=x-a[0], dy=y-a[1];
    const b=(dx*vy-dy*vx)/det, c=(ux*dy-uy*dx)/det;
    return [1-b-c,b,c];
  }
  return ([x,y],extend=false)=>{
    for(const face of cells.get(column(x)+":"+row(y)) ?? []) {
      const w=weights(face,x,y);
      if (Math.min(...w)>=-1e-6) return {ids:face.ids,weights:w};
    }
    // A sampled curve may lie just beyond its polygonal simulation edge.
    let nearest=null, distance=Infinity;
    for(const face of faces) for(let j=0;j<3;j++) {
      const {ids}=face;
      const k=(j+1)%3, a=points[ids[j]], b=points[ids[k]], dx=b[0]-a[0], dy=b[1]-a[1];
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));
      const d=(a[0]+t*dx-x)**2+(a[1]+t*dy-y)**2;
      if(d<distance) {distance=d;const w=[0,0,0];w[j]=1-t;w[k]=t;nearest={ids,weights:extend ? weights(face,x,y) : w};}
    }
    return nearest;
  };
}

export function sampleAttribute(attribute,anchor,out) {
  const [a,b,c]=anchor.ids,[u,v,w]=anchor.weights;
  return out.set(attribute.getX(a)*u+attribute.getX(b)*v+attribute.getX(c)*w,
    attribute.getY(a)*u+attribute.getY(b)*v+attribute.getY(c)*w,
    attribute.getZ(a)*u+attribute.getZ(b)*v+attribute.getZ(c)*w);
}
