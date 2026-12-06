import React, { useState } from "react";
import { Box, Layers, PencilRuler, Scissors, Trash2 } from "lucide-react";
import { CustomDrawing } from "./custom-drawing";
import { PatternScene } from "./pattern-gallery";
import { PlacementEditor } from "./placement";
import { NumberField, Toggle } from "./panels";
import { DEFAULT_MOUNT } from "./custom-surface";
import { fmt } from "./project";
import "./custom-workbench.css";

export function CustomWorkbench({p, edit, draft, calcError, selectedPieceId, onSelectPiece}) {
  const [view,setView]=useState("draw");
  const hasShape=Boolean(draft?.pieces?.length);
  return <section className="workbench custom-workbench">
    <div className="view-tabs" aria-label="Vues du projet">
      {[[PencilRuler,"draw","Dessin à plat"],[Box,"3d","Mannequin 3D"],[Layers,"plan","Plan de coupe"]].map(([Icon,id,name])=>
        <button key={id} aria-pressed={view===id} onClick={()=>setView(id)}><Icon size={15}/>{name}</button>)}
    </div>
    {view==="draw" && <CustomDrawing p={p} edit={edit} draft={draft} selectedPieceId={selectedPieceId} onSelectPiece={onSelectPiece}/>}
    {view==="plan" && !hasShape && <div className="free-empty">
      <p>Ferme le contour d’une première pièce pour calculer son placement sur le tissu.</p>
      <button className="outline" onClick={()=>setView("draw")}>Revenir au dessin</button>
    </div>}
    {view==="3d" && <>
      <PatternScene project={p} draft={draft}/>
      <p className="free-note">{hasShape
        ? "Un exemplaire de chaque gabarit est présenté sur le mannequin. Règle sa position dans « Assemblage des pièces ». Les coutures déclarées rapprochent les bords dans cet aperçu géométrique."
        : "Ferme le contour d’une pièce dans « Dessin à plat » pour la placer sur le mannequin."}</p>
    </>}
    {view==="plan" && hasShape && (draft.layoutError
      ? <p className="free-note" role="alert">{draft.layoutError} Ajuste la laize ou déplie le tissu dans « Assemblage des pièces ».</p>
      : <PlacementEditor p={p} edit={edit} draft={draft}/>)}
    {calcError && <p className="free-note" role="alert">{calcError}</p>}
  </section>;
}

const edgeKey = end => end.pieceId + ":" + end.edge;
function EdgeSelect({label,options,value,setValue}) {
  return <label className="free-select">{label}
    <select value={value} onChange={e=>setValue(e.target.value)}>
      {options.map(({key,name})=><option key={key} value={key}>{name}</option>)}
    </select>
  </label>;
}

function Seams({p, draft, edit}) {
  const [first,setFirst]=useState(""), [second,setSecond]=useState("");
  const joins=p.settings.customSeams || [];
  const used=new Set(joins.flatMap(s=>[edgeKey(s.a),edgeKey(s.b)]));
  const choices=(draft?.pieces || []).flatMap(piece=>(piece.edgeLengths??[]).map((length,edge)=>{
    const end={pieceId:piece.id,edge};
    return {end,key:edgeKey(end),name:piece.name+" · bord "+(edge+1)+" · "+fmt(length)+" cm",length};
  })).filter(item=>!used.has(item.key));
  const a=choices.find(item=>item.key===first)??choices[0];
  const others=choices.filter(item=>item!==a);
  const b=others.find(item=>item.key===second)??others.find(item=>item.end.pieceId!==a?.end.pieceId)??others[0];
  const label=end=>{
    const piece=p.settings.customPieces.find(piece=>piece.id===end.pieceId);
    return (piece?.name??"Pièce")+" · bord "+(end.edge+1);
  };
  function add() {
    if(!a||!b)return;
    edit(old=>{
      const current=old.settings.customSeams??[];
      if(current.some(s=>[s.a,s.b].some(end=>[a.key,b.key].includes(edgeKey(end))))) return old;
      return {...old,settings:{...old.settings,customSeams:[...current,{a:a.end,b:b.end}]}};
    });
  }
  return <section className="free-block">
    <h3>Coutures à assembler</h3>
    {a && b ? <>
      <p>Le bord 1 relie les points 1 et 2. Choisis les deux bords à coudre ensemble.</p>
      <EdgeSelect label="Premier bord" options={choices} value={a.key} setValue={setFirst}/>
      <EdgeSelect label="Bord à joindre" options={others} value={b.key} setValue={setSecond}/>
      <p>Écart de longueur <b>{fmt(Math.abs(a.length-b.length))} cm</b></p>
      <button className="outline" onClick={add}><Scissors size={14}/>Relier les bords</button>
    </> : !joins.length && <p>Ferme une pièce pour choisir ses bords de couture.</p>}
    {!!joins.length && <ol className="free-seams">{joins.map((join,i)=><li key={edgeKey(join.a)+"/"+edgeKey(join.b)}>
      <span>{label(join.a)}<br/>{label(join.b)}</span>
      <button className="rename" title="Retirer la couture" aria-label={"Retirer la couture "+(i+1)}
        onClick={()=>edit(old=>({...old,settings:{...old.settings,customSeams:old.settings.customSeams.filter((_,n)=>n!==i)}}))}><Trash2 size={15}/></button>
    </li>)}</ol>}
  </section>;
}

