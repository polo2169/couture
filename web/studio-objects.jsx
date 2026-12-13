import React, { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, CircleDot, FlipHorizontal2, FoldVertical, GripVertical, Layers, Link2, ListMinus, Pencil, Plus, Pocket, Scissors, Shirt, SwatchBook, Trash2 } from "lucide-react";
import { drawingControlPoints, isDrawingClosed, piecePath } from "./custom-drawing-geometry.js";
import { bounds } from "./studio-sheet-layout.js";
import { pieceStrokes, hasClosedSketchOutline } from "./studio-sketch-strokes.js";
import { materialNames, pieceFabricKey, pieceFabricProject, pieceMaterials } from "./fabric-zones.js";
import { FABRICS, selectedFabric } from "./fabrics.js";
import { classicButtonColor, finishLabel, finishProperties, finishTypes } from "./studio-finish-types.js";
import { Toggle } from "./panels";
import { ClosureControls } from "./studio-closure-controls";
import "./studio-objects.css";

const cm = value => value.toLocaleString("fr-FR", {maximumFractionDigits:2})+" cm";
export const seamKey = ({a,b}) => [a.pieceId,a.edge,b.pieceId,b.edge].join("/");

function PieceIcon({piece}) {
  const {x,y,w,h} = bounds(drawingControlPoints(piece));
  const pad = Math.max(2,w*.1,h*.1);
  return <svg aria-hidden="true" viewBox={[x-pad,y-pad,w+2*pad,h+2*pad].join(" ")}>
    {pieceStrokes(piece).map((stroke,i)=><path key={i} d={piecePath(stroke)} fill={stroke.closed ? "currentColor" : "none"}
      stroke="currentColor" vectorEffect="non-scaling-stroke"/>)}</svg>;
}

function ObjectGroup({name,count,icon:Icon,action,actionLabel,disabled,children,open,toggle}){
  return <section className="object-group">
    <div className="object-group-header"><button type="button" aria-expanded={open} onClick={toggle}>
      {open ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}<Icon size={15}/>{name}<span>{count}</span></button>
      {action && <button type="button" className="object-group-add" title={actionLabel} aria-label={actionLabel} disabled={disabled} onClick={action}><Plus size={15}/></button>}
    </div>
    {open && <div className="studio-object-list">{children}</div>}
  </section>;
}

function projectCloths(project, draft) {
  const main = selectedFabric(project);
  const cloths = new Map([["", {target:"", label:"Tissu principal", fabric:main, color:main.color || project.settings.color, cuts:[]}]]);
  for (const piece of draft?.pieces ?? []) for (const role of pieceMaterials(piece)) {
    const key = pieceFabricKey(project,piece.id,role);
    const target = key==="main" ? "" : materialNames[key] ? "material/"+key : key;
    if (!cloths.has(target)) {
      const current = pieceFabricProject(project,piece.id,role);
      const fabric = selectedFabric(current);
      const label = materialNames[key] ?? (target.includes("/") ? piece.name+" · "+materialNames[role] : materialNames[role]);
      cloths.set(target,{target,label,fabric,color:fabric.color || current.settings.color,cuts:[]});
    }
    cloths.get(target).cuts.push({piece,role});
  }
  return [...cloths.values()];
}
const fabricName = fabric => fabric.name || FABRICS[fabric.kind] || "Échantillon";

