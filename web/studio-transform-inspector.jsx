import React, { useState } from "react";
import { Scaling } from "lucide-react";
import { Dialog } from "./dialogs";
import { draftPartStroke } from "./studio-sketch-stroke-edit.js";
import { edgePath, piecePath } from "./custom-drawing-geometry.js";
import { internalLinePath } from "./studio-shapes.js";
import { mirrorTransform, selectionBounds, sizeTransform, transformSelection } from "./studio-transform.js";
import "./studio-transform.css";

const format = value => String(Math.round(value * 10000) / 10000);
const numeric = text => text.trim() === "" ? NaN : Number(text.replace(",","."));

function selectionPath(piece,selected) {
  if(selected?.kind==="draftEdge")return edgePath(draftPartStroke(piece,selected),selected.index);
  if (selected?.kind === "edge") return edgePath(piece,selected.index);
  if (selected?.kind === "internal") return internalLinePath(piece.internalLines[selected.index]);
  return piecePath(piece);
}

function Preview({path,box,matrix,axis,position}) {
  const {x,y,width,height} = box;
  const {sx,sy,dx,dy} = matrix ?? {sx:1,sy:1,dx:0,dy:0};
  const xx = [x, x+width, x*sx+dx, (x+width)*sx+dx];
  const yy = [y, y+height, y*sy+dy, (y+height)*sy+dy];
  if (axis && Number.isFinite(position)) (axis==="vertical" ? xx : yy).push(position);
  const x0 = Math.min(...xx), y0 = Math.min(...yy), x1 = Math.max(...xx), y1 = Math.max(...yy);
  const pad = Math.max(1,(x1-x0)*.10,(y1-y0)*.10);
  return <figure className="studio-transform-preview">
    <svg viewBox={[x0-pad,y0-pad,(x1-x0)+2*pad,(y1-y0)+2*pad].join(" ")} role="img" aria-label="Aperçu de la transformation">
      {matrix && axis && <line className="transform-axis" {...(axis==="vertical"
        ? {x1:position,x2:position,y1:y0-pad,y2:y1+pad} : {y1:position,y2:position,x1:x0-pad,x2:x1+pad})}/>}
      {matrix && <path d={path} transform={'matrix('+[sx,0,0,sy,dx,dy].join(' ')+')'} className="transform-after"/>}
      <path d={path} className="transform-before"/>
    </svg>
    <figcaption><span>Original</span><span>Résultat</span>{axis && <span>Axe</span>}</figcaption>
  </figure>;
}

