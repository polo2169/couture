import { Vector3 } from "three";

// Find the free straight edge beside a real row of buttons. Both opposing
// fronts must carry such an edge on opposite sides of the fastening line.
function placketBorder(panel,row) {
  const [x,y]=row[0], dx=row.at(-1)[0]-x, dy=row.at(-1)[1]-y;
  const length=Math.hypot(dx,dy);
  if(length<.1)return null;
  const ux=dx/length, uy=dy/length;
  const along=([a,b])=>(a-x)*ux+(b-y)*uy;
  const across=([a,b])=>(a-x)*uy-(b-y)*ux;
  let best;
  for(const path of panel.piece?.edgePaths ?? []){
    const side=across(path[0]), width=Math.abs(side);
    if(width<.1 || width>6.1 || best && width>=Math.abs(best.side) || path.some(p=>Math.abs(across(p)-side)>.12))continue;
    const ends=[along(path[0]),along(path.at(-1))].sort((a,b)=>a-b);
    if(ends[0]>.05 || ends[1]<length-.05)continue;
    best={side,low:ends[0]/length,high:ends[1]/length,length,
      at:(t,w)=>[x+dx*t+uy*w,y+dy*t-ux*w]};
  }
  return best;
}

export function placketContacts(lower,upper,link,sample,initial) {
  if(!initial || link.type!=="button" || link.points.length<2)return [];
  const a=placketBorder(lower,link.points), b=placketBorder(upper,link.targetPoints);
  if(!a || !b || a.side*b.side>=0)return [];
  const count=link.points.length, low=Math.max(a.low,b.low,-1/(count-1)), high=Math.min(a.high,b.high,1+1/(count-1));
  const rows=Math.max(1,Math.ceil((high-low)*Math.max(a.length,b.length)/1.8));
  const sides=Math.max(2,Math.ceil(Math.abs(a.side-b.side)/1.5));
  const contacts=[], gap=new Vector3(), vertex=new Vector3();
  for(let i=0;i<=rows;i++){
    const t=low+(high-low)*i/rows, button=Math.max(0,Math.min(count-1,Math.round(t*(count-1))));
    for(let j=0;j<=sides;j++){
      const w=a.side+(b.side-a.side)*j/sides;
      const first=sample(lower)(a.at(t,w)),second=sample(upper)(b.at(t,w));
      if(!first || !second)continue;
      const nodes=first.ids.map(n=>lower.offset+3*n).concat(second.ids.map(n=>upper.offset+3*n));
      const weights=first.weights.concat(second.weights.map(n=>-n));
      gap.set(0,0,0);
      for(let k=0;k<6;k++)gap.addScaledVector(vertex.fromArray(initial,nodes[k]),weights[k]);
      // Only panels arranged as overlapping layers share a contact strip.
      if(gap.lengthSq()>1)continue;
      contacts.push({nodes,weights,button,inverse:1/weights.reduce((sum,w)=>sum+w*w,0)});
    }
  }
  return contacts;
}

const start=new Vector3(),normal=new Vector3(),edge=new Vector3(),gap=new Vector3();
export function separatePlackets(positions,contacts) {
  for(const {nodes,weights,inverse} of contacts){
    start.fromArray(positions,nodes[0]);
    normal.fromArray(positions,nodes[1]).sub(start);
    edge.fromArray(positions,nodes[2]).sub(start);
    normal.cross(edge).normalize();
    gap.set(0,0,0);
    for(let k=0;k<6;k++)gap.addScaledVector(start.fromArray(positions,nodes[k]),weights[k]);
    const depth=gap.dot(normal), separation=.12;
    // Contact acts only along the local outward normal. The two plackets
    // remain free to slide and separate between their fastened buttons.
    if(depth>=-separation && gap.lengthSq()-depth*depth<2.5**2 && depth<3){
      const correction=Math.min(.65,(depth+separation)*inverse*.8);
      for(let k=0;k<6;k++){
        const index=nodes[k], weight=weights[k]*correction;
        positions[index]-=normal.x*weight;positions[index+1]-=normal.y*weight;positions[index+2]-=normal.z*weight;
      }
    }
  }
}