const finishIcons={hem:FoldVertical,cuff:FoldVertical,collar:Shirt,fly:GripVertical,zipper:GripVertical,button:CircleDot,buttonhole:ListMinus,pocket:Pocket,lining:Layers,topstitch:ListMinus};
function FinishProperties({piece,finish,pieces,draft,selectFinish,edit,remove,changeClosure,openFabric}) {
  const support=draft?.pieces.find(p=>p.id===piece.id);
  const cuts=draft?.pieces.filter(p=>p.finishSource===piece.id && p.finishId===finish.id) ?? [];
  const mate=finish.target && pieces.find(p=>p.id===finish.target.pieceId);
  const back=finish.backNeck && draft?.pieces.find(p=>p.id===finish.backNeck.pieceId);
  const otherFront=finish.otherFront && draft?.pieces.find(p=>p.id===finish.otherFront.pieceId);
  let pairedPiece=mate, pairedFinish=mate?.finishes?.find(f=>f.id===finish.target.holeId);
  if (finish.type==="buttonhole") {
    const linked=f=>f.type==="button" && f.target?.pieceId===piece.id && f.target.holeId===finish.id;
    pairedPiece=pieces.find(p=>p.finishes?.some(linked));
    pairedFinish=pairedPiece?.finishes.find(linked);
  }
  return <>
    <strong>{finishLabel(finish)}</strong>
    <dl><dt>Pièce support</dt><dd>{piece.name}</dd>
      {pairedPiece && <><dt>Pièce en regard</dt><dd>{pairedPiece.name}</dd></>}
      {finishProperties(finish,support,back,otherFront).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}
      {back && <><dt>Pièce dos</dt><dd>{back.name}</dd><dt>Bords du dos</dt><dd>{(finish.backNeck.edges ?? [finish.backNeck.edge]).map(i=>i+1).join(", ")}</dd></>}
      {otherFront && <><dt>Autre pan devant</dt><dd>{otherFront.name}</dd><dt>Bords de l’autre pan</dt><dd>{(finish.otherFront.edges ?? [finish.otherFront.edge]).map(i=>i+1).join(", ")}</dd></>}
      {finish.type==="topstitch" && <><dt>Couleur du fil</dt><dd><i className="object-thread" style={{background:finish.color ?? "#a76b38"}}/></dd></>}
      {finish.type==="button" && <><dt>Couleur du bouton</dt><dd><i className="object-thread" style={{background:finish.color ?? classicButtonColor}}/> {finish.color ?? classicButtonColor}</dd></>}
    </dl>
    {mate && changeClosure && <ClosureControls label="Fermeture" finish={finish} change={patch=>changeClosure(piece.id,finish.id,patch)}/>}
    <div className="object-actions">
      {pairedFinish && <button type="button" onClick={()=>selectFinish(pairedPiece.id,pairedFinish.id)}><Link2 size={14}/>{finishLabel(pairedFinish)} · {pairedPiece.name}</button>}
      <button type="button" onClick={()=>edit(piece.id,finish.id)}><Pencil size={14}/>{finish.type==="collar" ? "Modifier le patron du col" : "Modifier la finition"}</button>
      <button type="button" onClick={()=>remove(piece.id,finish.id)}><Trash2 size={14}/>Supprimer la finition</button>
    </div>
    {cuts.length>0 && <div className="object-finish-cuts"><h3>Gabarits de coupe</h3>
      {cuts.map(cut=>{
        const {x,y,w,h}=bounds(cut.points), pad=Math.max(w,h)*.07;
        const title=cut.name.replace(" · "+piece.name,""), role=pieceMaterials(cut)[0];
        return <button type="button" key={cut.id} onClick={()=>openFabric(role+"/"+cut.id)} title={"Modifier le tissu de "+title}>
          <svg aria-hidden="true" viewBox={[x-pad,y-pad,w+2*pad,h+2*pad].join(" ")}><polygon points={cut.points.map(p=>p.join(",")).join(" ")}/></svg>
          <span>{title}<small>{materialNames[role]} · ×{cut.quantity}</small></span><SwatchBook size={14}/>
        </button>;
      })}</div>}
  </>;
}

