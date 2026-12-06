import React from "react";
import { Check, ChevronDown, PencilLine, Trash2 } from "lucide-react";
import { piecePath, edgePath, curveControls } from "./custom-drawing-geometry.js";
import { constraintLabels } from "./studio-sketch-constraint-colors.js";
export const guideLabel = guide=>({point:"Point",axis:"Ligne centrale",projection:"Projection",text:guide.sketchText})[guide.sketchRole];

export function DraftActions({piece,strokes,busy,onValidate,onRemove,onResume}) {
  const traces=strokes.map((line,index)=>({line,index})).filter(({line})=>line.vertices.length);
  const guides=piece.sketchGuides ?? [];
  return <div className="studio-draft-actions" aria-label="Pièce en cours">
    <strong><PencilLine size={14}/>{piece.name}</strong>
    {(traces.length>0 || guides.length>0) && <details>
      <summary>Tracés ({traces.length+guides.length}) <ChevronDown size={12}/></summary>
      <div className="studio-draft-list">
        {traces.map(({line,index})=><div key={index}><span>Tracé {index+1} · {line.closed ? "bouclé" : line.vertices.length+" pts"}</span>
          {!line.closed && <button type="button" disabled={busy} onClick={e=>{e.currentTarget.closest("details").open=false;onResume(index);}}>Reprendre</button>}
          <button type="button" disabled={busy} aria-label={"Supprimer le tracé "+(index+1)} onClick={()=>onRemove(index,false)}><Trash2 size={13}/></button>
        </div>)}
        {guides.map((guide,i)=><div key={"guide"+i}><span>{guideLabel(guide)}</span><button type="button" disabled={busy}
          aria-label={"Supprimer le repère "+(i+1)} onClick={()=>onRemove(i,true)}><Trash2 size={13}/></button></div>)}
      </div>
    </details>}
    <button type="button" className="studio-validate-draft" onClick={onValidate} disabled={busy}><Check size={15}/>Valider la pièce</button>
  </div>;
}

export function AttachedGuides({piece,unit}) {
  return (piece.sketchGuides ?? []).map((guide,i)=>{
    const anchor=guide.vertices[0];
    if(!anchor)return null;
    return <g key={i} pointerEvents="none" aria-label={guideLabel(guide)}>
      {["point","text"].includes(guide.sketchRole)
        ? <g transform={"translate("+anchor.join(" ")+")"}><circle className="sketch-guide-dot" r={3*unit}/>
          {guide.sketchRole==="text" && <text className="studio-sketch-note" x={6*unit} y={-3*unit} fontSize={13*unit}>{guide.sketchText}</text>}</g>
        : <path className="studio-sketch-guide" d={piecePath(guide)}/>}
    </g>;
  });
}

export function DraftNodes({strokes,activeIndex,unit,onPoint,colors}) {
  return <g className="studio-draft-nodes">{strokes.map((stroke,k)=>stroke.vertices.map(([x,y],i)=>{
    const current=k===activeIndex && i===stroke.vertices.length-1;
    return <g key={k+"-"+i}>
      <circle className={"studio-point"+(current?" current":"")} data-constraint-state={colors?.strokes[k].vertices[i]} cx={x} cy={y} r={unit*(current?4:3)}/>
      <circle className="studio-point-hit" cx={x} cy={y} r={8*unit} role="button" tabIndex="0"
        aria-label={"Tracé "+(k+1)+" · point "+(i+1)} onKeyDown={e=>{
          if(e.key==="Enter" || e.key===" "){e.preventDefault();e.stopPropagation();onPoint([x,y]);}
        }}/>
    </g>;
  }))}</g>;
}

export function DraftEditTargets({piece,strokes,selected,unit,onSelect,onNodeKey,edgesOnly=false,colors}) {
  const part=(kind,stroke,index,slot=0)=>({id:piece.id,kind,stroke,index,slot});
  const data=p=>({"data-kind":p.kind,"data-piece":p.id,"data-stroke":p.stroke,"data-index":p.index,"data-slot":p.slot});
  const choose=(event,p)=>{
    if(event.key==="Enter" || event.key===" "){event.preventDefault();event.stopPropagation();onSelect(piece.id,p);}
  };
  return <g>{strokes.map((line,k)=>{
    const count=Math.max(0,line.vertices.length-(line.closed ? 0 : 1));
    return <g key={k}>
      {Array.from({length:count},(_,i)=>{
        if(k===0 && (!line.closed || i<count-1))return null;
        const p=part("draftEdge",k,i), selectedEdge=selected?.stroke===k && selected.index===i &&
          ["draftEdge","draftControl"].includes(selected.kind);
        return <g key={i}>
          {selectedEdge && <path className="studio-chosen-edge" d={edgePath(line,i)} stroke="#ac5337"/>}
          <path className="studio-edge-hit" d={edgePath(line,i)} {...data(p)} role="button" tabIndex="0"
            aria-label={"Tracé "+(k+1)+" · bord "+(i+1)} aria-description={constraintLabels[colors?.strokes[k].edges[i]]} onKeyDown={e=>choose(e,p)}>
            {colors && <title>{"Bord "+(i+1)+" · "+constraintLabels[colors.strokes[k].edges[i]]}</title>}
          </path>
          {!edgesOnly && selectedEdge && curveControls(line.curves?.[i]).map((xy,slot)=>{
            const handle=part("draftControl",k,i,slot), from=line.vertices[(i+slot)%line.vertices.length];
            return <g key={slot}><line className="studio-curve-guide" x1={from[0]} y1={from[1]} x2={xy[0]} y2={xy[1]}/>
              <circle className="studio-point control" cx={xy[0]} cy={xy[1]} r={5*unit} {...data(handle)} tabIndex="0" role="button"
                aria-label={"Tracé "+(k+1)+" · poignée "+(slot+1)} onKeyDown={e=>onNodeKey(e,piece,handle,xy)}/></g>;
          })}
        </g>;
      })}
      {!edgesOnly && k>0 && line.vertices.map(([x,y],i)=>{
        const p=part("draftVertex",k,i), active=selected?.kind===p.kind && selected.stroke===k && selected.index===i;
        return <g key={i}><circle className={"studio-point"+(active?" current":"")} data-constraint-state={colors?.strokes[k].vertices[i]} cx={x} cy={y} r={3.1*unit}/>
          <circle className="studio-point-hit" cx={x} cy={y} r={8*unit} {...data(p)} tabIndex="0" role="button"
            aria-label={"Tracé "+(k+1)+" · sommet "+(i+1)} onKeyDown={e=>onNodeKey(e,piece,p,[x,y])}/></g>;
      })}
    </g>;
  })}</g>;
}
