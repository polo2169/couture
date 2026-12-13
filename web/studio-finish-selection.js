import { bounds } from "./studio-sheet-layout.js";

// A generated buttonhole or a second zipper tape uses the owner's piece and
// finish ids, while a separately drawn buttonhole keeps its own identity.
export function finishOwner(pieceId, markId) {
  const [owner, finishId] = markId.split(":");
  return finishId ? {pieceId:owner, finishId} : {pieceId, finishId:markId};
}

export function relatedFinishMarks(pieces, selection) {
  const result = new Map();
  if (!selection) return result;
  const {pieceId,finishId} = selection;
  const add = (piece,id) => {
    if (!result.has(piece)) result.set(piece,new Set());
    result.get(piece).add(id);
  };
  add(pieceId,finishId);
  for (const piece of pieces) for (const finish of piece.finishes ?? []) {
    const target=finish.target;
    if(piece.id===pieceId && finish.id===finishId && finish.backNeck?.pieceId){
      add(finish.backNeck.pieceId,pieceId+":"+finishId);
      if(finish.otherFront?.pieceId)add(finish.otherFront.pieceId,pieceId+":"+finishId);
    }
    if (!target) continue;
    if (piece.id===pieceId && finish.id===finishId) {
      add(target.pieceId,target.holeId ?? pieceId+":"+finishId);
    } else if (target.pieceId===pieceId && target.holeId===finishId) {
      add(piece.id,finish.id);
    }
  }
  return result;
}

export function moveFinishMark(owner, id, hostId, delta) {
  const finish=owner?.finishes?.find(f=>f.id===id);
  const onSupport=owner?.id===hostId;
  const anchor=onSupport ? finish : finish?.target?.pieceId===hostId ? finish.target : null;
  if(!Array.isArray(anchor?.position))return owner;
  const position=anchor.position.map((n,k)=>Math.round((n+delta[k])*100)/100);
  if(position.every((n,k)=>n===anchor.position[k]))return owner;
  const moved=onSupport ? {...finish,position} : {...finish,target:{...anchor,position}};
  return {...owner,finishes:owner.finishes.map(f=>f===finish ? moved : f)};
}
// Lay out the derived cut pieces at full scale, near the host. Their paper
// coordinates belong to the finish, independently of its placement angle.
export function finishCutLayout(draft, origins, selection, artwork, reserved=[]) {
  if (!draft || !selection) return [];
  const {pieceId,finishId}=selection;
  const cuts=draft.pieces.filter(p=>p.finishSource===pieceId && p.finishId===finishId);
  if(!cuts.length)return [];
  const occupied=[...reserved,...draft.pieces.flatMap(panel=>{
    const origin=origins.get(panel.id);
    if(!origin)return [];
    const box=bounds(panel.points);
    return [{...box,id:panel.id,x:box.x+origin[0],y:box.y+origin[1]}];
  })];
  const host=occupied.find(b=>b.id===pieceId);
  if(!host)return [];
  const boxes=cuts.map(p=>bounds(p.points)), gap=5;
  const width=Math.max(...boxes.map(b=>b.w)), height=boxes.reduce((sum,b)=>sum+b.h+gap,0)-gap;
  const mark=draft.pieces.find(p=>p.id===pieceId)?.finishMarks?.find(m=>m.id===finishId);
  const trace=mark?.paths[0]?.points, origin=origins.get(pieceId);
  const ink=trace?.length ? bounds(trace) : null;
  const midX=ink ? ink.x+ink.w/2+origin[0] : host.x+host.w/2;
  const middle=ink ? ink.y+ink.h/2+origin[1]-height/2 : host.y+(host.h-height)/2;
  const center=host.x+(host.w-width)/2, above=[center,host.y-height-gap];
  const sides=[[host.x+host.w+gap,middle],[host.x-width-gap,middle]];
  if(midX<host.x+host.w/2)sides.reverse();
  const candidates=mark?.type==="pocket" || mark?.type==="fly" ? [...sides,above] : [above,...sides];
  const below=[center,host.y+host.h+gap];
  if(mark?.type==="cuff")candidates.unshift(below);else candidates.push(below);
  const [x,y]=candidates.find(([x,y])=>occupied.every(b=>
    x+width+1<b.x || x>b.x+b.w+1 || y+height+1<b.y || y>b.y+b.h+1)) ??
    [center,Math.min(artwork.y,...occupied.map(b=>b.y))-height-gap];
  let next=y;
  return cuts.map((cut,i)=>{
    const b=boxes[i], origin=[x+(width-b.w)/2-b.x,next-b.y];
    next+=b.h+gap;
    return {cut,origin,box:b};
  });
}

export function visibleFinishCuts(draft,origins,selection,artwork) {
  const groups=[], reserved=[], seen=new Set();
  for(const cut of draft?.pieces ?? []) {
    if(!cut.collarPaper && !cut.cuffPaper)continue;
    const ref={pieceId:cut.finishSource,finishId:cut.finishId};
    const key=ref.pieceId+":"+ref.finishId;
    if(seen.has(key))continue;
    seen.add(key);
    const cuts=finishCutLayout(draft,origins,ref,artwork,reserved);
    for(const {origin,box} of cuts)reserved.push({...box,x:origin[0]+box.x,y:origin[1]+box.y});
    groups.push({ref,cuts});
  }
  if(selection && !seen.has(selection.pieceId+":"+selection.finishId)){
    groups.push({ref:selection,cuts:finishCutLayout(draft,origins,selection,artwork,reserved)});
  }
  return groups;
}
