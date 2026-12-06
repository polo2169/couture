import React, { useState } from "react";
import { Link2 } from "lucide-react";
import { internalLinePath } from "./studio-shapes.js";
import { selectionTrace, traceLength } from "./studio-trace-tools.js";
import { mirrorThrough, selectionBounds, transformInternal } from "./studio-transform.js";

export const cm = n=>n.toLocaleString("fr-FR",{maximumFractionDigits:2})+" cm";

function DimLine({x,y,span,unit,vertical=false}) {
  if (span<.00001) return null;
  const tick=3*unit;
  return <g transform={'translate('+x+' '+y+')'+(vertical?' rotate(-90)':'')}>
    <path d={'M0 0 H'+span+' M'+(-tick)+' '+tick+' l'+(2*tick)+' '+(-2*tick)+' M'+(span-tick)+' '+tick+' l'+(2*tick)+' '+(-2*tick)}/>
    <text x={span/2} y={-3*unit} fontSize={11*unit}>{cm(span)}</text>
  </g>;
}

export function SketchDimensions({piece,part,origin,unit,link}) {
  const box=selectionBounds(piece,part);
  if (!box || !origin) return null;
  const {x,y,width,height}=box, pad=23*unit;
  const trace=selectionTrace(piece,part);
  return <g className="studio-dimensions" transform={'translate('+origin.join(' ')+')'} aria-label="Cotes de la sélection en centimètres">
    <g className="dimension-extensions">
      {width>0 && <path d={'M'+x+' '+(y-3*unit)+'v'+(-pad)+' M'+(x+width)+' '+(y-3*unit)+'v'+(-pad)}/>}
      {height>0 && <path d={'M'+(x-3*unit)+' '+y+'h'+(-pad)+' M'+(x-3*unit)+' '+(y+height)+'h'+(-pad)}/>}
    </g>
    <DimLine x={x} y={y-pad} span={width} unit={unit}/>
    <DimLine x={x-pad} y={y+height} span={height} unit={unit} vertical/>
    {trace && <text x={x+width/2} y={y+height+17*unit} fontSize={11*unit}
      className={link ? "studio-linked-dimension-label" : undefined}>{link ? "ƒx "+(link.name || "Cote liée")+" · " : "Long. "}{cm(traceLength(trace))}</text>}
  </g>;
}

export function SketchToolOverlay({state,source,origin,axis,unit,span}) {
  const [a,b]=state.points;
  const tip=b ?? state.cursor;
  const trace=source && selectionTrace(source,state.part);
  const localAxis=axis && origin && axis.map(p=>p.map((v,k)=>v-origin[k]));
  const matrix=localAxis && mirrorThrough(...localAxis);
  const path=trace && matrix && internalLinePath(transformInternal(trace,matrix));
  const line=axis && (()=>{const [from,to]=axis, dx=to[0]-from[0],dy=to[1]-from[1], factor=2*span/Math.hypot(dx,dy);
    return {x1:from[0]-dx*factor,y1:from[1]-dy*factor,x2:from[0]+dx*factor,y2:from[1]+dy*factor};})();
  return <g className="studio-measure-overlay" aria-label={state.mode==="mirror" ? "Aperçu de la symétrie du tracé" : "Distance entre deux points"}>
    {state.mode==="mirror" && line && <line {...line} className="sketch-mirror-axis"/>}
    {path && <path className="sketch-mirror-result" transform={'translate('+origin.join(' ')+')'} d={path}/>}
    {state.mode==="measure" && a && tip && <><line x1={a[0]} y1={a[1]} x2={tip[0]} y2={tip[1]}/>
      <text x={(a[0]+tip[0])/2} y={(a[1]+tip[1])/2-6*unit} fontSize={12*unit}>{cm(Math.hypot(tip[0]-a[0],tip[1]-a[1]))}</text></>}
    {state.points.map((p,i)=><circle key={i} cx={p[0]} cy={p[1]} r={3.5*unit}/>)}
  </g>;
}

