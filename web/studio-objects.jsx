import React, { useEffect, useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, Layers, Pencil, Plus, Scissors, SwatchBook, Trash2 } from "lucide-react";
import { drawingControlPoints, isDrawingClosed, piecePath } from "./custom-drawing-geometry.js";
import { bounds } from "./studio-sheet-layout.js";
import { pieceStrokes, hasClosedSketchOutline } from "./studio-sketch-strokes.js";
import { materialNames, pieceFabricKey, pieceFabricProject, pieceMaterials } from "./fabric-zones.js";
import { FABRICS, selectedFabric } from "./fabrics.js";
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

export function StudioObjects({project,draft,selected,members,select,edge,focus,selectSeam,selectCloth,
  addPiece,editPiece,removePiece,addSeam,showSeam,updateSeam,settingsHost,openFabric,openFinishes,guide,library,children}){
  const [groups,setGroups] = useState({pieces:true,seams:false,fabrics:false});
  useEffect(()=>{
    const key=focus?.kind==="seam" ? "seams" : focus?.kind==="fabric" ? "fabrics" : "pieces";
    setGroups(old=>old[key] ? old : {...old,[key]:true});
  },[focus,selected?.id]);
  const pieces = project.settings.customPieces ?? [], seams = project.settings.customSeams ?? [];
  const paper = draft?.pieces.find(p=>p.id===selected?.id);
  const extent = paper && bounds(paper.seam);
  const cloths = projectCloths(project,draft);
  const seamIndex = focus?.kind==="seam" ? seams.findIndex(s=>seamKey(s)===focus.key) : -1;
  const seam = seams[seamIndex], measured = draft?.customSeams?.[seamIndex];
  const cloth = focus?.kind==="fabric" && cloths.find(f=>f.target===focus.key);
  const isPiece = !seam && !cloth;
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
    <ObjectGroup name="Tissus" count={cloths.length} icon={SwatchBook} open={groups.fabrics} toggle={toggle("fabrics")}>
      {cloths.map(f=><button type="button" key={f.target} aria-pressed={cloth===f} onClick={()=>selectCloth(f.target)}>
        <i className="studio-swatch" style={{background:f.color}}/><span>{f.label}<small>{fabricName(f.fabric)}</small></span></button>)}
    </ObjectGroup>
    <section className="studio-properties"><h2>Propriétés</h2>
      {seam ? <>
        <strong>Couture {seamIndex+1}</strong>
        <div className="object-seam-ends"><span>{edgeName(seam.a)}</span><span>{edgeName(seam.b)}</span></div>
        {measured && <dl><dt>Longueurs</dt><dd>{cm(measured.lengthA)} / {cm(measured.lengthB)}</dd>
          <dt>Écart</dt><dd>{cm(Math.abs(measured.lengthA-measured.lengthB))}</dd></dl>}
        <label className="object-direction">Sens de couture<select value={seam.reverse==null ? "auto" : String(seam.reverse)} onChange={e=>updateSeam(seam,e.target.value)}>
          <option value="auto">Automatique</option><option value="false">Même sens</option><option value="true">Inversé</option></select></label>
        <div className="object-actions"><button type="button" onClick={()=>showSeam(seam)}><Scissors size={14}/>Voir les deux bords</button>
          <button type="button" onClick={()=>updateSeam(seam,"remove")}><Trash2 size={14}/>Découdre</button></div>
      </> : cloth ? <>
        <strong>{cloth.label}</strong><div className="object-cloth-name"><i className="studio-swatch" style={{background:cloth.color}}/>{fabricName(cloth.fabric)}</div>
        <div className="object-actions"><button type="button" onClick={()=>openFabric(cloth.target)}><SwatchBook size={14}/>Modifier le tissu</button></div>
        {cloth.cuts.length>0 && <div className="object-cloth-pieces"><span>Pièces associées</span>{cloth.cuts.map(({piece,role})=>
          <button type="button" key={role+"/"+piece.id} onClick={()=>select(pieces.some(p=>p.id===piece.id) ? piece.id : piece.id.split(":")[0])}>{piece.name}</button>)}</div>}
      </> : selected ? <>
        <strong>{selected.name}</strong>
        {!isDrawingClosed(selected) && !selected.sketchRole && <p className="object-sketch-state">{hasClosedSketchOutline(selected) ? "Contour fermé · à valider" : "Esquisse en cours"}</p>}
        {extent && <dl><dt>Largeur finie</dt><dd>{cm(extent.w)}</dd><dt>Hauteur finie</dt><dd>{cm(extent.h)}</dd>
          {edge?.id===selected.id && paper?.edgeLengths?.[edge.index]!=null && <><dt>Bord {edge.index+1}</dt><dd>{cm(paper.edgeLengths[edge.index])}</dd></>}</dl>}
        <div className="object-actions">
          <button type="button" onClick={()=>editPiece(selected)}><Pencil size={14}/>{isDrawingClosed(selected) || selected.sketchRole ? "Modifier la pièce" : "Reprendre l’esquisse"}</button>
          <div className="object-piece-settings" ref={settingsHost}/>
          {paper && <><button type="button" onClick={()=>openFabric(pieceMaterials(paper)[0]+"/"+paper.id)}><SwatchBook size={14}/>Tissu de la pièce</button>
          <button type="button" onClick={openFinishes}><Scissors size={14}/>Ajouter une finition</button></>}
          <button type="button" onClick={()=>removePiece(selected.id)}><Trash2 size={14}/>Supprimer la pièce</button>
        </div>
        {children}
      </> : <p className="object-sketch-state">Sélectionne un objet du projet.</p>}
    </section>
    <div className="object-actions object-library"><button type="button" onClick={library}><Layers size={14}/>Bibliothèque de pièces</button>
      <button type="button" onClick={guide}><BookOpen size={14}/>Guide des finitions</button></div>
  </aside>;
}
