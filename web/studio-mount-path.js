// All distances here use the sampled sewing line in centimetres, the same
// polyline that is passed to the cloth model and the printable pattern.
export const mountEdges=ref=>ref?.edges ?? (Number.isInteger(ref?.edge) ? [ref.edge] : []);
export const mountCm=value=>value.toLocaleString("fr-FR",{maximumFractionDigits:2})+" cm";
export const mountRound=value=>Math.round(value*100)/100;
const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const clamp=n=>Math.max(0,Math.min(1,n));
const lengthOf=points=>points.reduce((n,p,i)=>i?n+dist(points[i-1],p):0,0);

export function pointAlong(points,distance){
  for(let i=1;i<points.length;i++){
    const span=dist(points[i-1],points[i]);
    if(span && distance<=span)return lerp(points[i-1],points[i],clamp(distance/span));
    distance-=span;
  }
  return points.at(-1);
}

export function mountPath(panel,ref,zip=false){
  const edges=mountEdges(ref);
  if(!panel || !edges.length || edges.some(i=>!panel.edgePaths[i]))return null;
  const full=edges.flatMap((i,k)=>panel.edgePaths[i].slice(k ? 1 : 0));
  const a=full[0], b=full.at(-1);
  const reverse=ref.reverse ?? (zip && (b[1]<a[1] || b[1]===a[1] && b[0]<a[0]));
  if(reverse)full.reverse();
  const total=lengthOf(full);
  if(!total)return null;
  const [from,to]=zip && ref.zipRange || [0,1];
  const start=from*total, end=to*total;
  let distance=0;
  const points=full.filter((p,k)=>{
    if(k)distance+=dist(full[k-1],p);
    return distance>start+1e-7 && distance<end-1e-7;
  });
  points.unshift(pointAlong(full,start));points.push(pointAlong(full,end));
  const xs=panel.edgePaths.map(p=>p[0][0]);
  const toCenter=(Math.min(...xs)+Math.max(...xs))/2-pointAlong(points,(end-start)/2)[0];
  return {pieceId:panel.id,name:panel.name,edges,points,full,reverse,total,start,end,length:end-start,toCenter};
}

export function projectEdge(panel,edge,xy,snap=0){
  const path=panel.edgePaths[edge];
  let best,at=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],span=dist(a,b);
    if(!span)continue;
    const t=clamp(((xy[0]-a[0])*(b[0]-a[0])+(xy[1]-a[1])*(b[1]-a[1]))/(span*span));
    const point=lerp(a,b,t), d=dist(xy,point);
    if(!best || d<best.d)best={point,d,offset:at+span*t};
    at+=span;
  }
  if(!best)return null;
  if(Math.min(best.offset,at-best.offset)<Math.min(snap,at*.2)){
    best.offset=best.offset<at/2?0:at;
    best.point=best.offset?path.at(-1):path[0];
  }
  return {...best,pieceId:panel.id,edge,span:at};
}

export function extendEdges(edges,edge,count) {
  if(!edges.length)return [edge];
  if(edges[0]===edge)return edges.slice(1);
  if(edges.at(-1)===edge)return edges.slice(0,-1);
  if(edges.includes(edge))return null;
  if((edges.at(-1)+1)%count===edge)return [...edges,edge];
  if((edge+1)%count===edges[0])return [edge,...edges];
  return null;
}

export function tapeRange(path,start,length) {
  if(!Number.isFinite(start+length) || start<0 || length<.5 || start+length>path.total+.005)return null;
  return [clamp(start/path.total),clamp((start+length)/path.total)];
}

// A partial zipper between two points can cross several consecutive edges.
// Keep the references in contour order. The sewing direction is independent.
export function traceTape(panel,a,b,matchLength,snap=0){
  if(!a || !b || a.pieceId!==panel.id || b.pieceId!==panel.id)return null;
  const n=panel.edgePaths.length;
  function walk(first,last,reverse){
    const edges=Array.from({length:(n+last.edge-first.edge)%n+1},(_,k)=>(first.edge+k)%n);
    if(edges.length===n || (panel.fold && edges.includes(n-1)))return null;
    if(edges.length>1 && first.span-first.offset<1e-7)edges.shift();
    if(edges.length>1 && last.offset<1e-7)edges.pop();
    const total=edges.reduce((sum,i)=>sum+lengthOf(panel.edgePaths[i]),0);
    const head=edges[0]===first.edge ? first.offset : 0;
    const tail=edges.at(-1)===last.edge ? last.span-last.offset : 0;
    const start=reverse ? tail : head;
    let length=total-head-tail;
    if(length<=0)return null;
    const canMatch=matchLength>=.5 && matchLength<=total-start+.005;
    const matched=!!canMatch && Math.abs(matchLength-length)<snap;
    if(matched)length=Math.min(total-start,matchLength);
    const ref={edges,reverse,zipRange:[start/total,clamp((start+length)/total)]};
    const path=mountPath(panel,ref,true);
    return {ref,path,matched,marker:canMatch ? pointAlong(path.full,start+matchLength) : null};
  }
  const ways=[walk(a,b,false),walk(b,a,true)].filter(Boolean);
  return ways.sort((a,b)=>a.path.length-b.path.length)[0] ?? null;
}

