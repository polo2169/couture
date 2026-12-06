import React from "react";
import { finishLabel } from "./studio-finish-types.js";
import { finishOwner } from "./studio-finish-selection.js";

const pointsAttr=points=>points.map(p=>p.join(",")).join(" ");

export function FinishMarks({piece,marks,highlight,unit,interactive,onSelect,onEdit,onDrag,move}) {
  return marks?.map((mark,i)=>{
    const ref=finishOwner(piece.id,mark.id);
    const activate=()=>onSelect(ref.pieceId,ref.finishId);
    const active=highlight?.has(mark.id) ?? false;
    const label=mark.paths.find(p=>p.label)?.label || finishLabel(mark);
    const dash=mark.type==="topstitch" ? (mark.spacing ?? .3)/unit : 0;
    const fromPointer=event=>{
      if(event.shiftKey || event.button!==0 || !event.isPrimary)return;
      event.preventDefault();event.stopPropagation();
      event.currentTarget.focus({preventScroll:true});
      if(!onDrag(event,piece.id,mark,ref))activate();
    };
    return <g key={mark.id+"-"+i} className="studio-finish-mark" data-finish={mark.type}
      data-finish-id={ref.finishId} data-owner={ref.pieceId} data-piece={piece.id} data-kind="body"
      data-highlight={active} data-interactive={interactive} style={{"--thread":mark.color}}
      transform={move?.hostId===piece.id && move.markId===mark.id ? "translate("+move.delta.join(" ")+")" : undefined}
      role={interactive ? "button" : undefined} tabIndex={interactive ? 0 : undefined}
      aria-pressed={interactive ? active : undefined} aria-label={piece.name+" · "+label}
      onPointerDown={interactive ? fromPointer : undefined} onDoubleClick={interactive && onEdit ? ()=>onEdit(ref.pieceId,ref.finishId) : undefined} onKeyDown={interactive ? event=>{
        if(event.key==="Enter" || event.key===" "){event.preventDefault();event.stopPropagation();activate();}
      } : undefined}>
      <title>{label}</title>
      {mark.paths.map(({role,points,label},j)=><g key={j} data-role={role}>
        {label && <title>{label}</title>}
        {points.length===1 ? <circle cx={points[0][0]} cy={points[0][1]} r={2*unit}/>
          : <polyline points={pointsAttr(points)} style={dash ? {strokeDasharray:`${dash*.72} ${dash*.28}`} : undefined}/>}
        {interactive && <path d={"M"+pointsAttr(points)} className="studio-finish-hit"
          data-interior={mark.type==="button" || (mark.type==="pocket" && role==="outline")}/>}
      </g>)}
    </g>;
  });
}

function correspondence(from,to) {
  if(!from?.length || from.length!==to?.length)return [];
  const count=Math.min(5,from.length);
  return Array.from({length:count},(_,i)=>{
    const k=Math.round(i*(from.length-1)/Math.max(1,count-1));
    return [from[k],to[k]];
  });
}

export function FinishAssemblyPaper({draft,selection,highlights,cuts,origins,unit,interactive,onEdit,move}) {
  if(!selection || !draft)return null;
  const {pieceId,finishId}=selection, home=origins.get(pieceId);
  const owner=draft.pieces.find(p=>p.id===pieceId);
  const pocket=owner?.finishMarks?.find(m=>m.id===finishId && m.type==="pocket");
  const offset=(points,o,hostId,id)=>{
    const delta=move && hostId===move.hostId && id===move.markId ? move.delta : [0,0];
    return o && points?.map(([x,y])=>[x+o[0]+delta[0],y+o[1]+delta[1]]);
  };
  const guides=[];
  if(pocket && cuts[0]){
    const sides=pocket.paths.find(p=>p.role==="stitch")?.points;
    const part=cuts[0], seam=part.cut.seam;
    guides.push(...correspondence(offset(sides,home,pieceId,finishId),offset([...seam.slice(1),seam[0]],part.origin)));
  }
  for(const link of draft.finishLinks ?? []){
    if(highlights.get(link.pieceId)?.has(link.id)){
      const target=[...(highlights.get(link.targetId) ?? [])][0];
      guides.push(...correspondence(offset(link.points,origins.get(link.pieceId),link.pieceId,link.id),
        offset(link.targetPoints,origins.get(link.targetId),link.targetId,target)));
    }
  }
  return <g className="studio-finish-assembly" pointerEvents="none">
    {guides.map(([[x1,y1],[x2,y2]],i)=><line key={i} className="studio-finish-connection"
      x1={x1} y1={y1} x2={x2} y2={y2}/>)}
    {cuts.map(({cut,origin,box})=><g key={cut.id} data-finish-cut={cut.id}
      transform={"translate("+origin.join(" ")+")"} aria-label={cut.name}
      pointerEvents={interactive && onEdit ? "visiblePainted" : "none"}
      onPointerDown={interactive && onEdit ? event=>event.stopPropagation() : undefined}
      onDoubleClick={interactive && onEdit ? ()=>onEdit(pieceId,finishId) : undefined}>
      <title>{cut.name+" · "+cut.cutInstruction}</title>
      <polygon className="studio-finish-cut" points={pointsAttr(cut.points)}/>
      <polygon className="studio-finish-seam" points={pointsAttr(cut.seam)}/>
      {cut.marks?.filter(m=>m.points?.length).map((mark,i)=><polyline key={i}
        className="studio-finish-cut-mark" data-role={mark.type} points={pointsAttr(mark.points)}><title>{mark.label}</title></polyline>)}
      <text x={box.x+box.w/2} y={box.y+box.h+unit*13} fontSize={10*unit}>{cut.name.split(" · ")[0]}</text>
    </g>)}
  </g>;
}
