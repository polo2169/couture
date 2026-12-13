import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import { removeNativeLining } from "./studio-native-lining.js";
import { discardFinishCuts, removeStudioFinish } from "./studio-finish-edit.js";
import { FinishOptions } from "./studio-finish-options";
import { oppositeSleeve, matchSleeve } from "./studio-finish-pairs.js";
import { finishLabel, finishTypes, pearlButtonColor, pocketShapes } from "./studio-finish-types.js";
import { buttonFastened, closureGeometry } from "./studio-closure-state.js";
import { collarBackOptions, frontNecklineEdges, necklineEdge, otherFrontOptions } from "./studio-neckline.js";
import { CollarContourControls } from "./studio-collar-contour";
import { ClosureControls } from "./studio-closure-controls";
import { Dialog } from "./dialogs";
import { api } from "./project";
import "./studio-finishes.css";
import { MountControls, usePatternMount } from "./studio-mount";
import { openingPair } from "./studio-mount-path.js";

const placed=new Set(["pocket","button","buttonhole","fly"]);
const onEdge=type=>["collar","hem","cuff","topstitch","zipper"].includes(type);
const secured=type=>["button","fly","zipper"].includes(type);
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
function initial(panel,type,edgeIndex){
  const b=box(panel.seam), f={id:freshId(),type};
  if(onEdge(type)){
    const factor=type==="collar"?-1:1;
    const scores=panel.edgePaths.map(path=>{
      const a=path[0],z=path.at(-1), y=(a[1]+z[1])/2;
      return factor*y+.12*Math.abs(z[0]-a[0]);
    });
    if(panel.fold)scores[scores.length-1]=-Infinity;
    f.edge=Number.isFinite(scores[edgeIndex]) ? edgeIndex : type==="collar" ? necklineEdge(panel) : scores.indexOf(Math.max(...scores));
    if(type==="hem")Object.assign(f,{style:"single",depth:3,rows:1});
    else if(type==="cuff")Object.assign(f,{style:"band",height:5,rows:1});
    else if(type==="collar")Object.assign(f,{height:3,shape:"point",fallHeight:5.5,foldAngle:155,rows:1});
    else if(type==="topstitch")Object.assign(f,{offset:.3,spacing:.3,rows:1,color:"#a76b38"});
  }
  if(placed.has(type)){f.position=anchorOf(panel,type);f.angle=0;}
  if(type==="pocket")Object.assign(f,{width:rnd(Math.max(2,Math.min(12,b.w*.38))),height:rnd(Math.max(2,Math.min(14,b.h*.4))),depth:2,shape:"square"});
  if(["button","buttonhole"].includes(type))Object.assign(f,{count:1,diameter:1.5,length:1.8,spacing:5});
  if(type==="button")Object.assign(f,{color:pearlButtonColor,holes:4,buttonMaterial:"pearl",sewing:"cross"});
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
function EdgeRange({panel,edges,change,openChain}) {
  const first=edges[0] ?? 0, count=panel.edgePaths.length;
  const length=panel.fold ? count-1-first : count-(openChain ? 1 : 0);
  const ends=Array.from({length},(_,i)=>(first+i)%count);
  return <div className="finish-nums"><label>Premier bord<select value={edges[0] ?? ""} onChange={e=>change([+e.target.value])}>
    {!edges.length && <option disabled value="">Choisir un bord</option>}
    {panel.edgePaths.map((_,i)=>!(panel.fold && i===count-1) && <option key={i} value={i}>Bord {i+1} · {rnd(panel.edgeLengths[i])} cm</option>)}</select></label>
    <label>Dernier bord<select disabled={!edges.length} value={edges.at(-1) ?? 0} onChange={e=>change(ends.slice(0,ends.indexOf(+e.target.value)+1))}>
      {ends.map(i=><option key={i} value={i}>Bord {i+1}</option>)}</select></label></div>;
}
function Sheet({panel,finish,update,target=false,compact=false,tapeStart=null,onContourChange,mount}) {
  const svg=useRef(null);
  const bounds=box([...panel.points,...panel.seam]);
  const margin=Math.max(bounds.w,bounds.h)*.07+1;
  const paths=panel.finishMarks?.flatMap(f=>f.paths.map(path=>({...path,type:f.type,color:f.color,selected:f.id===finish?.id || f.id.endsWith(":"+finish?.id)}))) ?? [];
  const edge=!compact && onEdge(finish?.type) && (!target || finish.type==="zipper");
  function point(event) {
    if(!placed.has(finish?.type) || !update) return;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.current.getScreenCTM().inverse());
    update([rnd(p.x),rnd(p.y)]);
  }
  return <svg ref={svg} className="studio-finish-sheet" data-edit={!!update} data-compact={compact}
    role={onContourChange ? "group" : "img"} aria-label={(target?"Pièce en regard":"Patron de finition")+" · "+panel.name}
    viewBox={[bounds.x-margin,bounds.y-margin,bounds.w+2*margin,bounds.h+2*margin].join(" ")} onClick={point}>
    <path d={asPath(panel.points)+" Z"} className="finish-cut"/><path d={asPath(panel.seam)+" Z"} className="finish-seam"/>
    {(compact?panel.marks:[]).filter(m=>m.points?.length).map((mark,i)=><path key={i} d={asPath(mark.points)} className="finish-ink" data-role={mark.printRole ?? mark.type}><title>{mark.label}</title></path>)}
    {paths.map((path,i)=><path key={i} d={asPath(path.points)} className="finish-ink" data-role={path.role} data-finish={path.type}
      data-selected={path.selected} style={path.color ? {"--finish-color":path.color} : undefined}><title>{path.label}</title></path>)}
    {tapeStart && <circle cx={tapeStart[0]} cy={tapeStart[1]} r={margin*.22} fill="#35644a"/>}
    {edge && panel.edgePaths.map((path,i)=>!(panel.fold && i===panel.edgePaths.length-1) && <path key={i} d={asPath(path)} className="finish-edge"
      data-active={(finish.edges ?? [finish.edge]).includes(i)} onClick={event=>{
        event.stopPropagation();
        if(!mount){update(i);return;}
        const matrix=svg.current.getScreenCTM();
        const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
        mount.pick(panel.id,[p.x,p.y],i,{shiftKey:event.shiftKey,unit:1/matrix.a});
      }}><title>Bord {i+1}</title></path>)}
    {mount?.start?.pieceId===panel.id && <circle cx={mount.start.point[0]} cy={mount.start.point[1]} r={margin*.23} fill="#007c9c"/>}
    {onContourChange && <CollarContourControls cut={panel} finish={finish}
      unit={Math.max((bounds.w+2*margin)/210,(bounds.h+2*margin)/65)} onChange={onContourChange}/>}
  </svg>;
}

