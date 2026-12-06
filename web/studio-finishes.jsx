import React, { useEffect, useMemo, useRef, useState } from "react";
import { removeNativeLining } from "./studio-native-lining.js";
import { discardFinishCuts } from "./studio-finish-edit.js";
import { buttonFastened, closureGeometry } from "./studio-closure-state.js";
import { ClosureControls } from "./studio-closure-controls";
import { Dialog } from "./dialogs";
import { api } from "./project";
import "./studio-finishes.css";

const names={hem:"Ourlet",pocket:"Poche plaquée",button:"Boutons",buttonhole:"Boutonnières",fly:"Braguette zippée",collar:"Col droit",lining:"Doublure"};
const placed=new Set(["pocket","button","buttonhole","fly"]);
const onEdge=type=>["collar","hem"].includes(type);
const secured=type=>["button","fly"].includes(type);
const rnd=n=>Math.round(n*100)/100;
const freshId=()=>"f-"+(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2));
const asPath=points=>"M"+points.map(p=>p.join(" ")).join(" L");
function box(points) {
  const x=points.map(p=>p[0]),y=points.map(p=>p[1]),left=Math.min(...x),top=Math.min(...y);
  return {x:left,y:top,w:Math.max(...x)-left,h:Math.max(...y)-top};
}
function anchorOf(panel,type) {
  const b=box(panel.seam);
  let y=b.y+b.h*(type==="fly"?.26:.48);
  const hits=[];
  panel.seam.forEach((p,i)=>{
    const q=panel.seam[(i+1)%panel.seam.length];
    if((p[1]>y)!==(q[1]>y)) hits.push(p[0]+(q[0]-p[0])*(y-p[1])/(q[1]-p[1]));
  });
  hits.sort((a,b)=>a-b);
  let x=b.x+b.w/2, width=0;
  for(let i=0;i+1<hits.length;i+=2)if(hits[i+1]-hits[i]>width){
    width=hits[i+1]-hits[i];x=(hits[i]+hits[i+1])/2;
  }
  return [rnd(x),rnd(y)];
}
function initial(panel,type){
  const b=box(panel.seam), f={id:freshId(),type};
  if(onEdge(type)){
    const factor=type==="hem"?1:-1;
    const scores=panel.edgePaths.map(path=>{
      const a=path[0],z=path.at(-1), y=(a[1]+z[1])/2;
      return factor*y+.12*Math.abs(z[0]-a[0]);
    });
    if(panel.fold)scores[scores.length-1]=-Infinity;
    f.edge=scores.indexOf(Math.max(...scores));
    if(type==="hem")f.depth=3;
    else f.height=3;
  }
  if(placed.has(type)){f.position=anchorOf(panel,type);f.angle=0;}
  if(type==="pocket")Object.assign(f,{width:rnd(Math.max(2,Math.min(12,b.w*.38))),height:rnd(Math.max(2,Math.min(14,b.h*.4))),depth:2,shape:"square"});
  if(["button","buttonhole"].includes(type))Object.assign(f,{count:1,diameter:1.5,length:1.8,spacing:5});
  if(type==="fly")Object.assign(f,{width:3,length:rnd(Math.max(4,Math.min(14,b.h*.45)))});
  return f;
}
function hasLining(raw,draft) {
  const p=raw.paper;
  return draft.pieces.some(p=>p.id===raw.id && p.nativeLiningId) || raw.finishes?.some(f=>f.type==="lining") || p?.material==="lining" || p?.materialCuts?.some(c=>c.material==="lining") ||
    (p?.material && p.material!=="fabric") || (p?.materialCuts?.length>0 && !p.materialCuts.some(c=>c.material==="fabric"));
}
function Fields({label,value,update,min,max,step="any",unit="cm"}) {
  return <label>{label}{unit && " ("+unit+")"}<input type="number" step={step} min={min} max={max} value={value ?? ""}
    onChange={event=>update(event.target.value==="" ? "" : event.target.valueAsNumber)}/></label>;
}
function Sheet({panel,finish,update,target=false,compact=false,tapeStart=null}) {
  const svg=useRef(null);
  const bounds=box([...panel.points,...panel.seam]);
  const margin=Math.max(bounds.w,bounds.h)*.07+1;
  const paths=panel.finishMarks?.flatMap(f=>f.paths.map(path=>({...path,selected:f.id===finish?.id || f.id.endsWith(":"+finish?.id)}))) ?? [];
  const edge=onEdge(finish?.type) && !target;
  function point(event) {
    if(!placed.has(finish?.type) || !update) return;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.current.getScreenCTM().inverse());
    update([rnd(p.x),rnd(p.y)]);
  }
  return <svg ref={svg} className="studio-finish-sheet" data-edit={!!update} data-compact={compact}
    role="img" aria-label={(target?"Pièce en regard":"Patron de finition")+" · "+panel.name}
    viewBox={[bounds.x-margin,bounds.y-margin,bounds.w+2*margin,bounds.h+2*margin].join(" ")} onClick={point}>
    <path d={asPath(panel.points)+" Z"} className="finish-cut"/><path d={asPath(panel.seam)+" Z"} className="finish-seam"/>
    {(compact?panel.marks:[]).map((mark,i)=><path key={i} d={asPath(mark.points)} className="finish-ink"/>)}
    {paths.map((path,i)=><path key={i} d={asPath(path.points)} className="finish-ink" data-selected={path.selected}/>)}
    {tapeStart && <circle cx={tapeStart[0]} cy={tapeStart[1]} r={margin*.22} fill="#35644a"/>}
    {edge && panel.edgePaths.map((path,i)=><path key={i} d={asPath(path)} className="finish-edge"
      data-active={(finish.edges ?? [finish.edge]).includes(i)} onClick={event=>{event.stopPropagation();update(i);}}><title>Bord {i+1}</title></path>)}
  </svg>;
}

