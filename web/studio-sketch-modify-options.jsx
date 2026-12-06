import React, { useEffect, useMemo, useState } from "react";
import { piecePath } from "./custom-drawing-geometry.js";
import { internalLinePath } from "./studio-shapes.js";
import { applySketchModification } from "./studio-sketch-modify.js";

export const modificationTools = ["offset","fillet","chamfer","rectangular-pattern","circular-pattern"];
export function modificationHint(tool) {
  if(tool==="fillet" || tool==="chamfer")return "Choisis le sommet entre deux bords droits.";
  if(tool==="offset")return "Choisis un contour ou un tracé à décaler.";
  return "Choisis la pièce ou le tracé à répéter.";
}
export function acceptsModification(tool,part) {
  if(!part)return false;
  return ["fillet","chamfer"].includes(tool) ? part.kind==="vertex" : ["edge","internal","body"].includes(part.kind);
}
const fields={
  fillet:[["distance","Rayon","cm",1]],chamfer:[["distance","Retrait","cm",1]],offset:[["distance","Décalage signé","cm",1]],
  "rectangular-pattern":[["columns","Colonnes","",2],["rows","Rangées","",1],["dx","Pas X","cm",12],["dy","Pas Y","cm",12]],
  "circular-pattern":[["count","Occurrences","",4],["angle","Angle total","°",360],["cx","Centre X","cm",0],["cy","Centre Y","cm",0]]
};

export function SketchModifyOptions({tool,piece,part,project,layouts,fabricOf,busy,onApply,onPreview,onError}) {
  const options=fields[tool];
  const [values,setValues]=useState(()=>Object.fromEntries(options.map(([key,,,initial])=>[key,String(initial)])));
  const [rotate,setRotate]=useState(true);
  const preview=useMemo(()=>{
    if(!piece || !acceptsModification(tool,part) || Object.values(values).some(v=>v.trim()===""))return null;
    const numbers=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)]));
    const input=tool==="circular-pattern" ? {...numbers,center:[numbers.cx,numbers.cy],rotate}
      : tool==="rectangular-pattern" ? numbers : numbers.distance;
    try {
      const result=applySketchModification(project,piece.id,part,tool,input,layouts,fabricOf);
      const paths=[];
      for(const next of result.project.settings.customPieces){
        const prior=project.settings.customPieces.find(p=>p.id===next.id);
        if(next===prior)continue;
        const origin=next.sheetOrigin ?? layouts.get(next.id) ?? [0,0];
        if(!prior || next.vertices!==prior.vertices)paths.push({d:piecePath(next),origin});
        for(const mark of (next.internalLines ?? []).slice(prior?.internalLines?.length ?? 0))paths.push({d:internalLinePath(mark),origin});
      }
      return {result,paths};
    }catch(reason){return {error:reason.message};}
  },[tool,piece,part,project,layouts,values,rotate,fabricOf]);
  useEffect(()=>{
    onPreview(preview?.paths ?? null);
    return ()=>onPreview(null);
  },[preview,onPreview]);
  async function submit(e) {
    e.preventDefault();
    if(preview?.error){onError(preview.error);return;}
    if(preview?.result)await onApply(preview.result);
  }
  return <form className="sketch-mod-params" onSubmit={submit}>
    {options.map(([key,label,unit])=><label key={key} title={tool==="offset" ? "Valeur positive vers l’extérieur du contour entier ou vers l’intérieur d’un bord de pièce." : undefined}>{label}<input type="number" step={["rows","count","columns"].includes(key) ? 1 : "any"}
      min={["rows","count","columns"].includes(key) ? 1 : undefined} required value={values[key]}
      onChange={e=>setValues({...values,[key]:e.target.value})}/>{unit}</label>)}
    {tool==="circular-pattern" && <><label><input type="checkbox" checked={rotate} onChange={e=>setRotate(e.target.checked)}/>Orienter les copies</label>
      <span>Centre relatif à la pièce</span></>}
    <button type="submit" disabled={busy || !preview}>Appliquer</button>
  </form>;
}
