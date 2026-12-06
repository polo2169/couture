import { curveControls, measureDrawingEdge } from "./custom-drawing-geometry.js";

const samePoint=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.00001;

function graphOf(strokes) {
  const edges=[], nodes=[];
  // Keep the side used by each original stroke, even when it retraces an
  // existing border in reverse. Notches and constraints refer to those indices.
  const sidesByStroke=strokes.map(()=>[]);
  function vertex(xy){
    let node=nodes.find(n=>samePoint(n.xy,xy));
    if(!node){node={xy,out:[],number:nodes.length};nodes.push(node);}
    return node;
  }
  for(const [stroke,s] of strokes.entries()){
    if(s.vertices.length<2)continue;
    const count=s.vertices.length-(s.closed ? 0 : 1);
    for(let i=0;i<count;i++){
      const a=vertex(s.vertices[i]), b=vertex(s.vertices[(i+1)%s.vertices.length]);
      if(a===b)throw new Error("Un bord revient sur le même point. Écarte ses deux extrémités.");
      const control=s.curves?.[i], handles=curveControls(control);
      const existing=a.out.find(side=>side.to===b && side.handles.length===handles.length &&
        handles.every((p,k)=>samePoint(p,side.handles[k])));
      if(existing){sidesByStroke[stroke].push(existing);continue;}
      const points=control ? measureDrawingEdge(s,i).points : [a.xy,b.xy];
      const edge={stroke,index:i,a,b,control,points};
      const makeSide=(from,to,forward)=>{
        const ordered=forward ? handles : [...handles].reverse();
        const dir=ordered.find(p=>Math.hypot(p[0]-from.xy[0],p[1]-from.xy[1])>1e-9) ?? to.xy;
        return {edge,from,to,forward,handles:ordered,angle:Math.atan2(dir[1]-from.xy[1],dir[0]-from.xy[0])};
      };
      const side=makeSide(a,b,true), reverse=makeSide(b,a,false);
      side.reverse=reverse;reverse.reverse=side;
      a.out.push(side);b.out.push(reverse);edges.push(edge);sidesByStroke[stroke].push(side);
    }
  }
  return {nodes,edges,sidesByStroke};
}

// A bridge cannot bound a closed face. Excluding these edges lets an internal
// dart or an open marking meet a contour vertex without interrupting the loop.
function findBridges(nodes) {
  let sequence=0;
  const visited=new Map(), bridges=new Set();
  function visit(node,parentEdge){
    const number=sequence++;
    visited.set(node,number);
    let earliest=number;
    for(const side of node.out){
      if(side.edge===parentEdge)continue;
      if(visited.has(side.to))earliest=Math.min(earliest,visited.get(side.to));
      else{
        const low=visit(side.to,side.edge);
        earliest=Math.min(earliest,low);
        if(low>number)bridges.add(side.edge);
      }
    }
    return earliest;
  }
  for(const node of nodes)if(!visited.has(node))visit(node,null);
  return bridges;
}

function faces(nodes,bridges) {
  const visible=new Map(nodes.map(n=>[n,n.out.filter(s=>!bridges.has(s.edge)).sort((a,b)=>a.angle-b.angle)]));
  const seen=new Set(), candidates=[];
  for(const outgoing of visible.values())for(const start of outgoing){
    if(seen.has(start))continue;
    const path=[];
    let next=start;
    while(!seen.has(next)){
      seen.add(next);path.push(next);
      const around=visible.get(next.to), index=around.indexOf(next.reverse);
      next=around[(index+around.length-1)%around.length];
    }
    if(next===start && path.length>1 && new Set(path.map(s=>s.from)).size===path.length)candidates.push(path);
  }
  return candidates;
}

function closedByChord(path) {
  if(path.length===0 || path.length===1 && !path[0].edge.control)return null;
  const a=path[0].from, b=path.at(-1).to;
  if(a===b)return path;
  const close={from:b,to:a}, reverse={from:a,to:b};
  close.reverse=reverse;reverse.reverse=close;
  return [...path,close];
}

function* openOutlines(nodes,sidesByStroke,bridges,strokes) {
  // A separately drawn internal line can branch from an end of the original
  // polyline. Also consider the intended closing chord of that polyline.
  for(const [i,s] of strokes.entries()){
    if(!s.closed && s.vertices.length>1){
      const path=sidesByStroke[i];
      if(path.every(side=>bridges.has(side.edge)) && new Set(path.map(e=>e.from)).size===path.length)yield closedByChord(path);
    }
  }
  const neighbors=new Map(nodes.map(n=>[n,n.out.filter(s=>bridges.has(s.edge))]));
  for(const [start,out] of neighbors){
    if(out.length!==1)continue;
    function* walk(node,path,parent){
      const options=neighbors.get(node);
      if(node!==start && options.length===1 && node.number>start.number)yield closedByChord(path);
      for(const side of options)if(side.edge!==parent)yield* walk(side.to,[...path,side],side.edge);
    }
    yield* walk(start,[],null);
  }
}

function polygonOf(path) {
  return path.flatMap(side=>{
    if(!side.edge)return [side.from.xy];
    const points=side.edge.points;
    return side.forward ? points.slice(0,-1) : points.slice(1).reverse();
  });
}

function areaOf(points) {
  let double=0;
  for(let i=0;i<points.length;i++){
    const a=points[i], b=points[(i+1)%points.length];
    double+=a[0]*b[1]-b[0]*a[1];
  }
  return Math.abs(double)/2;
}

function insideOrOn(point,polygon) {
  const [x,y]=point;
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[j], b=polygon[i], dx=b[0]-a[0], dy=b[1]-a[1];
    const len=dx*dx+dy*dy;
    if(len){
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/len));
      if(Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)<.00015)return true;
    }
    if((a[1]>y)!==(b[1]>y) && x<a[0]+(y-a[1])*dx/dy)inside=!inside;
  }
  return inside;
}

function enclosesAll(path,polygon,edges) {
  const used=new Set(path.map(s=>s.edge));
  return edges.every(edge=>used.has(edge) || edge.points.every((p,i)=>{
    if(!insideOrOn(p,polygon))return false;
    const a=edge.points[i-1];
    return !a || insideOrOn([(p[0]+a[0])/2,(p[1]+a[1])/2],polygon);
  }));
}

function canonical(path) {
  // Retain the native piece's original seam direction and index zero whenever possible.
  const source=path.filter(s=>s.edge).sort((a,b)=>a.edge.stroke-b.edge.stroke || a.edge.index-b.edge.index)[0];
  const order=source.forward ? path : [...path].reverse().map(s=>s.reverse);
  const index=order.findIndex(s=>s.edge===source.edge);
  return [...order.slice(index),...order.slice(0,index)];
}

export function findSketchOutline(strokes, {closeOpenEnds=true}={}) {
  const {nodes,edges,sidesByStroke}=graphOf(strokes), bridges=findBridges(nodes);
  function enclosing(candidates){
    let best=null, maxArea=.000001;
    for(const path of candidates){
      if(!path)continue;
      const polygon=polygonOf(path), area=areaOf(polygon);
      if(area>maxArea && enclosesAll(path,polygon,edges)){best=path;maxArea=area;}
    }
    return best;
  }
  let outline=enclosing(faces(nodes,bridges));
  if(!outline && !closeOpenEnds)return null;
  outline ??= enclosing(openOutlines(nodes,sidesByStroke,bridges,strokes));
  if(!outline)throw new Error("Relie les extrémités pour former un contour qui entoure tous les tracés de la pièce.");
  return {outline:canonical(outline),edges,sidesByStroke};
}