function PlanPoint({onPoint}) {
  const [values,setValues]=useState(["",""]);
  return <details className="studio-plan-coords"><summary>Coordonnées du plan</summary>
    <form onSubmit={event=>{
      event.preventDefault();
      const xy=values.map(Number);
      if (values.every(v=>v.trim()!=="") && xy.every(Number.isFinite)) {onPoint(xy);setValues(["",""]);}
    }}>
      {["X","Y"].map((axis,i)=><label key={axis}>{axis}<input type="number" step="any" required
        aria-label={axis+" sur le plan en centimètres"} value={values[i]} onChange={event=>setValues(prev=>prev.map((v,k)=>k===i ? event.target.value : v))}/></label>)}
      <span>cm</span><button type="submit">Placer le point</button>
    </form>
  </details>;
}

export function SketchToolOptions({state,source,busy,onChange,onApply,onCancel,onPoint}) {
  const [a,b]=state.points;
  if (state.mode==="measure") return <div className="studio-xy studio-trace-options">
    <span role="status">{!a ? "Clique le départ de la mesure." : !b ? "Clique le deuxième point de la mesure." :
      "Distance "+cm(Math.hypot(b[0]-a[0],b[1]-a[1]))+" · ΔX "+cm(b[0]-a[0])+" · ΔY "+cm(b[1]-a[1])}</span>
    {b && <button type="button" onClick={()=>onChange({points:[],cursor:null})}>Nouvelle mesure</button>}
    <PlanPoint onPoint={onPoint}/>
    <button type="button" onClick={onCancel}>Terminer la mesure</button>
  </div>;
  const label=state.part?.kind==="draftEdge" ? "Tracé "+(state.part.stroke+1)+" · bord " : state.part?.kind==="edge" ? "Bord " : "Tracé interne ";
  const ready=source && (state.axis==="vertical" || state.axis==="horizontal" ? a : b);
  return <div className="studio-xy studio-trace-options">
    <span role="status">{!source ? "Clique le bord ou le tracé interne à refléter." : label+(state.part.index+1)+" · "+source.name}</span>
    {source && <>
      <label>Axe<select aria-label="Axe du miroir de tracé" value={state.axis} onChange={e=>onChange({axis:e.target.value,points:[],cursor:null})}>
        <option value="points">Deux points du plan</option><option value="edge">Un bord droit</option>
        <option value="vertical">Vertical</option><option value="horizontal">Horizontal</option>
      </select></label>
      <label>Résultat<select aria-label="Résultat du miroir de tracé" value={state.destination} onChange={e=>onChange({destination:e.target.value})}>
        {source.sketchEditing && <option value="draft">Nouveau tracé dans cette pièce</option>}
        <option value="detached">Copie indépendante</option><option value="internal">Repère interne dans la pièce</option>
        <option value="replace">Transformer le tracé</option></select></label>
      {ready ? <button type="button" disabled={busy} onClick={onApply}>Appliquer la symétrie du tracé</button> :
        <span>{state.axis==="edge" ? "Clique une ligne droite servant d’axe." : state.axis==="points" ?
          a ? "Place le deuxième point de l’axe." : "Place le premier point de l’axe." : "Clique à l’endroit où passe l’axe."}</span>}
      {state.axis!=="edge" && <PlanPoint onPoint={onPoint}/>}
    </>}
    <button type="button" disabled={busy} onClick={onCancel}>Annuler le miroir</button>
  </div>;
}

export function DimensionEditor({piece,part,busy,onApply,onLink}) {
  const trace=selectionTrace(piece,part);
  return trace && <form className="studio-xy studio-dimension-field" onSubmit={e=>{e.preventDefault();onApply(e.currentTarget.elements.lengthCm.valueAsNumber);}}>
    <label>Longueur du tracé<input name="lengthCm" aria-label="Longueur du tracé en centimètres" type="number" step="any" min=".05" required
      key={[piece.id,part.kind,part.stroke,part.index,traceLength(trace).toFixed(5)].join("/")} defaultValue={Number(traceLength(trace).toFixed(3))}/> cm</label>
    <button type="submit" disabled={busy}>Appliquer la longueur</button>
    <button type="button" disabled={busy} onClick={onLink}><Link2 size={13}/>Lier à un tracé</button>
  </form>;
}