function TransformDialog({piece,selection,busy,onSave,onMirrorCopy,close,error,box}) {
  const [mode, setMode] = useState("size"), [locked, setLocked] = useState(true);
  const [width,setWidth] = useState(format(box.width)), [height,setHeight] = useState(format(box.height));
  const [axis,setAxis] = useState("vertical");
  const middle = direction => direction==="vertical" ? box.x+box.width/2 : box.y+box.height/2;
  const [position,setPosition] = useState(format(middle("vertical")));
  const [warning,setWarning] = useState(""), [attempted,setAttempted] = useState(false);
  const [changed, setChanged] = useState(false);
  const [master, setMaster] = useState("width");
  const [keepOriginal,setKeepOriginal] = useState(false);
  let matrix;
  try {
    let w=numeric(width), h=numeric(height);
    // Keep the full geometric ratio during commit, independently of display rounding.
    if (locked && box.width && box.height) {
      if (master==="width") h=w*box.height/box.width;
      else w=h*box.width/box.height;
    }
    matrix = mode==="size" ? sizeTransform(box,w,h) : mirrorTransform(axis,numeric(position));
  } catch { /* Incomplete dimensions have no preview or applicable result. */ }
  function changeSize(value,dim,keep=locked) {
    setWarning(""); setAttempted(false); setChanged(true); setMaster(dim);
    if (dim==="width") {
      setWidth(value);
      if (keep && box.width) setHeight(value==="" ? "" : format(numeric(value)*box.height/box.width));
    } else {
      setHeight(value);
      if (keep && box.height) setWidth(value==="" ? "" : format(numeric(value)*box.width/box.height));
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (!matrix || busy) return;
    try {
      setWarning(""); setAttempted(true);
      const next = transformSelection(piece,selection,matrix);
      const applied = mode==="mirror" && keepOriginal && onMirrorCopy
        ? await onMirrorCopy(next,matrix) : await onSave(next);
      if (applied) close();
    } catch (reason) { setWarning(reason.message); }
  }
  const subject = selection?.kind==="edge" ? "Bord "+(selection.index+1)+" · "+piece.name :
    selection?.kind==="internal" ? "Tracé interne "+(selection.index+1)+" · "+piece.name : piece.name;
  return <Dialog title="Transformer la sélection" close={()=>{if (!busy) close();}}>
    <form className="studio-transform" onSubmit={submit}>
      <p className="transform-subject">{subject}</p>
      <div className="transform-tabs" role="group" aria-label="Transformation">
        {[["size","Dimensions"],["mirror","Symétrie"]].map(([value,label])=><button type="button" key={value}
          aria-pressed={mode===value} onClick={()=>{setMode(value);setWarning("");setAttempted(false);}}>{label}</button>)}
      </div>
      <Preview path={selectionPath(piece,selection)} box={box} matrix={matrix}
        axis={mode==="mirror" ? axis : null} position={numeric(position)}/>
      {mode==="size" ? <>
        <div className="transform-fields">
          <label>Largeur (cm)<input type="number" step="any" min="0" required value={width} disabled={!box.width}
            onChange={event=>changeSize(event.target.value,"width")}/></label>
          <label>Hauteur (cm)<input type="number" step="any" min="0" required value={height} disabled={!box.height}
            onChange={event=>changeSize(event.target.value,"height")}/></label>
        </div>
        <label className="transform-lock"><input type="checkbox" checked={locked} onChange={event=>{
          const keep=event.target.checked;setLocked(keep);
          if (keep && changed) changeSize(master==="width" ? width : height,master,true);
        }}/> Conserver les proportions</label>
        <small>Le centre du tracé reste fixe.</small>
      </> : <>
        <div className="transform-fields">
          <label>Axe de symétrie<select value={axis} onChange={event=>{
            setAxis(event.target.value);setPosition(format(middle(event.target.value)));setAttempted(false);
          }}><option value="vertical">Vertical</option><option value="horizontal">Horizontal</option></select></label>
          <label>{axis==="vertical" ? "Abscisse X" : "Ordonnée Y"} de l’axe (cm)
            <input type="number" step="any" required value={position} onChange={event=>{setPosition(event.target.value);setAttempted(false);}}/></label>
        </div>
        <small>La position de l’axe se mesure dans les coordonnées de la pièce.</small>
        {onMirrorCopy && <label className="transform-lock"><input type="checkbox" checked={keepOriginal}
          onChange={event=>setKeepOriginal(event.target.checked)}/> Conserver l’original</label>}
      </>}
      {(warning || attempted && error) && <p className="inline-error" role="alert">{warning || error}</p>}
      <div className="dialog-actions"><button type="submit" className="primary" disabled={busy || !matrix || mode==="size" && !changed}>
        {mode==="size" ? "Appliquer les dimensions" : "Appliquer la symétrie"}</button></div>
    </form>
  </Dialog>;
}

export function StudioTransformInspector({piece,selection,busy,onSave,onMirrorCopy,error,visible,onClose}) {
  const [open,setOpen] = useState(false), box=selectionBounds(piece,selection);
  if (!box || (!box.width && !box.height)) return null;
  return <>{!visible && <button type="button" disabled={busy} onClick={()=>setOpen(true)}><Scaling size={14}/> Transformer</button>}
    {(open || visible) && <TransformDialog piece={piece} selection={selection} busy={busy} onSave={onSave} onMirrorCopy={onMirrorCopy} error={error}
      box={box} close={onClose ?? (()=>setOpen(false))}/>}</>;
}
