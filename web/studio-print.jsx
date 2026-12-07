import React, { useEffect, useId, useState } from "react";
import { ChevronDown, FileText, Grid2X2, Minus, Plus, Scan } from "lucide-react";
import { NumberField } from "./panels";
import { pieceMaterials, materialNames } from "./fabric-zones";
import { useCutSwatches } from "./pattern-cloth";
import { PleatGuides } from "./pleat-guides";
import "./studio-print.css";

const layers=[["allowance","Bande de marge"],["seam","Ligne de couture"],["marks","Repères de montage"],["labels","Annotations"]];
const pts=points=>points.map(pair=>pair.join(",")).join(" ");
const path=points=>"M"+points.map(pair=>pair.join(" ")).join(" L")+" Z";

export function StudioPrintOptions({settings,edit}) {
  const change=(key,value)=>edit(old=>({...old,settings:{...old.settings,[key]:value}}));
  return <section className="print-options" aria-label="Réglages d’impression">
    <label className="print-field">Format des gabarits<select value={settings.printFormat ?? "A4"} onChange={e=>change("printFormat",e.target.value)}>
      <option value="A4">A4 · mosaïque à 100 %</option><option value="A0">A0 · traceur</option>
      <option value="planche">Planche unique · tous les gabarits</option>
    </select></label>
    <fieldset><legend>Tracés imprimés</legend>
      <span className="print-cut-key"><i data-key="cut"/>Contour de découpe</span>
      {layers.map(([key,label])=><label key={key} className="print-layer">
        <input type="checkbox" checked={settings.printLayers?.[key]!==false} onChange={e=>{
          const checked=e.target.checked;
          edit(old=>({...old,settings:{...old.settings,printLayers:{...old.settings.printLayers,[key]:checked}}}));
        }}/><i data-key={key} aria-hidden="true"/>{label}</label>)}
      <label className="print-layer"><input type="checkbox" checked={!!settings.printFabric} onChange={e=>change("printFabric",e.target.checked)}/>Couleurs et motifs du tissu</label>
    </fieldset>
  </section>;
}

function placeLabels(marks,left,width) {
  const occupied=[];
  return marks.map(mark=>{
    if(!mark.label || !mark.points?.length)return null;
    const label=mark.printLabel ?? mark.label;
    const [x,y]=mark.points[0];
    const start=x<left+width/2;
    const size=.40*label.length+.3;
    const x0=start ? x : x-size, x1=start ? x+size : x;
    let baseline=y-.45;
    while(occupied.some(box=>box.x0<x1 && box.x1>x0 && Math.abs(box.y-baseline)<1.1))baseline-=1.1;
    occupied.push({x0,x1,y:baseline});
    return {x,y:baseline,anchor:start ? "start" : "end",label};
  });
}

