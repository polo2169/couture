import React, { useMemo } from "react";
import { Link2, Unlink2, X } from "lucide-react";
import { dimensionKey, dimensionLength, dimensionRefsOnPiece, findDimensionLink } from "./studio-dimension-links.js";
import { internalLinePath } from "./studio-shapes.js";
import { selectionTrace } from "./studio-trace-tools.js";
import { cm } from "./studio-dimensions";
import "./studio-dimension-references.css";

export function dimensionRef(part) {
  if (!part || !["edge","internal","draftEdge"].includes(part.kind)) return null;
  return {pieceId:part.pieceId ?? part.id,kind:part.kind,index:part.index,
    ...(part.kind==="draftEdge" && {stroke:part.stroke})};
}

function traceName(ref) {
  if(ref.kind==="draftEdge" && ref.stroke>0)return "Tracé "+(ref.stroke+1)+" · bord "+(ref.index+1);
  return (ref.kind==="internal" ? "Tracé interne " : "Bord ")+(ref.index+1);
}

function refLabel(project,ref) {
  const piece=project.settings.customPieces.find(p=>p.id===ref.pieceId);
  const name=findDimensionLink(project,ref)?.name || traceName(ref);
  return (piece?.name ?? "Pièce")+" · "+name;
}

// The paper and the source list use the same edge indices, including the closing edge of a sketch loop.
function sourceGroups(project) {
  return project.settings.customPieces.map(piece=>{
    const refs=dimensionRefsOnPiece(piece);
    const items=refs.flatMap(ref=>{
      const length=dimensionLength(project,ref);
      return Number.isFinite(length) && length>0 ? [{ref,id:dimensionKey(ref),label:(findDimensionLink(project,ref)?.name || traceName(ref))+" · "+cm(length)}] : [];
    });
    return {piece,items};
  });
}

const num=value=>String(value).trim()==="" ? NaN : Number(value);
const amount=n=>n.toLocaleString("fr-FR",{maximumFractionDigits:4});

export function LinkLengthEditor({project,working,change,add,busy,apply,cancel}) {
  const groups=useMemo(()=>sourceGroups(project),[project]);
  const {sources,target}=working;
  const assigned=new Set([target,...sources].map(dimensionKey));
  const lengths=sources.map(ref=>dimensionLength(project,ref));
  const factor=num(working.factor),offset=num(working.offset);
  const result=lengths.reduce((sum,n)=>sum+n,0)*factor+offset;
  const valid=sources.length>0 && Number.isFinite(result) && factor>0 && result>=.05;
  return <form className="studio-dimension-link-editor" onSubmit={e=>{e.preventDefault();if(valid)apply();}}>
    <div className="dimension-link-head"><strong>{refLabel(project,target)}</strong>
      <label>Nom de la cote<input type="text" maxLength={60} placeholder="Ex. Tête de manche"
        value={working.name} onChange={e=>change({name:e.target.value})}/></label>
    </div>
    <div className="dimension-link-sources"><label>Références<select value="" aria-label="Ajouter un tracé de référence"
        onChange={e=>{const selected=groups.flatMap(g=>g.items).find(item=>item.id===e.target.value);if(selected)add(selected.ref);}}>
        <option value="">Choisir un tracé…</option>
        {groups.map(({piece,items})=><optgroup key={piece.id} label={piece.name}>
          {items.map(item=><option key={item.id} value={item.id} disabled={assigned.has(item.id)}>{item.label}</option>)}
        </optgroup>)}
      </select></label>
      {sources.map((ref,i)=><button type="button" className="dimension-source-chip" key={dimensionKey(ref)}
        aria-label={"Retirer la référence "+refLabel(project,ref)} onClick={()=>change({sources:sources.filter((_,k)=>k!==i)})}>
        {refLabel(project,ref)} · {cm(lengths[i])}<X size={12}/></button>)}
    </div>
    <div className="dimension-link-expression">
      <label>Coefficient<input type="number" step="any" min="0" required value={working.factor} onChange={e=>change({factor:e.target.value})}/></label>
      <label>Aisance (cm)<input type="number" step="any" required value={working.offset} onChange={e=>change({offset:e.target.value})}/></label>
      {valid && <output aria-live="polite" aria-label="Longueur calculée">
        {lengths.length>1 ? "("+lengths.map(amount).join(" + ")+")" : amount(lengths[0])}
        {" × "+amount(factor)+(offset<0?" − ":" + ")+amount(Math.abs(offset))+" = "}<strong>{cm(result)}</strong>
      </output>}
      {!valid && sources.length>0 && Number.isFinite(result) && <small role="status">{factor<=0
        ? "Le coefficient doit être supérieur à zéro." : "La longueur calculée doit atteindre 0,05 cm."}</small>}
    </div>
    <div className="dimension-link-actions"><button type="submit" className="dimension-link-apply" disabled={busy || !valid}>Appliquer la liaison</button>
      <button type="button" onClick={cancel} disabled={busy}>Annuler</button></div>
  </form>;
}

export function LinkedLength({project,link,length,busy,edit,remove}) {
  return <div className="studio-linked-length">
    <strong><Link2 size={13}/>{link.name || "Cote liée"} · {cm(length)}</strong>
    <span>{link.sources.length>1 ? "("+link.sources.map(ref=>refLabel(project,ref)).join(" + ")+")" : refLabel(project,link.sources[0])}
      {link.factor!==1 && " × "+amount(link.factor)}
      {link.offset!==0 && (link.offset<0 ? " − " : " + ")+cm(Math.abs(link.offset))}</span>
    <button type="button" onClick={edit} disabled={busy}>Modifier la liaison</button>
    <button type="button" onClick={remove} disabled={busy} title="Conserver la longueur actuelle et supprimer la liaison"><Unlink2 size={13}/>Délier</button>
  </div>;
}

export function DimensionLinksMenu({project,select}) {
  const links=project.settings.dimensionLinks;
  if(!links?.length)return null;
  return <label className="dimension-links-menu">Cotes liées<select value="" onChange={e=>{
    const link=links.find(l=>dimensionKey(l.target)===e.target.value);
    if(link)select(link.target);
  }}>
    <option value="">Retrouver une cote…</option>
    {links.map(link=><option key={dimensionKey(link.target)} value={dimensionKey(link.target)}>{refLabel(project,link.target)}</option>)}
  </select></label>;
}

export function DimensionReferencesInk({piece,link}) {
  if(!link)return null;
  return <g className="dimension-reference-ink" pointerEvents="none" aria-hidden="true">
    {[link.target,...link.sources].map((ref,i)=>{
      if(ref.pieceId!==piece.id)return null;
      const trace=selectionTrace(piece,ref);
      return trace && <path key={dimensionKey(ref)} data-dimension-role={i===0?"target":"source"} d={internalLinePath(trace)}/>;
    })}
  </g>;
}
