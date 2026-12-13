import React from "react";
import { zipperPosition } from "./studio-closure-state.js";
import { finishLabel } from "./studio-finish-types.js";
import { finishOwner } from "./studio-finish-selection.js";
import { CollarContourControls } from "./studio-collar-contour";

const pointsAttr=points=>points.map(p=>p.join(",")).join(" ");

function FinishFootprint({mark}) {
  const trace=role=>mark.paths.find(path=>path.role===role)?.points;
  const fold=mark.type==="hem";
  if(fold || mark.type==="zipper" || mark.type==="fly" && mark.tapeEdge){
    const edge=trace(fold ? "fold" : "zipper");
    const inside=fold ? mark.returnEdge : mark.tapeEdge ?? trace("stitch");
    if(!edge?.length || !inside?.length)return null;
    return <polygon className="studio-finish-footprint" fillRule="evenodd" pointerEvents="none"
      points={pointsAttr([...edge,...inside.slice().reverse()])}>
      <title>{fold ? mark.style==="turnup" ? "Revers sur l’endroit" : "Rentré sur l’envers" : "Ruban de la fermeture"}</title>
    </polygon>;
  }
  if(mark.type!=="buttonhole")return null;
  const slit=trace("slit");
  if(!slit || slit.length!==2)return null;
  const [[x,y],[u,v]]=slit, dx=u-x, dy=v-y, length=Math.hypot(dx,dy);
  if(!length)return null;
  const halfWidth=Math.min(.14,length*.18);
  const nx=-dy/length*halfWidth, ny=dx/length*halfWidth;
  return <g className="studio-buttonhole-stops" pointerEvents="none" aria-hidden="true">
    <path d={`M${x+nx} ${y+ny}L${x-nx} ${y-ny}M${u+nx} ${v+ny}L${u-nx} ${v-ny}`}/>
  </g>;
}

export function FinishMarks({piece,marks,highlight,unit,interactive,onSelect,onEdit,onDrag,move}) {
  return marks?.map((mark,i)=>{
    const ref=finishOwner(piece.id,mark.id);
    const activate=()=>onSelect(ref.pieceId,ref.finishId);
    const active=highlight?.has(mark.id) ?? false;
    const label=mark.paths.find(p=>p.label)?.label || finishLabel(mark);
    const dash=mark.type==="topstitch" ? (mark.spacing ?? .3)/unit : (mark.stitchLength ?? 0)/unit;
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
      <FinishFootprint mark={mark}/>
      {mark.paths.map(({role,points,label},j)=><g key={j} data-role={role}>
        {label && <title>{label}</title>}
        {points.length===1 ? <circle cx={points[0][0]} cy={points[0][1]} r={2*unit}/>
          : <polyline points={pointsAttr(points)} style={dash && role==="stitch" ? {strokeDasharray:`${dash*.72} ${dash*.28}`} : undefined}/>}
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

export function FinishAssemblyPaper({draft,selection,highlights,cuts,origins,unit,interactive,onEdit,move,active,finish,onSelect,onContourChange}) {
  if(!selection || !draft)return null;
  const {pieceId,finishId}=selection, home=origins.get(pieceId);
  const owner=draft.pieces.find(p=>p.id===pieceId);
  const pocket=owner?.finishMarks?.find(m=>m.id===finishId && m.type==="pocket");
  const offset=(points,o,hostId,id)=>{
    const delta=move && hostId===move.hostId && id===move.markId ? move.delta : [0,0];
    return o && points?.map(([x,y])=>[x+o[0]+delta[0],y+o[1]+delta[1]]);
  };
  const guides=[], sliders=[];
  if(active && pocket && cuts[0]){
    const sides=pocket.paths.find(p=>p.role==="stitch")?.points;
    const part=cuts[0], seam=part.cut.seam;
    guides.push(...correspondence(offset(sides,home,pieceId,finishId),offset([...seam.slice(1),seam[0]],part.origin)));
  }
  for(const link of active ? draft.finishLinks ?? [] : []){
    if(highlights.get(link.pieceId)?.has(link.id)){
      const target=[...(highlights.get(link.targetId) ?? [])][0];
      const from=offset(link.points,origins.get(link.pieceId),link.pieceId,link.id);
      const to=offset(link.targetPoints,origins.get(link.targetId),link.targetId,target);
      if(link.type==="zipper" || link.type==="fly"){
        const fraction=zipperPosition(finish ?? link), at=(1-fraction)*(link.points.length-1);
        const start=Math.floor(at), delta=at-start;
        // The sewing stations of the two tapes have the same paper pitch.
        for(const points of [from,to])if(points?.[start]){
          const [x,y]=points[start].map((v,k)=>delta ? v+(points[start+1][k]-v)*delta : v);
          sliders.push({x,y,fraction});
        }
        const i=Math.ceil(at);
        if(fraction || !link.separable)guides.push(...correspondence(from?.slice(i),to?.slice(i)));
      }else guides.push(...correspondence(from,to));
    }
  }
  return <g className="studio-finish-assembly" pointerEvents="none">
    {guides.map(([[x1,y1],[x2,y2]],i)=><line key={i} className="studio-finish-connection"
      x1={x1} y1={y1} x2={x2} y2={y2}/>)}
    {sliders.map(({x,y,fraction},i)=><g key={"zip"+i} transform={`translate(${x} ${y}) scale(${unit})`}
      data-zip-percent={Math.round(fraction*100)}>
      <title>Curseur · {Math.round(fraction*100)} % fermé</title>
      <rect x="-4" y="-6" width="8" height="12" rx="2" fill="#156476" stroke="#fff" strokeWidth="1.1"/>
      <path d="M-2 -1 L0 1 2 -1" fill="none" stroke="#fff" strokeWidth="1.2"/>
    </g>)}
    {cuts.map(({cut,origin,box})=><g key={cut.id} data-finish-cut={cut.id} data-active={active}
      transform={"translate("+origin.join(" ")+")"} aria-label={cut.name} role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      pointerEvents={interactive ? "visiblePainted" : "none"}
      onPointerDown={interactive ? event=>{if(event.button===0){event.stopPropagation();if(!active)onSelect?.(pieceId,finishId);}} : undefined}
      onKeyDown={interactive ? event=>{if(event.key==="Enter" || event.key===" "){event.preventDefault();event.stopPropagation();onSelect?.(pieceId,finishId);}} : undefined}
      onDoubleClick={interactive && onEdit ? ()=>onEdit(pieceId,finishId) : undefined}>
      <title>{cut.name+" · "+cut.cutInstruction}</title>
      <polygon className="studio-finish-cut" points={pointsAttr(cut.points)}/>
      <polygon className="studio-finish-seam" points={pointsAttr(cut.seam)}/>
      {cut.marks?.filter(m=>m.points?.length).map((mark,i)=><polyline key={i}
        className="studio-finish-cut-mark" data-role={mark.printRole ?? mark.type} points={pointsAttr(mark.points)}><title>{mark.label}</title></polyline>)}
      <text x={box.x+box.w/2} y={box.y+box.h+unit*13} fontSize={10*unit}>{cut.name.split(" · ")[0]}</text>
      {active && cut.collarPaper && finish && <CollarContourControls cut={cut} finish={finish}
        unit={unit} onChange={onContourChange}/>}
    </g>)}
  </g>;
}