function Editor({project,draft,piece,finishId,edgeIndex,docked,planPick,onApply,onPreview,close,
  initialType,seed,switchSource,onGuide,split,prepared}) {
  const raw=project.settings.customPieces, others=raw.filter(p=>p.id!==piece.id && p.closed!==false && draft.pieces.some(d=>d.id===p.id));
  const panel=draft.pieces.find(p=>p.id===piece.id);
  const otherPanels=others.map(p=>draft.pieces.find(d=>d.id===p.id));
  function newFinish(kind,edge=edgeIndex){
    const finish=initial(panel,kind,edge);
    if(kind==="zipper"){
      const pair=openingPair(panel,otherPanels);
      if(pair && (edge==null || pair.edges.includes(edge)))return {id:finish.id,type:kind,...pair};
      return edge==null ? {id:finish.id,type:kind,edges:[]} : finish;
    }
    if(kind!=="collar")return finish;
    const suggested=frontNecklineEdges(panel,otherPanels,project.settings);
    if(Number.isInteger(edge) && !suggested.includes(edge))return finish;
    if(suggested.length===1)finish.edge=suggested[0];
    else {delete finish.edge;finish.edges=suggested;}
    const [option]=collarBackOptions(panel,suggested,otherPanels,project.settings);
    const mount=project.settings.customMounts?.[panel.id];
    const front=(mount?.face==="front" && (!mount.zone || mount.zone==="torso")) ||
      /(?:^|[\s_-])(devant|front)(?:$|[\s_-])/i.test(panel.name+" "+panel.id);
    return {...finish,...((option?.score>=4 || front && option?.score>0) && newMount(option,suggested))};
  }
  const existing=piece.finishes?.find(f=>f.id===finishId);
  const hems=piece.finishes?.filter(f=>f.type==="hem" || f.type==="cuff") ?? [];
  const sleeve=["leftArm","rightArm"].includes(project.settings.customMounts?.[panel.id]?.zone);
  const firstType=Number.isInteger(edgeIndex)
    ? (hems.some(f=>(f.edges ?? [f.edge]).includes(edgeIndex)) ? "topstitch" : "hem")
    : sleeve && !hems.length ? "cuff" : piece.paper || hems.length ? "button" : "hem";
  const [definition,setDefinition]=useState(()=>existing ?? seed?.definition ?? newFinish(initialType ?? firstType)), [extraIds,setExtraIds]=useState([]);
  const [editing,setEditing]=useState(!!existing),[preview,setPreview]=useState(null), [waiting,setWaiting]=useState(false),[error,setError]=useState("");
  const [targetView,setTargetView]=useState(!!seed || definition.type==="zipper" && Number.isInteger(edgeIndex) && !definition.target);
  const mountBox=useRef(null),optionsBox=useRef(null),partsBox=useRef(null);
  const [collarView,setCollarView]=useState("source");
  const [drawingTape,setDrawingTape]=useState(false), [tapeStart,setTapeStart]=useState(null);
  const id=definition.id, type=definition.type, current=piece.finishes ?? [];
  const hostTarget=definition.target && draft.pieces.find(p=>p.id===definition.target.pieceId);
  const frontEdges=definition.edges ?? [definition.edge];
  const backs=type==="collar" ? collarBackOptions(panel,frontEdges,otherPanels,project.settings) : [];
  const back=definition.backNeck && backs.find(b=>b.panel.id===definition.backNeck.pieceId)?.panel;
  const backEdges=definition.backNeck && (definition.backNeck.edges ?? [definition.backNeck.edge]);
  const frontOptions=otherFrontOptions(panel,frontEdges,back,backEdges,otherPanels,project.settings);
  const otherFront=definition.otherFront && frontOptions.find(f=>f.panel.id===definition.otherFront.pieceId)?.panel;
  const editingBack=collarView==="backNeck" && !!back, editingOther=collarView==="otherFront" && !!otherFront;
  const neckRef=editingBack ? definition.backNeck : editingOther ? definition.otherFront : null;
  const change=patch=>setDefinition(f=>({...f,...patch}));
  function stopTape(){setDrawingTape(false);setTapeStart(null);}
  function choose(kind,entry) {
    stopTape();
    setDefinition(entry ?? newFinish(kind));setEditing(!!entry);setExtraIds([]);setAlignHoles(false);setTargetView(false);setCollarView("source");setError("");
  }
  function changeEdges(edges,side=neckRef ? collarView : "source"){
    if(side!=="source") change({[side]:{...definition[side],edges}});
    else {
      const {edge:previousEdge,edges:previousRun,...rest}=definition;
      setDefinition({...rest,...(edges.length===1 ? {edge:edges[0]} : {edges})});
    }
  }
  function newMount(option,edges=frontEdges){
    if(!option)return {};
    const second=otherFrontOptions(panel,edges,option.panel,option.edges,otherPanels,project.settings)[0];
    return {backNeck:{pieceId:option.panel.id,edges:option.edges},
      ...(second?.score && {otherFront:{pieceId:second.panel.id,edges:second.edges}})};
  }
  function selectBack(option) {
    const {backNeck,otherFront,...rest}=definition;
    setDefinition({...rest,...newMount(option)});
    setCollarView(option ? "backNeck" : "source");
  }
  function selectOtherFront(option){
    const {otherFront,...rest}=definition;
    setDefinition(option ? {...rest,otherFront:{pieceId:option.panel.id,edges:option.edges}} : rest);
    setCollarView(option ? "otherFront" : "source");
  }
  const pair=oppositeSleeve(project.settings,draft.pieces,panel,definition);
  const [sleeveId]=useState(freshId);
  const paired=pair && extraIds.includes(pair.piece.id);
  const pairedHole=type==="button" && definition.target?.holeId &&
    raw.find(p=>p.id===definition.target.pieceId)?.finishes?.find(f=>f.id===definition.target.holeId);
  const [alignHoles,setAlignHoles]=useState(false);
  const mount=usePatternMount({definition,setDefinition,panel,draft,settings:project.settings,editing,
    targetView,setTargetView,collarView,setCollarView,switchSource,onGuide,close,waiting,seed});
  const replaceSeam=!!(mount?.zip && mount.canReplace && mount.replace);
  const candidate=useMemo(()=>{
    const changedHole=editing && piece.finishes?.find(f=>f.id===id)?.type==="buttonhole" && type!=="buttonhole";
    const detached=changedHole ? removeStudioFinish(project,piece.id,id).settings.customPieces : raw;
    const pieces=detached.map(p=>{
      if(p.id===piece.id) return {...p,finishes:editing
        ? piece.finishes.map(f=>f.id===id?definition:f) : [...(p.finishes ?? []),definition]};
      if(paired && p===pair.piece)return matchSleeve(p,pair.existing,definition,sleeveId);
      if(pairedHole && alignHoles && p.id===definition.target.pieceId){
        return {...p,finishes:p.finishes.map(f=>f!==pairedHole ? f : {...f,
          count:definition.count ?? 1,spacing:definition.spacing ?? 5,length:+((Number(definition.diameter) || 1.5)+.3).toFixed(2)})};
      }
      if(type==="lining" && extraIds.includes(p.id))return {...p,finishes:[...(p.finishes ?? []),{type,id}]};
      return p;
    });
    return {...project,settings:{...project.settings,customPieces:pieces,
      ...(replaceSeam && {customSeams:project.settings.customSeams.filter(s=>!mount.conflicts.includes(s))})}};
  },[project,piece,id,definition,editing,extraIds,paired,alignHoles,sleeveId,replaceSeam]);
  // Slider travel changes the fastening, not the paper or its triangulation.
  const zipper=type==="zipper" || type==="fly";
  const needsPanel=!!(mount?.incomplete || mount?.problem);
  const patternKey=zipper ? JSON.stringify([closureGeometry(definition),replaceSeam]) : candidate;
  useEffect(()=>{
    if(needsPanel)return;
    const controller=new AbortController();
    const timer=setTimeout(()=>api("pattern","POST",candidate,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setPreview({patternKey,project,result});})
      .catch(e=>{if(!controller.signal.aborted)setPreview({patternKey,project,error:e.message});}),120);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[patternKey,project,needsPanel]);
  const active=!needsPanel && preview?.patternKey===patternKey && preview.project===project ? preview : null, result=active?.result;
  const previewListener=useRef(onPreview);
  previewListener.current=onPreview;
  useEffect(()=>{
    if(result) previewListener.current?.({project:candidate,draft:result,pieceId:piece.id,finishId:id,
      moveZipper:zipper ? (owner,finishId,value)=>{
        if(piece.id===owner && finishId===id)setDefinition(f=>f.id===id ? {...f,zipPosition:value} : f);
      } : undefined,
      retouchCollar:type==="collar" ? contourEdits=>setDefinition(current=>current.id===id ? {...current,contourEdits} : current) : undefined});
    else if(needsPanel || active?.error) previewListener.current?.(null);
  },[candidate,result,active?.error,piece.id,id,type,needsPanel]);
  useEffect(()=>()=>previewListener.current?.(null),[]);
  const viewed=editingBack ? back : editingOther ? otherFront : targetView && hostTarget ? hostTarget : panel;
  const shown=result?.pieces.find(p=>p.id===viewed.id) ?? viewed;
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
  async function apply(remove=false) {
    if(waiting || !remove && !result)return;
    setWaiting(true);setError("");
    try {
      let next=candidate, calculated=result;
      if(remove) {
        next=removeStudioFinish(project,piece.id,id);
        calculated=await api("pattern","POST",next);
      }
      if(await onApply(discardFinishCuts(next,draft,calculated),remove ? null : {pieceId:piece.id,finishId:id})!==false)close();
    } catch(e){setError(e.message);}
    finally{setWaiting(false);}
  }
  function setTarget(pieceId, pickedEdge) {
    stopTape();
    setTargetView(!!pieceId);
    if(!pieceId){
      const {target,...rest}=zipper ? definition : closureGeometry(definition);
      if(mount?.zip)mount.commit(rest,"source");
      else setDefinition(rest);
      return;
    }
    const target=draft.pieces.find(p=>p.id===pieceId);
    if(type==="zipper"){
      const length=frontEdges.reduce((sum,i)=>sum+panel.edgeLengths[i],0);
      const available=target.edgeLengths.map((len,i)=>({i,delta:Math.abs(len-length)}))
        .filter(({i})=>!(target.fold && i===target.edgeLengths.length-1));
      const edge=pickedEdge ?? available.sort((a,b)=>a.delta-b.delta)[0]?.i;
      if(edge==null){setError("Choisis un pan avec un bord disponible.");return;}
      mount.applyRoute("target",pieceId,{edges:[edge]});
      return;
    }
    change({target:{pieceId,position:anchorOf(target,type),angle:0},closed:true});
  }
  function setPosition(point) {
    if(targetView && hostTarget)change({target:{...definition.target,position:point}});
    else change({position:point});
  }
  const editingTarget=targetView && !!hostTarget, positioned=editingTarget ? definition.target : definition;
  const zipTarget=type==="zipper" && editingTarget;
  function changeShownEdges(edges) {
    if(mount?.zip)mount.applyRoute(zipTarget?"target":"source",viewed.id,{edges});
    else changeEdges(edges);
  }
  const shownDefinition=neckRef ? {...definition,edges:neckRef.edges ?? [neckRef.edge]}
    : zipTarget ? {...definition,edges:positioned.edges ?? [positioned.edge]} : definition;
  const pairedRow=type==="button" && editingTarget && definition.target.holeId;
  useImperativeHandle(planPick,()=> (pieceId,xy,edge,modifiers)=>{
    if(waiting)return;
    if(mount){mount.pick(pieceId,xy,edge,modifiers);return;}
    if(onEdge(type)){
      if(pieceId===piece.id && Number.isInteger(edge) && !(panel.fold && edge===panel.edgePaths.length-1))changeEdges([edge]);
      return;
    }
    if(!placed.has(type))return;
    const point=xy.map(rnd);
    if(drawingTape) {
      if(pieceId===(editingTarget ? hostTarget.id : piece.id))drawTape(point);
    } else if(pieceId===piece.id) {
      setTargetView(false);change({position:point});
    } else if(pieceId===hostTarget?.id && !definition.target.holeId) {
      setTargetView(true);change({target:{...definition.target,position:point}});
    }
  });
  const holeRows=raw.find(p=>p.id===hostTarget?.id)?.finishes?.filter(f=>f.type==="buttonhole") ?? [];
  const reservedRows=new Set(raw.flatMap(p=>(p.finishes ?? [])
    .filter(f=>!(p.id===piece.id && editing && f.id===id) && f.target?.pieceId===hostTarget?.id && f.target?.holeId)
    .map(f=>f.target.holeId)));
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
  const mountFirst=type==="fly" && !editing;
  const pairedControls=<>
      {secured(type)&&<label>Pièce en regard<select disabled={mount?.missing} value={definition.target?.pieceId ?? ""} onChange={e=>setTarget(e.target.value)}>
        <option value="">{type==="zipper" ? "Choisir le second pan" : "Aucune liaison"}</option>{others.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      {hostTarget && <><label>Positionner sur<select value={editingTarget?"target":"source"} onChange={e=>{stopTape();setTargetView(e.target.value==="target");}}>
        <option value="source">{piece.name}</option><option value="target">{hostTarget.name} · en regard</option></select></label>
        {type==="button" && <label>Boutonnières en regard<select value={definition.target.holeId ?? ""} onChange={e=>{
          const {holeId,...target}=definition.target;
          change({target:e.target.value ? {...target,holeId:e.target.value} : {...target,position:target.position ?? anchorOf(hostTarget,type)}});
          setTargetView(true);
        }}><option value="">Créer les boutonnières correspondantes</option>
          {holeRows.map((row,i)=><option value={row.id} key={row.id} disabled={reservedRows.has(row.id)||(row.count??1)!==(definition.count??1)}>
            {row.name?.trim() || "Rangée "+(i+1)} · {row.count??1} {(row.count??1)>1 ? "boutonnières" : "boutonnière"}{reservedRows.has(row.id) ? " · déjà associée" : ""}</option>)}</select></label>}
        {type==="button" && <ClosureControls finish={definition} label="À l’essayage" change={change}/>}</>}
  </>;
  const options=<>
      {zipper && <><ClosureControls finish={definition} label="À l’essayage" change={change}/>
        {docked && <small>Fais glisser la tirette en 3D pour ouvrir ou fermer le zip.</small>}</>}
      <FinishOptions definition={definition} change={change} number={number} Field={Fields}/>
  </>;
  function jumpTo(ref){
    const section=ref.current, body=section?.closest(".finish-form-body");
    if(section===body && body){body.scrollTop=0;return;}
    if(body)body.scrollTop+=section.getBoundingClientRect().top-body.getBoundingClientRect().top-10;
  }
  return <div className="studio-finish-editor finish-form">
    {docked && mount && <nav className="mount-nav" aria-label="Accès rapide à la finition">
      <button type="button" onClick={()=>jumpTo(mountBox)}>Montage</button>
      <button type="button" onClick={()=>jumpTo(optionsBox)}>Réglages</button>
      {type==="collar" && <button type="button" disabled={!parts.length} onClick={()=>jumpTo(partsBox)}>Gabarits</button>}
    </nav>}
    <div className="finish-form-body" ref={mountBox}>
    {nativeLined && <div className="finish-native"><span>{importedLiner ? "Gabarit de doublure du modèle · "+importedLiner.name : "Ce gabarit comprend déjà une coupe en doublure."}</span>
      <button type="button" className="outline" disabled={waiting} onClick={removeNative}>Retirer la doublure du patron</button></div>}
    {!docked && !initialType && !prepared && current.length>0 && <div className="finish-existing" role="group" aria-label="Finitions de la pièce">
      {current.map((f,i)=><button type="button" key={f.id} aria-pressed={editing&&id===f.id} onClick={()=>choose(f.type,f)}>{finishLabel(f)} {i+1}</button>)}
      <button type="button" aria-pressed={!editing} onClick={()=>choose(firstType)}>+ Nouvelle finition</button></div>}
    <div className="finish-columns"><div className="finish-settings">
      {!initialType && <label>Finition<select value={type} onChange={e=>choose(e.target.value,editing ? {...newFinish(e.target.value),id,...(definition.name && {name:definition.name})}:null)}>{Object.entries(finishTypes).map(([v,n])=>
        <option key={v} value={v} disabled={v==="lining"&&hasLining(piece,draft)&&!(editing&&type==="lining")}>{n}</option>)}</select></label>}
      {mount && <MountControls mount={mount} definition={definition} docked={docked} prepared={prepared}
        split={type==="zipper" && !editing && split ? ()=>split(piece,definition) : undefined}
        autoNeck={()=>{
          const {edge,edges,backNeck,otherFront,...rest}=definition;
          return {...newFinish("collar",null),...rest};
        }}>
      {type==="collar" && <>
        <label>Montage du col<select value={definition.backNeck ? "full" : "edge"} onChange={e=>selectBack(e.target.value==="full" ? backs[0] : null)}>
          <option value="edge">Bord seul</option><option value="full" disabled={!backs.length}>Encolure devant et dos</option></select></label>
        {definition.backNeck && <label>Pièce dos<select value={back?.id ?? ""} onChange={e=>selectBack(backs.find(b=>b.panel.id===e.target.value))}>
          {!back && <option value="" disabled>Pièce dos à valider</option>}
          {backs.map(({panel:p})=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {back && <label>Second demi-devant<select value={otherFront?.id ?? (definition.otherFront ? "missing" : "")} onChange={e=>selectOtherFront(frontOptions.find(f=>f.panel.id===e.target.value))}>
          {definition.otherFront && !otherFront && <option value="missing" disabled>Second devant à choisir</option>}
          <option value="">Devant en une pièce</option>{frontOptions.map(({panel:p})=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {back && <div className="finish-neck-sides" role="group" aria-label="Encolure à régler">
            <button type="button" aria-pressed={!neckRef} onClick={()=>setCollarView("source")}>{otherFront ? "Premier devant" : "Bords devant"}</button>
            <button type="button" aria-pressed={editingBack} onClick={()=>setCollarView("backNeck")}>Bords dos</button>
            {otherFront && <button type="button" aria-pressed={editingOther} onClick={()=>setCollarView("otherFront")}>Second devant</button>}
          </div>}
        <EdgeRange panel={viewed} edges={shownDefinition.edges ?? [shownDefinition.edge]}
          openChain={!!back} change={changeEdges}/>
        {neckRef && <label>{editingBack ? "Sens de montage du dos" : "Sens de montage du second devant"}<select value={neckRef.reverse==null ? "auto" : String(neckRef.reverse)}
          onChange={e=>{const {reverse,...neck}=neckRef;change({[collarView]:e.target.value==="auto" ? neck : {...neck,reverse:e.target.value==="true"}});}}>
          <option value="auto">Automatique</option><option value="false">Suivre les bords</option><option value="true">Inverser</option></select></label>}
      </>}
      {type==="zipper" && <>
        {pairedControls}
        <EdgeRange panel={viewed} edges={shownDefinition.edges ?? [shownDefinition.edge]} openChain change={changeShownEdges}/>
        <label>Sens du ruban<select disabled={!mount.selected?.path} value={positioned.reverse==null ? "auto" : String(positioned.reverse)} onChange={e=>{
          const path=mount.selected.path;
          const route={edges:path.edges};
          if(e.target.value!=="auto")route.reverse=e.target.value==="true";
          const a=path.full[0],b=path.full.at(-1);
          const flip=route.reverse==null ? (b[1]<a[1] || b[1]===a[1] && b[0]<a[0]) : route.reverse!==path.reverse;
          if(positioned.zipRange)route.zipRange=flip ? [1-positioned.zipRange[1],1-positioned.zipRange[0]] : positioned.zipRange;
          mount.applyRoute(mount.role,path.pieceId,route);
        }}><option value="auto">Automatique</option><option value="false">Suivre les bords</option><option value="true">Inverser les bords</option></select></label>
      </>}
      </MountControls>}
      <label ref={optionsBox}>Nom dans le projet<input type="text" maxLength="64" value={definition.name ?? ""} placeholder={finishLabel({...definition,name:""})} onChange={e=>change({name:e.target.value})}/></label>
      {!mountFirst && options}
      {pair && <label className="finish-check"><input type="checkbox" checked={paired}
        onChange={e=>setExtraIds(e.target.checked ? [pair.piece.id] : [])}/>Appliquer aussi à l’autre manche</label>}
      {pairedHole && <label className="finish-check"><input type="checkbox" checked={alignHoles}
        onChange={e=>setAlignHoles(e.target.checked)}/>Ajuster les boutonnières au nombre, à l’entraxe et au diamètre (+ 3 mm)</label>}
      {onEdge(type) && type!=="collar" && type!=="zipper" && <EdgeRange panel={panel} edges={frontEdges} change={changeEdges}/>}
      {type==="topstitch" && <div className="finish-nums">
        {number("offset","Distance au bord",.1,3)}{number("spacing","Longueur de point",.1,1)}
        <label>Nombre de rangs<select value={definition.rows??1} onChange={e=>change({rows:Number(e.target.value)})}><option value={1}>Simple</option><option value={2}>Double · 4 mm</option></select></label>
        <label>Couleur du fil<input type="color" value={definition.color??"#a76b38"} onChange={e=>change({color:e.target.value})}/></label>
      </div>}
      {type==="pocket" && <><label>Forme de poche<select value={definition.shape ?? "square"} onChange={e=>change({shape:e.target.value})}>
        {Object.entries(pocketShapes).map(([key,title])=><option value={key} key={key}>{title}</option>)}</select></label>
        <div className="finish-nums">{number("width","Largeur",2,60)}{number("height","Hauteur",2,65)}{number("depth","Rentré du haut",.5,6)}</div></>}
      {type==="fly" && <div className="finish-nums">{number("length","Longueur de glissière",4,36)}{number("width","Largeur du parement",1.5,8)}</div>}
      {!mount && pairedControls}
      {type==="fly" && <button type="button" className="outline" aria-pressed={drawingTape} onClick={()=>{
        if(drawingTape)stopTape();else {setDrawingTape(true);setError("");}
      }}>{drawingTape ? "Annuler le tracé du ruban" : editingTarget ? "Tracer le second ruban" : "Tracer le premier ruban"}</button>}
      {placed.has(type) && !pairedRow && <div className="finish-nums">
        {["X","Y"].map((axis,i)=><Fields key={axis} label={axis} value={positioned.position[i]} min={-250} max={250}
          update={value=>setPosition(positioned.position.map((n,k)=>i===k?value:n))}/>)}
        <Fields label="Orientation" unit="°" value={positioned.angle??0} min={-360} max={360} update={angle=>editingTarget
          ? change({target:{...definition.target,angle}}) : change({angle})}/></div>}
      {mountFirst && options}
      {type==="lining" && <><p>La doublure suit le contour de la pièce avec ses marges et son droit-fil. Son plan de coupe utilise la matière Doublure.</p>
        {!editing && others.filter(p=>!hasLining(p,draft)).length>0 && <fieldset><legend>Doubler aussi</legend>{others.filter(p=>!hasLining(p,draft)).map(p=>
          <label className="finish-check" key={p.id}><input type="checkbox" checked={extraIds.includes(p.id)} onChange={e=>setExtraIds(e.target.checked ? [...extraIds,p.id] : extraIds.filter(id=>id!==p.id))}/>{p.name}</label>)}</fieldset>}</>}
    </div><div className="finish-preview"><h3>{editingBack ? "Encolure dos" : editingOther ? "Encolure du second devant" : editingTarget ? "Pièce en regard" : "Pièce support"}<span>{shown.name}</span></h3><Sheet panel={shown}
      finish={shownDefinition} target={editingTarget} mount={mount}
      tapeStart={tapeStart} update={drawingTape?drawTape:onEdge(type)?i=>changeShownEdges([i]):placed.has(type)&&!pairedRow?setPosition:null}/>
      <p>{drawingTape ? (!tapeStart ? "Clique sur le haut du ruban." : editingTarget ? "Clique vers la base. La longueur suit le premier ruban." : "Clique sur la base de la glissière.") :
        type==="zipper"?"Sur le plan, clique sur un bord de chaque pan pour y poser les rubans.":onEdge(type)?"Clique sur le premier bord de montage.":placed.has(type)&&!pairedRow?"Clique sur la pièce pour placer la finition.":null}</p>
      {parts.length>0 && <><h3 ref={partsBox}>Gabarits de coupe</h3>{type==="collar" && <p>Déplace les points bleus sur le bord du gabarit pour retoucher sa forme.</p>}
        <div className="finish-parts" data-collar={type==="collar"}>{parts.map(p=><figure key={p.id}>
          <Sheet compact panel={p} finish={p.collarPaper ? definition : undefined}
            onContourChange={p.collarPaper ? contourEdits=>change({contourEdits}) : undefined}/>
          <figcaption>{p.name.replace(" · "+piece.name,"")} · ×{p.quantity}</figcaption></figure>)}</div></>}
      {type==="collar" && Object.keys(definition.contourEdits ?? {}).length>0 &&
        <button type="button" className="outline" onClick={()=>change({contourEdits:{}})}>Rétablir le tracé du col</button>}
    </div></div></div>
    {(error || mount?.problem || active?.error) && <p role="alert" className="inline-error">{error || mount?.problem || active?.error}</p>}
    <div className="dialog-actions">{editing && !prepared && <button type="button" className="outline finish-delete" aria-label="Supprimer la finition" title="Supprimer la finition" disabled={waiting} onClick={()=>apply(true)}>{docked ? <Trash2 size={15}/> : "Supprimer la finition"}</button>}
      {docked && <button type="button" className="outline finish-cancel" onClick={close}>Annuler</button>}
      <button type="button" className="primary" disabled={!result||waiting||drawingTape||!!mount?.start} onClick={()=>apply()}>{prepared?"Créer les pans et le zip":editing?"Enregistrer la finition":"Ajouter au patron"}</button></div>
  </div>;
}

export function StudioFinishes({project,draft,pieceId,finishId,edgeIndex,docked=false,planPick,onApply,onPreview,close,initialType,onGuide,split,prepared}) {
  const options=project.settings.customPieces.filter(p=>p.closed!==false && draft?.pieces?.some(d=>d.id===p.id));
  const [id,setId]=useState(pieceId), [seed,setSeed]=useState(null);
  const piece=options.find(p=>p.id===id) ?? options[0];
  const heading=useRef(null);
  useEffect(()=>{if(docked)heading.current?.focus({preventScroll:true});},[docked]);
  const body=<div className="studio-finish-editor finish-piece-editor">
    {piece ? <><label>Pièce support<select disabled={prepared} value={piece.id} onChange={e=>{setSeed(null);setId(e.target.value);}}>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <Editor key={piece.id} project={project} draft={draft} piece={piece} finishId={piece.id===pieceId ? finishId : null}
        initialType={initialType} seed={seed} split={split} prepared={prepared} onGuide={onGuide}
        switchSource={(id,f,free)=>{setSeed({definition:f,free});setId(id);}}
        edgeIndex={piece.id===pieceId ? edgeIndex : null} docked={docked} planPick={planPick} onPreview={onPreview} onApply={onApply} close={close}/></>
      : <p>Ferme le contour d’une pièce pour y ajouter une finition.</p>}</div>;
  if(docked) return <section id="studio-objects" className="studio-finish-dock" aria-label="Éditeur de finition" onKeyDown={e=>{
    if(e.key==="Escape" && e.target.tagName!=="SELECT"){e.stopPropagation();close();}
  }}>
    <header><button type="button" onClick={close} title="Revenir aux objets" aria-label="Revenir aux objets"><ArrowLeft size={16}/></button>
      <h2 tabIndex="-1" ref={heading}>{prepared?"Ouverture zippée":initialType==="zipper" ? (finishId?"Modifier le zip":"Poser un zip") :
        initialType==="collar" ? (finishId?"Modifier le col":"Créer un col") : finishId?"Modifier la finition":"Ajouter une finition"}</h2></header>
    {body}
  </section>;
  return <Dialog title="Finitions et doublure" close={close} wide>{body}</Dialog>;
}
