import { Vector3 } from "three";
import { stiffenedPanel } from "./studio-stiffen.js";

// Find the free straight edge beside a real row of buttons. Both opposing
// fronts must carry such an edge on opposite sides of the fastening line.
function placketBorder(panel,row,tape) {
  const [x,y]=row[0], dx=row.at(-1)[0]-x, dy=row.at(-1)[1]-y;
  const length=Math.hypot(dx,dy);
  if(length<.1)return null;
  const ux=dx/length, uy=dy/length;
  const along=([a,b])=>(a-x)*ux+(b-y)*uy;
  const across=([a,b])=>(a-x)*uy-(b-y)*ux;
  if(tape){
    const sign=-Math.sign(across(tape[Math.floor(tape.length/2)]));
    if(!sign || row.some(p=>Math.abs(across(p))>.1))return null;
    return {along,across,side:0,sign,low:0,high:1,length};
  }
  let best;
  for(const path of panel.piece?.edgePaths ?? []){
    const side=across(path[0]), width=Math.abs(side);
    if(width<.1 || width>6.1 || best && width>=Math.abs(best.side) || path.some(p=>Math.abs(across(p)-side)>.12))continue;
    const ends=[along(path[0]),along(path.at(-1))].sort((a,b)=>a-b);
    if(ends[0]>.05 || ends[1]<length-.05)continue;
    best={side,along,across,low:ends[0]/length,high:ends[1]/length,length,
      at:(t,w)=>[x+dx*t+uy*w,y+dy*t-ux*w]};
  }
  return best;
}

// A folded button placket bends along the torso, but it must not crumple
// into a loose triangle above the first or below the last button. Overlap
// short regions of shape matching along each edge, independently of its mate.
export function placketStays(panel,row,initial,tape){
  const border=initial && row.length>1 && placketBorder(panel,row,tape);
  const uv=panel.geometry?.attributes.uv;
  if(!border || !uv)return [];
  const {along,across,side,length,low,high}=border;
  const stripe=[];
  for(let i=0;i<uv.count;i++){
    const xy=[uv.getX(i)*12,-uv.getY(i)*12];
    const width=(side-across(xy))*(border.sign ?? Math.sign(side));
    if(width>=-.01 && width<(tape ? 3.2 : Math.min(5,Math.abs(side)*2+.9)))
      stripe.push({index:panel.offset+i*3,y:along(xy)});
  }
  const count=Math.max(1,Math.ceil((high-low)*length/5));
  const stays=[];
  for(let i=0;i<count;i++){
    const centre=(low+(high-low)*(i+.5)/count)*length;
    const nodes=stripe.filter(p=>Math.abs(p.y-centre)<5.5);
    if(nodes.length<4)continue;
    const local=new Float64Array(nodes.length*3);
    const read=positions=>{
      for(let i=0;i<nodes.length;i++)
        for(let k=0;k<3;k++)local[3*i+k]=positions[nodes[i].index+k];
    };
    read(initial);
    const stay=stiffenedPanel(local,0,local.length);
    stays.push({reset:stay.reset,constrain(positions){
      read(positions);
      stay.constrain(local);
      for(let i=0;i<nodes.length;i++)for(let k=0;k<3;k++){
        const j=nodes[i].index+k;
        positions[j]+=.55*(local[3*i+k]-positions[j]);
      }
    }});
  }
  return stays;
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