function PrintDrawing({piece,cut,material,project,zoom,grid,focusIndex}) {
  const arrowId=useId().replace(/:/g,"")+"-grain";
  const settings=project.settings, flags=settings.printLayers ?? {};
  const contour=cut?.net ? piece.seam : piece.points;
  const xs=contour.map(p=>p[0]),ys=contour.map(p=>p[1]);
  const x=Math.min(...xs),y=Math.min(...ys),width=Math.max(...xs)-x,height=Math.max(...ys)-y;
  const pad=Math.max(2,Math.max(width,height)*.13), frame=[x-pad,y-pad,width+pad*2,height+pad*2];
  const swatches=useCutSwatches(project,settings.printFabric ? [{pieceId:piece.id,material}] : []);
  const [tileWidth,tileHeight]=settings.printFormat==="A0" ? [82.1,114.9] : [19,25.7];
  const cols=Math.max(1,Math.ceil((width+.76-1)/(tileWidth-1))),rows=Math.max(1,Math.ceil((height+.76-1)/(tileHeight-1)));
  const marks=piece.marks ?? [], grain=piece.grain;
  const captions=flags.labels!==false && flags.marks!==false ? placeLabels(marks,x,width) : [];
  return <div className="print-scroll"><div className="print-scaled" style={{width:(100*zoom)+"%",height:(100*zoom)+"%"}}>
    <svg viewBox={frame.join(" ")} role="img" aria-label={"Gabarit de "+piece.name}>
      <defs><marker id={arrowId} markerUnits="userSpaceOnUse" markerWidth="1.25" markerHeight=".9" refX=".08" refY=".45" orient="auto">
        <path d="M1.05 .10L.08 .45 1.05 .80" fill="none" stroke="#4e6066" strokeWidth=".10"/></marker></defs>
      {settings.printFabric && swatches.definitions}
      <polygon className="print-cut" points={pts(contour)} fill={settings.printFabric ? swatches.fill(piece.id,material) : "#fff"}/>
      {flags.allowance!==false && !cut?.net && <path className="print-allowance" fillRule="evenodd" d={path(contour)+" "+path(piece.seam)}/>}
      {flags.seam!==false && !cut?.net && <polygon className="print-seam" points={pts(piece.seam)}/>}
      {flags.marks!==false && marks.map((mark,i)=>{
        const [p,end]=[mark.points?.[0],mark.points?.at(-1)];
        if(!p)return null;
        const kind=mark.printRole ?? mark.type;
        const role=({hem:"fold",zip:"zipper",placket:"stitch"})[kind] ?? kind,selected=i===focusIndex;
        const centre=mark.center ?? p;
        return <g key={i} className="print-mark" data-role={role} data-active={selected}>
          <title>{mark.printLabel ?? mark.label}</title>
          {role==="pleat" && mark.guides ? <PleatGuides mark={mark} detailed={flags.labels!==false}/> :
            mark.points.length===1 ? <circle cx={p[0]} cy={p[1]} r=".18"/> :
            <polyline points={pts(mark.points)}/>}
          {role==="dart" && mark.points.length===3 && <circle cx={mark.points[1][0]} cy={mark.points[1][1]} r=".16"/>}
          {role==="button" && <path d={`M${centre[0]-.27} ${centre[1]}h.54 M${centre[0]} ${centre[1]-.27}v.54`}/>}
          {role==="buttonhole" && [p,end].map(([x,y],j)=>{
            const dx=end[0]-p[0],dy=end[1]-p[1],unit=Math.hypot(dx,dy)||1;
            return <line key={j} x1={x-.17*dy/unit} y1={y+.17*dx/unit} x2={x+.17*dy/unit} y2={y-.17*dx/unit}/>;})}
          {captions[i] && (selected || focusIndex==null) && <text x={captions[i].x} y={captions[i].y}
            textAnchor={captions[i].anchor}>{captions[i].label}</text>}

        </g>;
      })}
      {grain?.length===2 && <g className="print-grain"><polyline points={pts(grain)} markerStart={"url(#"+arrowId+")"}/>
        {flags.labels!==false && <text x={grain[0][0]+.5} y={(grain[0][1]+grain[1][1])/2}>Droit-fil</text>}</g>}
      {piece.fold && <g className="print-fold"><polyline points={pts([piece.seam[0],piece.seam.at(-1)])}/>
        {flags.labels!==false && <text x={piece.seam[0][0]} y={(piece.seam[0][1]+piece.seam.at(-1)[1])/2}>Au pli</text>}</g>}
      {grid && <g className="print-pages">{Array.from({length:cols-1},(_,i)=><line key={"x"+i} x1={x-.38+(i+1)*(tileWidth-1)} x2={x-.38+(i+1)*(tileWidth-1)} y1={y-pad} y2={y+height+pad}/>)}{Array.from({length:rows-1},(_,i)=><line key={"y"+i} x1={x-pad} x2={x+width+pad} y1={y-.38+(i+1)*(tileHeight-1)} y2={y-.38+(i+1)*(tileHeight-1)}/>)}</g>}
    </svg>
  </div></div>;
}