export function CustomAssembly({p, draft, edit, selectedPieceId, onSelectPiece}) {
  const pieces=(p.settings.customPieces??[]).filter(part=>part.closed);
  const piece=pieces.find(part=>part.id===selectedPieceId)??pieces[0];
  const mount={...DEFAULT_MOUNT,...p.settings.customMounts?.[piece?.id]};
  function setMount(key,value) {
    if (!piece) return;
    edit(old=>({...old,settings:{...old.settings,customMounts:{...old.settings.customMounts,
      [piece.id]:{...old.settings.customMounts?.[piece.id],[key]:value}}}}),"custom-mount-"+piece.id+"-"+key);
  }
  function setSetting(key,value) {
    edit(old=>({...old,settings:{...old.settings,[key]:value}}),"custom-setting-"+key);
  }
  return <div className="panel free-assembly">
    <h2>Assemblage des pièces</h2>
    {!!pieces.length && <section className="free-block">
      <h3>Position sur le mannequin</h3>
      <label className="free-select">Pièce à positionner<select value={piece.id} onChange={e=>onSelectPiece(e.target.value)}>
        {pieces.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <div className="free-pair">
        <label className="free-select">Face<select value={mount.face} onChange={e=>setMount("face",e.target.value)}>
          {[["front","Devant"],["back","Dos"],["left","Côté gauche"],["right","Côté droit"]].map(([v,text])=><option key={v} value={v}>{text}</option>)}
        </select></label>
        <label className="free-select">Haut de la pièce<select value={mount.level} onChange={e=>setMount("level",e.target.value)}>
          {[["shoulder","Épaules"],["chest","Poitrine"],["waist","Taille"],["hip","Bassin"]].map(([v,text])=><option key={v} value={v}>{text}</option>)}
        </select></label>
      </div>
      <NumberField label="Décaler sur le tour" value={mount.x} min={-150} max={150} onChange={v=>setMount("x",v)}/>
      <NumberField label="Descendre la pièce" value={mount.y} min={-150} max={150} onChange={v=>setMount("y",v)}/>
      <NumberField label="Écart au mannequin" value={mount.ease} min={0} max={30} onChange={v=>setMount("ease",v)}/>
    </section>}
    <Seams p={p} draft={draft} edit={edit}/>
    <section className="free-block">
      <h3>Coupe du tissu</h3>
      <NumberField label={pieces.some(piece=>piece.paper) ? "Marge des pièces tracées à neuf" : "Marge de couture"} value={p.settings.allowance??1} min={.3} max={4} onChange={v=>setSetting("allowance",v)}/>
      <NumberField label="Laize utile" value={p.settings.fabricWidth??140} min={25} max={350} onChange={v=>setSetting("fabricWidth",v)}/>
      <Toggle label="Couper sur tissu plié" value={!!p.settings.fabricFold} onChange={v=>setSetting("fabricFold",v)}/>
    </section>
  </div>;
}