export function StudioObjects({project,draft,selected,members,select,edge,focus,selectSeam,selectCloth,
  addPiece,editPiece,mirrorPiece,splitPiece,removePiece,addSeam,showSeam,updateSeam,settingsHost,openFabric,
  selectedFinish,onSelectFinish,onEditFinish,onAddFinish,onRemoveFinish,onChangeClosure,fabricControls,fittingTools,reinforce,guide,library,children}){
  const [groups,setGroups] = useState({pieces:true,seams:false,finishes:true,fabrics:false});
  const [filter,setFilter] = useState("");
  const activeRow=useRef(null);
  const pieces = project.settings.customPieces ?? [], seams = project.settings.customSeams ?? [];
  const finishes=pieces.flatMap(piece=>(piece.finishes ?? []).map(finish=>({piece,finish})));
  const active=finishes.find(({piece,finish})=>piece.id===selectedFinish?.pieceId && finish.id===selectedFinish?.finishId);
  const kinds=Object.keys(finishTypes).filter(key=>finishes.some(({finish})=>finish.type===key));
  const visibleType=kinds.includes(filter) ? filter : "";
  const canAddTo=piece=>isDrawingClosed(piece) && (piece.finishes?.length ?? 0)<24 && draft?.pieces.some(p=>p.id===piece.id);
  const addTarget=selected && canAddTo(selected) ? selected : pieces.find(canAddTo);
  useEffect(()=>{
    const key=active ? "finishes" : focus?.kind==="seam" ? "seams" : focus?.kind==="fabric" ? "fabrics" : "pieces";
    setGroups(old=>old[key] ? old : {...old,[key]:true});
    if(active) setFilter(old=>old && old!==active.finish.type ? "" : old);
  },[focus,selected?.id,active?.piece.id,active?.finish.id,active?.finish.type]);
  useEffect(()=>{
    const row=activeRow.current;
    if (!row) return;
    const list=row.parentElement, viewport=list.getBoundingClientRect(), selectedRow=row.getBoundingClientRect();
    if(selectedRow.top<viewport.top) list.scrollTop+=selectedRow.top-viewport.top;
    if(selectedRow.bottom>viewport.bottom) list.scrollTop+=selectedRow.bottom-viewport.bottom;
  },[active?.piece.id,active?.finish.id,groups.finishes,visibleType]);
  const paper = draft?.pieces.find(p=>p.id===selected?.id);
  const extent = paper && bounds(paper.seam);
  const cloths = projectCloths(project,draft);
  const seamIndex = focus?.kind==="seam" ? seams.findIndex(s=>seamKey(s)===focus.key) : -1;
  const seam = seams[seamIndex], measured = draft?.customSeams?.[seamIndex];
  const cloth = focus?.kind==="fabric" && cloths.find(f=>f.target===focus.key);
  const isPiece = !seam && !cloth && !active;
  const nameOf = ref => pieces.find(p=>p.id===ref.pieceId)?.name ?? "Pièce";
  const edgeName = ref => nameOf(ref)+" · bord "+(ref.edge+1);
  const toggle = key => () => setGroups(old=>({...old,[key]:!old[key]}));
  return <aside className="studio-objects" id="studio-objects" aria-label="Objets et propriétés">
    <h2>Objets du projet</h2>
    <ObjectGroup name="Pièces" count={pieces.length} icon={Layers} open={groups.pieces} toggle={toggle("pieces")}
      actionLabel="Ajouter une pièce" disabled={pieces.length>=24} action={()=>{setGroups(old=>({...old,pieces:true}));addPiece();}}>
      {pieces.map(piece=><button type="button" key={piece.id} aria-pressed={isPiece && members.includes(piece.id)} onClick={e=>select(piece.id,e.shiftKey)}>
        <PieceIcon piece={piece}/><span>{piece.name}</span>
        {!isDrawingClosed(piece) && <small>{piece.sketchRole ? "Guide" : hasClosedSketchOutline(piece) ? "À valider" : "Esquisse"}</small>}
      </button>)}
      {!pieces.length && <p>Aucune pièce</p>}
    </ObjectGroup>
    <ObjectGroup name="Coutures" count={seams.length} icon={Scissors} open={groups.seams} toggle={toggle("seams")}
      actionLabel="Ajouter une couture" action={()=>{setGroups(old=>({...old,seams:true}));addSeam();}} disabled={!pieces.some(isDrawingClosed)}>
      {seams.map((join,i)=><button type="button" key={seamKey(join)} title={edgeName(join.a)+" ↔ "+edgeName(join.b)} aria-pressed={seam===join} onClick={()=>selectSeam(join)}>
        <span className="object-seam-number">{i+1}</span><span>{nameOf(join.a)} ↔ {nameOf(join.b)}
          <small>Bords {join.a.edge+1} et {join.b.edge+1}</small></span></button>)}
      {!seams.length && <p>Aucune couture</p>}
    </ObjectGroup>
    <ObjectGroup name="Finitions" count={finishes.length} icon={Pocket} open={groups.finishes} toggle={toggle("finishes")}
      actionLabel="Ajouter une finition" disabled={!addTarget} action={()=>{setGroups(old=>({...old,finishes:true}));onAddFinish(addTarget.id);}}>
      {kinds.length>1 && <label className="object-finish-filter">Afficher<select aria-label="Filtrer les finitions par type" value={visibleType} onChange={e=>setFilter(e.target.value)}>
        <option value="">Tous les types</option>{kinds.map(key=><option key={key} value={key}>{finishTypes[key]}</option>)}</select></label>}
      {finishes.filter(({finish})=>!visibleType || finish.type===visibleType).map(({piece,finish})=>{
        const Icon=finishIcons[finish.type] ?? Scissors;
        const chosen=piece===active?.piece && finish===active?.finish;
        return <button type="button" key={piece.id+"/"+finish.id} aria-pressed={chosen} ref={chosen ? activeRow : null}
          data-piece-id={piece.id} data-finish-id={finish.id}
          onClick={()=>onSelectFinish(piece.id,finish.id)} onDoubleClick={()=>onEditFinish(piece.id,finish.id)}>
          <Icon className="object-finish-icon" size={17} style={finish.type==="topstitch" ? {color:finish.color ?? "#a76b38"} : undefined}/>
          <span>{finishLabel(finish)}<small>{piece.name}</small></span></button>;
      })}
      {!finishes.length && <p>Aucune finition</p>}
    </ObjectGroup>
    <ObjectGroup name="Tissus" count={cloths.length} icon={SwatchBook} open={groups.fabrics} toggle={toggle("fabrics")}>
      {cloths.map(f=><button type="button" key={f.target} aria-pressed={cloth===f} onClick={()=>selectCloth(f.target)}>
        <i className="studio-swatch" style={{background:f.color}}/><span>{f.label}<small>{fabricName(f.fabric)}</small></span></button>)}
    </ObjectGroup>
    <section className="studio-properties"><h2>Propriétés</h2>
      {active ? <FinishProperties {...active} pieces={pieces} draft={draft} openFabric={openFabric} selectFinish={onSelectFinish}
        edit={onEditFinish} remove={onRemoveFinish} changeClosure={onChangeClosure}/> : seam ? <>
        <strong>Couture {seamIndex+1}</strong>
        <div className="object-seam-ends"><span>{edgeName(seam.a)}</span><span>{edgeName(seam.b)}</span></div>
        {measured && <dl><dt>Longueurs</dt><dd>{cm(measured.lengthA)} / {cm(measured.lengthB)}</dd>
          <dt>Écart</dt><dd>{cm(Math.abs(measured.lengthA-measured.lengthB))}</dd></dl>}
        <label className="object-direction">Sens de couture<select value={seam.reverse==null ? "auto" : String(seam.reverse)} onChange={e=>updateSeam(seam,e.target.value)}>
          <option value="auto">Automatique</option><option value="false">Même sens</option><option value="true">Inversé</option></select></label>
        <div className="object-actions"><button type="button" onClick={()=>showSeam(seam)}><Scissors size={14}/>Voir les deux bords</button>
          <button type="button" onClick={()=>updateSeam(seam,"remove")}><Trash2 size={14}/>Découdre</button></div>
      </> : cloth ? <>
        <strong>{cloth.label}</strong><div className="object-cloth-name"><i className="studio-swatch" style={{background:cloth.color}}/>Aspect · {fabricName(cloth.fabric)}</div>
        {cloth.target==="" ? fabricControls :
          <div className="object-actions"><button type="button" onClick={()=>openFabric(cloth.target)}><SwatchBook size={14}/>Modifier le tissu</button></div>}
        {cloth.cuts.length>0 && <div className="object-cloth-pieces"><span>Pièces associées</span>{cloth.cuts.map(({piece,role})=>
          <button type="button" key={role+"/"+piece.id} onClick={()=>select(pieces.some(p=>p.id===piece.id) ? piece.id : piece.id.split(":")[0])}>{piece.name}</button>)}</div>}
      </> : selected ? <>
        <strong>{selected.name}</strong>
        {!isDrawingClosed(selected) && !selected.sketchRole && <p className="object-sketch-state">{hasClosedSketchOutline(selected) ? "Contour fermé · à valider" : "Esquisse en cours"}</p>}
        {extent && <dl><dt>Largeur finie</dt><dd>{cm(extent.w)}</dd><dt>Hauteur finie</dt><dd>{cm(extent.h)}</dd>
          {edge?.id===selected.id && paper?.edgeLengths?.[edge.index]!=null && <><dt>Bord {edge.index+1}</dt><dd>{cm(paper.edgeLengths[edge.index])}</dd></>}</dl>}
        <div className="object-actions">
          <button type="button" onClick={()=>editPiece(selected)}><Pencil size={14}/>{isDrawingClosed(selected) || selected.sketchRole ? "Modifier la pièce" : "Reprendre l’esquisse"}</button>
          {isDrawingClosed(selected) && !selected.sketchRole && !selected.sketchEditing && <>
            <button type="button" onClick={()=>mirrorPiece(selected)}><FlipHorizontal2 size={14}/>Symétrie de pièce entière</button>
            <button type="button" onClick={()=>splitPiece(selected)}><Scissors size={14}/>Couper la pièce en deux</button>
          </>}
          <div className="object-piece-settings" ref={settingsHost}/>
          {paper && <><button type="button" onClick={()=>openFabric(pieceMaterials(paper)[0]+"/"+paper.id)}><SwatchBook size={14}/>Tissu de la pièce</button>
          <button type="button" disabled={!canAddTo(selected)} onClick={()=>onAddFinish(selected.id)}><Pocket size={14}/>Ajouter une finition</button></>}
          <button type="button" onClick={()=>removePiece(selected.id)}><Trash2 size={14}/>Supprimer la pièce</button>
        </div>
        {isDrawingClosed(selected) && <div className="studio-reinforce"><Toggle label="Renforcer la pièce" value={!!selected.reinforced} onChange={reinforce}/></div>}
        {children}
      </> : <p className="object-sketch-state">Sélectionne un objet du projet.</p>}
    </section>
    {fittingTools}
    <div className="object-actions object-library"><button type="button" onClick={library}><Layers size={14}/>Bibliothèque de pièces</button>
      <button type="button" onClick={guide}><BookOpen size={14}/>Guide des finitions</button></div>
  </aside>;
}
