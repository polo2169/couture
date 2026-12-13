import React, { useMemo, useRef, useState } from "react";
import { Dialog } from "./dialogs";
import { piecePath } from "./custom-drawing-geometry.js";
import { selectionBounds } from "./studio-transform.js";
import { panelSplitAxis } from "./studio-panel-split.js";
import { createPanelOpening } from "./studio-panel-opening.js";
import "./studio-panel-opening.css";

const format=value=>value.toLocaleString("fr-FR",{maximumFractionDigits:2});
const numeric=value=>value==="" ? NaN : Number(value);

export function PanelOpeningDialog({project,piece,draft,sewingDirections,close,apply,zipOnly=false}) {
  const box=selectionBounds(piece), middle=panelSplitAxis(piece);
  const [offset,setOffset]=useState("0"), [mode,setMode]=useState(zipOnly?"zipper":"free");
  const [count,setCount]=useState("6"),[diameter,setDiameter]=useState("1.5"),[overlap,setOverlap]=useState("3");
  const [problem,setProblem]=useState(""), [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const {cut,row,invalid}=useMemo(()=>{
    try {
      const cut=createPanelOpening(project,piece.id,{
        axis:middle+numeric(offset),mode,count:numeric(count),diameter:numeric(diameter),overlap:numeric(overlap),draft,sewingDirections
      });
      const row=mode==="buttons" && cut.project.settings.customPieces.find(p=>p.id===cut.left.pieceId).finishes.find(f=>f.id===cut.finishId);
      return {cut,row};
    } catch(reason){return {invalid:reason.message};}
  },[project,piece,middle,offset,mode,count,diameter,overlap,draft,sewingDirections]);
  const pad=Math.max(2,Math.max(box.width,box.height)*.09);
  function pickAxis(e) {
    if(lock.current)return;
    const matrix=e.currentTarget.getScreenCTM();
    if (!matrix)return;
    const x=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()).x;
    setOffset(String(Math.round(100*(x-middle))/100));setProblem("");
  }
  async function submit(e) {
    e.preventDefault();
    if(invalid || lock.current)return;
    lock.current=true;setBusy(true);setProblem("");
    try {await apply(cut);}
    catch(reason){setProblem(reason.message);}
    finally {lock.current=false;setBusy(false);}
  }
  return <Dialog title={zipOnly?"Créer une ouverture zippée":"Couper la pièce en deux"} close={()=>{if(!lock.current)close();}}>
    <form className="studio-panel-opening" onSubmit={submit} onChange={()=>setProblem("")}>
      <figure><figcaption>{piece.name}</figcaption>
        <svg role="img" aria-label="Contour du patron et axe de coupe vertical" viewBox={[box.x-pad,box.y-pad,box.width+2*pad,box.height+2*pad].join(" ")} onPointerDown={pickAxis}>
          <path d={piecePath(piece)} className="opening-outline"/>
          {cut && <g>
            {row && <rect className="opening-overlap" x={cut.axis-cut.overlap/2} y={cut.top[1]} width={cut.overlap} height={cut.bottom[1]-cut.top[1]}/>}
            <line className="opening-axis" x1={cut.axis} x2={cut.axis} y1={cut.top[1]} y2={cut.bottom[1]}/>
            {row && Array.from({length:row.count},(_,i)=><circle className="opening-button" key={i} cx={cut.axis} cy={row.position[1]+row.spacing*i} r={row.diameter/2}/>)}
          </g>}
        </svg>
        <small>{cut ? "Longueur de l’ouverture · "+format(cut.bottom[1]-cut.top[1])+" cm" : "Ajuste l’axe dans le contour."}</small>
      </figure>
      <fieldset disabled={busy}>
        <label>Décalage depuis le milieu (cm)<input type="number" step="any" value={offset} required onChange={e=>setOffset(e.target.value)}/></label>
        <small>Clique dans l’aperçu pour placer l’axe de coupe.</small>
        {zipOnly?<small>Les deux rubans suivront cette coupe. Vérifie l’aperçu avant de valider les pans.</small>:<label>Finition de l’ouverture<select value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="free">Ouverture libre</option><option value="zipper">Fermeture éclair</option>
          <option value="buttons">Boutons et boutonnières</option></select></label>}
        {mode==="buttons" && <div className="opening-measures">
          <label>Nombre de boutons<input type="number" min="1" max="16" value={count} required onChange={e=>setCount(e.target.value)}/></label>
          <label>Diamètre (cm)<input type="number" min=".3" max="6" step="any" value={diameter} required onChange={e=>setDiameter(e.target.value)}/></label>
          <label>Croisure totale (cm)<input type="number" max="12" min=".1" step="any" value={overlap} required onChange={e=>setOverlap(e.target.value)}/></label>
        </div>}
      </fieldset>
      {cut?.linings?.map(lining=><small key={lining.pieceId}>{lining.split ? "La doublure sera coupée et rattachée aux deux pans." : "La doublure restera entière sur le pan qu’elle recouvre."}</small>)}
      {!!cut?.releasedConstraints && <p className="opening-notice">Contraintes entre les deux futurs pans qui seront libérées · {cut.releasedConstraints}</p>}
      {(invalid || problem) && <p className="inline-error" role="alert">{invalid || problem}</p>}
      <div className="dialog-actions"><button type="button" className="outline" disabled={busy} onClick={close}>Annuler</button>
        <button type="submit" className="primary" disabled={busy || !!invalid}>{busy ? "Vérification du patron…" : zipOnly ? "Prévisualiser le zip" : "Créer les deux pans"}</button></div>
    </form>
  </Dialog>;
}