function Editor({project,draft,piece,onApply,close}) {
  const raw=project.settings.customPieces, others=raw.filter(p=>p.id!==piece.id&&p.closed!==false);
  const panel=draft.pieces.find(p=>p.id===piece.id);
  const [definition,setDefinition]=useState(()=>initial(panel,piece.paper || piece.finishes?.some(f=>f.type==="hem") ? "button":"hem")), [extraIds,setExtraIds]=useState([]);
  const [editing,setEditing]=useState(false),[preview,setPreview]=useState(null), [waiting,setWaiting]=useState(false),[error,setError]=useState("");
  const [targetView,setTargetView]=useState(false);
  const [drawingTape,setDrawingTape]=useState(false), [tapeStart,setTapeStart]=useState(null);
  const id=definition.id, type=definition.type, current=piece.finishes ?? [];
  const hostTarget=definition.target && draft.pieces.find(p=>p.id===definition.target.pieceId);
  const change=patch=>setDefinition(f=>({...f,...patch}));
  function stopTape(){setDrawingTape(false);setTapeStart(null);}
  function choose(kind,entry) {
    stopTape();
    setDefinition(entry ?? initial(panel,kind));setEditing(!!entry);setExtraIds([]);setTargetView(false);setError("");
  }
  function changeEdge(index){const {edges,...rest}=definition;setDefinition({...rest,edge:index});}
  const candidate=useMemo(()=>{
    const pieces=raw.map(p=>{
      if(p.id===piece.id) return {...p,finishes:editing
        ? (p.finishes ?? []).map(f=>f.id===id?definition:f) : [...(p.finishes ?? []),definition]};
      if(type==="lining" && extraIds.includes(p.id))return {...p,finishes:[...(p.finishes ?? []),{type,id}]};
      return p;
    });
    return {...project,settings:{...project.settings,customPieces:pieces}};
  },[project,piece,id,definition,editing,extraIds]);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>api("pattern","POST",candidate,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setPreview({candidate,result});})
      .catch(e=>{if(!controller.signal.aborted)setPreview({candidate,error:e.message});}),120);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[candidate]);
  const active=preview?.candidate===candidate ? preview : null, result=active?.result;
  const shown=(result?.pieces ?? []).find(p=>p.id===(targetView && hostTarget ? hostTarget.id : piece.id))
    ?? (targetView && hostTarget || panel);
  const parts=result?.pieces.filter(p=>p.finishSource===piece.id && p.finishId===id) ?? [];
  const importedLiner=draft.pieces.find(p=>p.id===panel.nativeLiningId);
  const nativeLined = importedLiner || (piece.paper?.materialCuts?.some(c=>c.material==="fabric") && piece.paper.materialCuts.some(c=>c.material==="lining"));
  async function removeNative() {
    if(waiting)return;
    setWaiting(true);setError("");
    try {
      const next=removeNativeLining(project,piece,panel.nativeLiningId);
      const calculated=await api("pattern","POST",next);
      if(await onApply(discardFinishCuts(next,draft,calculated))!==false)close();
    } catch(e){setError(e.message);} finally{setWaiting(false);}
  }
  const currentEdge=(definition.edges ?? [definition.edge])[0];
  const finishedSelect=Array.from({length:panel.edgePaths.length},(_,i)=>(currentEdge+i)%panel.edgePaths.length);
  async function apply(remove=false) {
    if(waiting || !remove && !result)return;
    setWaiting(true);setError("");
    try {
      let next=candidate, calculated=result;
      if(remove) {
        next={...project,settings:{...project.settings,customPieces:raw.map(p=>p.id===piece.id ? {...p,finishes:current.filter(f=>f.id!==id)}:p)}};
        calculated=await api("pattern","POST",next);
      }
      if(await onApply(discardFinishCuts(next,draft,calculated))!==false)close();
    } catch(e){setError(e.message);}
    finally{setWaiting(false);}
  }
  function setTarget(pieceId) {
    stopTape();
    setTargetView(!!pieceId);
    if(!pieceId){const {target,...rest}=closureGeometry(definition);setDefinition(rest);return;}
    const target=draft.pieces.find(p=>p.id===pieceId);
    change({target:{pieceId,position:anchorOf(target,type),angle:0},closed:true});
  }
  function setPosition(point) {
    if(targetView && hostTarget)change({target:{...definition.target,position:point}});
    else change({position:point});
  }
  const editingTarget=targetView && !!hostTarget, positioned=editingTarget ? definition.target : definition;
  const pairedRow=type==="button" && editingTarget && definition.target.holeId;
  const holeRows=raw.find(p=>p.id===hostTarget?.id)?.finishes?.filter(f=>f.type==="buttonhole") ?? [];
  function drawTape(point) {
    if(!tapeStart){setTapeStart(point);return;}
    const dx=point[0]-tapeStart[0], dy=point[1]-tapeStart[1], length=Math.hypot(dx,dy);
    if(length<.1){setError("Écarte les deux points pour orienter le ruban.");return;}
    if(!editingTarget && (length<4 || length>36)){setError("Place la fin du premier ruban entre 4 et 36 cm de son début.");return;}
    const direction=positioned.direction ?? 1;
    const tape={position:tapeStart,angle:rnd(Math.atan2(-dx*direction,dy*direction)*180/Math.PI)};
    if(editingTarget)change({target:{...definition.target,...tape}});
    else change({...tape,length:rnd(length)});
    stopTape();setError("");
  }
  function changeNumber(key,value) {
    if(key==="count" && Array.isArray(definition.buttonStates) && Number.isInteger(value) && value>=1 && value<=16)
      change({count:value,buttonStates:Array.from({length:value},(_,i)=>buttonFastened(definition,i))});
    else change({[key]:value});
  }
  const number=(key,label,min,max,unit="cm",step="any")=><Fields key={key} label={label} min={min} max={max} unit={unit} step={step}
    value={definition[key]} update={v=>changeNumber(key,v)}/>;
  return <div className="studio-finish-editor">
    {nativeLined && <div className="finish-native"><span>{importedLiner ? "Gabarit de doublure du modèle · "+importedLiner.name : "Ce gabarit comprend déjà une coupe en doublure."}</span>
      <button type="button" className="outline" disabled={waiting} onClick={removeNative}>Retirer la doublure du patron</button></div>}
    {current.length>0 && <div className="finish-existing" role="group" aria-label="Finitions de la pièce">
      {current.map((f,i)=><button type="button" key={f.id} aria-pressed={editing&&id===f.id} onClick={()=>choose(f.type,f)}>{names[f.type]} {i+1}</button>)}
      <button type="button" aria-pressed={!editing} onClick={()=>choose(piece.paper || current.some(f=>f.type==="hem")?"button":"hem")}>+ Nouvelle finition</button></div>}
    <div className="finish-columns"><div className="finish-settings">
      <label>Finition<select value={type} onChange={e=>choose(e.target.value,editing ? {...initial(panel,e.target.value),id}:null)}>{Object.entries(names).map(([v,n])=>
        <option key={v} value={v} disabled={v==="lining"&&hasLining(piece,draft)&&!(editing&&type==="lining")}>{n}</option>)}</select></label>
      {onEdge(type) && <div className="finish-nums"><label>Premier bord<select value={currentEdge} onChange={e=>changeEdge(+e.target.value)}>
        {panel.edgePaths.map((path,i)=><option key={i} value={i}>Bord {i+1} · {rnd(panel.edgeLengths[i])} cm</option>)}</select></label>
        <label>Dernier bord<select value={(definition.edges ?? [definition.edge]).at(-1)} onChange={e=>{
          const end=finishedSelect.indexOf(+e.target.value);change({edges:finishedSelect.slice(0,end+1)});
        }}>{finishedSelect.map(i=><option key={i} value={i}>Bord {i+1}</option>)}</select></label></div>}
      {type==="hem" && number("depth","Profondeur du rentré",.3,12)}
      {type==="collar" && <div className="finish-nums">{number("height","Hauteur du pied",1,12)}
        <Fields label="Rabattement du tombant" value={definition.foldAngle ?? 155} min={0} max={180}
          unit="°" update={foldAngle=>change({foldAngle})}/></div>}
      {type==="pocket" && <><label>Forme de poche<select value={definition.shape} onChange={e=>change({shape:e.target.value})}>
        <option value="square">Rectangulaire</option><option value="round">Fond arrondi</option><option value="point">Fond en pointe</option></select></label>
        <div className="finish-nums">{number("width","Largeur",2,60)}{number("height","Hauteur",2,65)}{number("depth","Rentré du haut",.5,6)}</div></>}
      {type==="fly" && <div className="finish-nums">{number("length","Longueur de glissière",4,36)}{number("width","Largeur du parement",1.5,8)}</div>}
      {["button","buttonhole"].includes(type) && <div className="finish-nums">{type==="button"?number("diameter","Diamètre",.3,6):number("length","Longueur de fente",.3,10)}
        {number("count","Nombre",1,16,"","1")}{definition.count>1 && number("spacing","Entraxe",.5,40)}</div>}
      {secured(type)&&<label>Pièce en regard<select value={definition.target?.pieceId ?? ""} onChange={e=>setTarget(e.target.value)}>
        <option value="">Aucune liaison</option>{others.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      {hostTarget && <><label>Positionner sur<select value={editingTarget?"target":"source"} onChange={e=>{stopTape();setTargetView(e.target.value==="target");}}>
        <option value="source">{piece.name}</option><option value="target">{hostTarget.name} · en regard</option></select></label>
        {type==="button" && <label>Boutonnières en regard<select value={definition.target.holeId ?? ""} onChange={e=>{
          const {holeId,...target}=definition.target;
          change({target:e.target.value ? {...target,holeId:e.target.value} : {...target,position:target.position ?? anchorOf(hostTarget,type)}});
          setTargetView(true);
        }}><option value="">Créer les boutonnières correspondantes</option>
          {holeRows.map((row,i)=><option value={row.id} key={row.id} disabled={(row.count??1)!==(definition.count??1)}>
            Rangée {i+1} · {row.count??1} boutonnière(s)</option>)}</select></label>}
        <ClosureControls finish={definition} label="À l’essayage" change={change}/></>}
      {type==="fly" && <button type="button" className="outline" aria-pressed={drawingTape} onClick={()=>{
        if(drawingTape)stopTape();else {setDrawingTape(true);setError("");}
      }}>{drawingTape ? "Annuler le tracé du ruban" : editingTarget ? "Tracer le second ruban" : "Tracer le premier ruban"}</button>}
      {placed.has(type) && !pairedRow && <div className="finish-nums">
        {["X","Y"].map((axis,i)=><Fields key={axis} label={axis} value={positioned.position[i]} min={-250} max={250}
          update={value=>setPosition(positioned.position.map((n,k)=>i===k?value:n))}/>)}
        <Fields label="Orientation" unit="°" value={positioned.angle??0} min={-360} max={360} update={angle=>editingTarget
          ? change({target:{...definition.target,angle}}) : change({angle})}/></div>}
      {type==="lining" && <><p>La doublure suit le contour de la pièce avec ses marges et son droit-fil. Son plan de coupe utilise la matière Doublure.</p>
        {!editing && others.filter(p=>!hasLining(p,draft)).length>0 && <fieldset><legend>Doubler aussi</legend>{others.filter(p=>!hasLining(p,draft)).map(p=>
          <label className="finish-check" key={p.id}><input type="checkbox" checked={extraIds.includes(p.id)} onChange={e=>setExtraIds(e.target.checked ? [...extraIds,p.id] : extraIds.filter(id=>id!==p.id))}/>{p.name}</label>)}</fieldset>}</>}
    </div><div className="finish-preview"><Sheet panel={shown} finish={definition} target={editingTarget}
      tapeStart={tapeStart} update={drawingTape?drawTape:onEdge(type)?changeEdge:placed.has(type)&&!pairedRow?setPosition:null}/>
      <p>{drawingTape ? (!tapeStart ? "Clique sur le haut du ruban." : editingTarget ? "Clique vers la base. La longueur suit le premier ruban." : "Clique sur la base de la glissière.") :
        (editingTarget?"En regard · ":"")+shown.name+(onEdge(type)?" · clique sur un bord":placed.has(type)&&!pairedRow?" · clique pour placer la finition":"")}</p>
      {parts.length>0 && <div className="finish-parts">{parts.map(p=><figure key={p.id}><Sheet compact panel={p}/><figcaption>{p.name} · ×{p.quantity}</figcaption></figure>)}</div>}
    </div></div>
    {(error || active?.error) && <p role="alert" className="inline-error">{error || active.error}</p>}
    <div className="dialog-actions">{editing && <button type="button" className="outline" disabled={waiting} onClick={()=>apply(true)}>Supprimer la finition</button>}
      <button type="button" className="primary" disabled={!result||waiting||drawingTape} onClick={()=>apply()}>{editing?"Enregistrer la finition":"Ajouter au patron"}</button></div>
  </div>;
}

export function StudioFinishes({project,draft,pieceId,onApply,close}) {
  const options=project.settings.customPieces.filter(p=>p.closed!==false && draft?.pieces?.some(d=>d.id===p.id));
  const [id,setId]=useState(pieceId);
  const piece=options.find(p=>p.id===id) ?? options[0];
  return <Dialog title="Finitions et doublure" close={close} wide><div className="studio-finish-editor">
    {piece ? <><label>Pièce support<select value={piece.id} onChange={e=>setId(e.target.value)}>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <Editor key={piece.id} project={project} draft={draft} piece={piece} onApply={onApply} close={close}/></>
      : <p>Ferme le contour d’une pièce pour y ajouter une finition.</p>}</div></Dialog>;
}