// Find an existing finish from either side of the selected mount.
export function mountedFinish(pieces,type,id,edge){
  for(const owner of pieces)for(const finish of owner.finishes ?? []){
    if(finish.type!==type)continue;
    for(const ref of [{...finish,pieceId:owner.id},finish.target,finish.backNeck,finish.otherFront]){
      if(ref && ref.pieceId===id && (edge==null || mountEdges(ref).includes(edge)))
        return {pieceId:owner.id,finishId:finish.id};
    }
  }
  return null;
}

export function mountConflict(panel,edge,settings,ownerId,finishId){
  if(panel.fold && edge===panel.edgePaths.length-1)return "Le bord au pli reste sur la pliure du tissu.";
  for(const p of settings.customPieces){
    for(const f of p.finishes ?? []){
      if((p.id===ownerId && f.id===finishId) || !["zipper","collar"].includes(f.type))continue;
      const refs=[{...f,pieceId:p.id},f.target,f.backNeck,f.otherFront];
      if(refs.some(r=>r?.pieceId===panel.id && mountEdges(r).includes(edge)))
        return f.type==="collar" ? "Ce bord porte déjà un col." : "Ce bord porte déjà un zip.";
    }
  }
  return "";
}

export function mountSeams(paths,seams){
  const used=end=>paths.some(p=>p?.pieceId===end.pieceId && p.edges.includes(end.edge));
  const conflicts=seams.filter(s=>used(s.a) || used(s.b));
  // A conversion is explicit and only replaces a seam joining both selected
  // edges over their entire length. Never release an unrelated seam.
  const canReplace=conflicts.length>0 && paths.length===2 && paths.every(p=>p && p.start===0 && p.end===p.total)
    && conflicts.every(s=>used(s.a) && used(s.b) && s.a.pieceId!==s.b.pieceId);
  return {conflicts,canReplace};
}


// The split command stores the two panels in the original coordinate system.
// Only suggest a pair if both long edges really coincide there.
export function openingPair(front,panels) {
  const match=front.name.match(/^(.*) · pan (gauche|droit)$/);
  if(!match)return null;
  const mate=panels.find(p=>p.name===match[1]+" · pan "+(match[2]==="gauche" ? "droit" : "gauche"));
  if(!mate)return null;
  const edge=front.edgePaths.length-1, other=mate.edgePaths.length-1;
  const a=mountPath(front,{edge},true), b=mountPath(mate,{edge:other},true);
  if(!a || !b || dist(a.full[0],b.full[0])>.01 || dist(a.full.at(-1),b.full.at(-1))>.01)return null;
  return {edges:[edge],target:{pieceId:mate.id,edges:[other]}};
}


// Move a zipper end on the untrimmed curve. During a drag no changes are
// made to the drawing, even when the pointer runs outside of the piece.
export function slideTape(panel,path,end,xy,matchLength,snap){
  const p=projectEdge({id:path.pieceId,edgePaths:[path.full]},0,xy,snap);
  if(!p || path.total<.5)return null;
  const lower=end==="base"?path.start+.5:0;
  const upper=end==="base"?path.total:path.end-.5;
  const goal=end==="base"?path.start+matchLength:path.end-matchLength;
  const canMatch=matchLength>=.5 && goal>=lower-.005 && goal<=upper+.005;
  const matched=canMatch && Math.abs(p.offset-goal)<=snap;
  const offset=Math.max(lower,Math.min(upper,matched?goal:p.offset));
  const range=end==="base"?[path.start,offset]:[offset,path.end];
  const ref={edges:path.edges,reverse:path.reverse,zipRange:range.map(v=>clamp(v/path.total))};
  return {ref,path:mountPath(panel,ref,true),matched,marker:canMatch?pointAlong(path.full,goal):null};
}