export function StudioPrintDesk({p,draft,edit,selectedId,onSelectPiece}) {
  const [detail,setDetail]=useState(null), [chosenMaterial,setMaterial]=useState(""), [zoom,setZoom]=useState(1),[grid,setGrid]=useState(false),[focus,setFocus]=useState(null);
  const papers=draft?.pieces ?? [];
  const chosen=detail?.host===selectedId && papers.find(piece=>piece.id===detail.id);
  const piece=chosen || papers.find(p=>p.id===selectedId) || papers[0];
  const materials=piece ? pieceMaterials(piece) : [];
  const material=materials.includes(chosenMaterial) ? chosenMaterial : materials[0];
  const cut=piece?.materialCuts?.find(c=>c.material===material);
  useEffect(()=>{setZoom(1);setFocus(null);},[piece?.id,material]);
  const host=p.settings.customPieces?.find(o=>o.id===piece?.id);
  const margin=host?.allowance ?? p.settings.allowance ?? 1;
  function choose(id) {
    const next=papers.find(v=>v.id===id);
    const owner=p.settings.customPieces?.some(v=>v.id===id) ? id : next.finishSource ?? next.liningFor ?? next.id;
    setDetail({id,host:owner});onSelectPiece(owner);
  }
  return <div className="studio-print-desk">
    <div className="print-board">
      <div className="print-board-head"><FileText size={17}/>
        <select aria-label="Gabarit à prévisualiser" value={piece?.id ?? ""} onChange={e=>choose(e.target.value)}>
          {papers.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {materials.length>1 && <select aria-label="Matière du gabarit" value={material} onChange={e=>setMaterial(e.target.value)}>
          {materials.map(k=><option key={k} value={k}>{materialNames[k] ?? k}</option>)}</select>}
      </div>
      {piece ? <PrintDrawing piece={piece} cut={cut} material={material} project={p} zoom={zoom} grid={grid && p.settings.printFormat!=="planche"} focusIndex={focus}/> :
        <p className="print-empty">{draft ? "Valide une pièce dans Patron pour préparer son impression." : "Calcul du gabarit…"}</p>}
      <div className="print-board-foot"><span>{piece?.cutInstruction}</span>
        <div role="group" aria-label="Vue du gabarit">
          {p.settings.printFormat!=="planche" && <button type="button" aria-label="Afficher le découpage en feuilles" title="Découpage en feuilles" aria-pressed={grid} onClick={()=>setGrid(!grid)}><Grid2X2 size={16}/></button>}
          <button type="button" title="Réduire" aria-label="Réduire" disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.5))}><Minus size={16}/></button>
          <button type="button" title="Agrandir" aria-label="Agrandir" disabled={zoom>=4} onClick={()=>setZoom(z=>Math.min(4,z+.5))}><Plus size={16}/></button>
          <button type="button" title="Cadrer la pièce" aria-label="Cadrer la pièce" onClick={()=>setZoom(1)}><Scan size={16}/></button>
        </div></div>
    </div>
    <aside className="print-sidebar"><h2>Préparation à l’impression</h2>
      <StudioPrintOptions settings={p.settings} edit={edit}/>
      {piece && <section className="print-margin"><h3>Marge de couture</h3>
        {cut?.net ? <p>Cette couche se coupe sur la ligne de couture.</p> : host && !host.paper ?
          <NumberField key={host.id} label="Marge de la pièce" min={0} max={4} value={margin} onChange={v=>{
            if(v!==margin)edit(old=>({...old,settings:{...old.settings,customPieces:old.settings.customPieces.map(part=>part.id===host.id ? {...part,allowance:v} : part)}}));}}/> :
          <p>{host?.paper ? "Marge intégrée au contour du gabarit de référence." : "Contour de découpe calculé avec la pièce support."}</p>}
      </section>}
      {p.settings.printLayers?.marks!==false && piece?.marks?.some(m=>m.label) && <details className="print-mark-list" key={piece.id}><summary>Repères de la pièce <ChevronDown size={14}/></summary>
        {piece.marks.map((m,i)=>m.label && <button type="button" aria-pressed={focus===i} key={i} onClick={()=>setFocus(focus===i?null:i)}>{m.printLabel ?? m.label}</button>)}
      </details>}
      <p className="print-calibration">{p.settings.printFormat==="planche"
        ? "La planche réunit toutes les pièces sur une seule page à taille réelle. La règle de contrôle doit mesurer 10 cm."
        : "Le PDF comprend toutes les pièces, le plan de coupe et la notice. Imprime à 100 % et vérifie le carré de 10 × 10 cm."}</p>
    </aside>
  </div>;
}
