import React, { useState } from "react";
import { Box, BookOpen, ChevronRight, FileText, Grid2X2, Layers, PanelTop, PencilRuler, Printer, Save, Scissors, Shirt, UserRound } from "lucide-react";
import { PrintA4Dialog } from "./dialogs";
import { StudioPrintDesk } from "./studio-print";
import { fmt } from "./project";
import { PlacementEditor } from "./placement";
import { ClothProperties } from "./cloth-physics";
import { NumberField, Toggle } from "./panels";
import { placementAxes } from "./studio-placement-gizmo.js";
import fabrics from "../atelier/cloth_profiles.json";

export const stages = [
  {id:"mannequin", label:"Mannequin", icon:UserRound, hint:"Choisis le corps et règle ses mensurations avant de tracer le vêtement."},
  {id:"patron", label:"Patron", icon:PencilRuler, hint:"Dessine en centimètres. Sélectionne une pièce, un bord ou un tracé pour le copier ou le transformer."},
  {id:"coutures", label:"Coutures", icon:Scissors, hint:"Clique sur les deux bords à relier dans le patron. Compare leurs longueurs et vérifie leur sens."},
  {id:"arrangement", label:"Arrangement", icon:Box, hint:"Sélectionne une pièce, choisis sa zone sur le mannequin puis ajuste sa position avant de simuler."},
  {id:"essayage", label:"Essayage", icon:Shirt, hint:"Lance le drapé, puis examine le vêtement de face, de profil et de dos. La carte d’allongement montre où le tissu s’étire."},
  {id:"coupe", label:"Coupe et export", icon:PanelTop, hint:"Dispose les gabarits sur la laize et imprime le patron à taille réelle."},
];

export function StageNav({active, change}) {
  return <nav className="studio-stages" aria-label="Étapes de confection">{stages.map(({id,label,icon:Icon}) =>
    <a key={id} href={"#studio/"+id} aria-current={active.id===id ? "step" : undefined} onClick={e=>{
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); change(id);
    }}><Icon size={16}/>{label}</a>)}</nav>;
}

export function StageHint({stage, go}) {
  const next = stages[stages.indexOf(stage)+1];
  return <div className="studio-step-hint"><p>{stage.hint}</p>
    {next && <button onClick={()=>go(next.id)} aria-label={"Continuer vers "+next.label}>{next.label}<ChevronRight size={15}/></button>}
  </div>;
}

const faces = {front:"Devant",back:"Dos",left:"Gauche",right:"Droite"};
const levels = {shoulder:"Épaules",chest:"Poitrine",waist:"Taille",hip:"Bassin"};
export function ArrangementDesk({pieces, selected, mount, select, place}) {
  const set = patch => place(selected.id, patch);
  const leg = mount.zone==="leftLeg" || mount.zone==="rightLeg";
  const heights = leg ? {waist:"Taille",hip:"Bassin",crotch:"Entrejambe",knee:"Genou",ankle:"Cheville"} : levels;
  return <section><h2>Placement des pièces</h2>{selected ? <div className="studio-fields studio-mounts">
    <label>Pièce<select value={selected.id} onChange={e=>select(e.target.value)}>{pieces.map(part=><option key={part.id} value={part.id}>{part.name}</option>)}</select></label>
    <label>Zone du mannequin<select value={mount.zone || "torso"} onChange={e=>{
      const zone=e.target.value;
      set({zone,face:zone==="leftArm" ? "left" : zone==="rightArm" ? "right" : "front",
        level:zone.endsWith("Leg") ? "waist" : "shoulder",x:0,y:0,surfaceDepth:null});
    }}><option value="torso">Buste et bassin</option><option value="leftArm">Bras gauche</option><option value="rightArm">Bras droit</option><option value="leftLeg">Jambe gauche</option><option value="rightLeg">Jambe droite</option></select></label>
    <label>Face<select value={mount.face} onChange={e=>set({face:e.target.value,surfaceDepth:null})}>{Object.entries(faces).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
    {(!mount.zone || mount.zone==="torso" || leg) && <label>Hauteur<select value={leg && !heights[mount.level] ? "waist" : mount.level} onChange={e=>set({level:e.target.value,surfaceDepth:null})}>{Object.entries(heights).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>}
    {[...Object.entries(placementAxes).map(([key,axis])=>[key,axis.name,...axis.limits]),["rotation","Rotation",-180,180]].map(([key,title,min,max])=>
      <NumberField key={selected.id+"/"+key} id={"arrangement-"+key} label={title} min={min} max={max} value={mount[key] ?? 0}
        unit={key==="rotation" ? "°" : "cm"} onChange={value=>{if(value!==(mount[key] ?? 0))set({[key]:value});}}/>)}
    <button className="outline" type="button" disabled={!mount.x && !mount.y && !mount.rotation}
      onClick={()=>set({x:0,y:0,rotation:0})}>Recentrer dans cette zone</button>
  </div> : <p>Valide une pièce dans Patron pour la placer sur le mannequin.</p>}</section>;
}

export function FabricDesk({p, edit, openSwatches}) {
  const preset=p.settings.clothPhysics?.preset ?? "cotton";
  return <section className="studio-fabric-settings" aria-label="Réglages du tissu principal"><div className="studio-fields studio-fabric">
    <label>Matière simulée<select value={preset} onChange={e=>{const preset=e.target.value;
      edit(old=>({...old,settings:{...old.settings,clothPhysics:{preset}}}));}}>{Object.entries(fabrics).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>
    <label>Couleur<input type="color" value={p.settings.fabric?.color ?? p.settings.color ?? "#62867c"} onChange={e=>{const color=e.target.value;edit(old=>({...old,settings:{...old.settings,color,...(old.settings.fabric && {fabric:{...old.settings.fabric,color}})}}),"couleur");}}/></label>
  </div><div className="studio-textile-settings"><button className="outline" onClick={openSwatches}><Layers size={15}/>Tissus et motifs par pièce</button>
    <details><summary>Propriétés physiques</summary><ClothProperties values={p.settings.clothPhysics ?? {preset}}
      update={clothPhysics=>edit(old=>({...old,settings:{...old.settings,clothPhysics}}))}/></details></div></section>;
}

export function CutDesk({p,draft,edit,selectedId,onSelectPiece,onPDF,onGuide,onBackup,canExportMesh,onOBJ,ready}) {
  const [view,setView]=useState("print");
  const [printing,setPrinting]=useState(false);
  function setting(key,value) { edit(old=>({...old,settings:{...old.settings,[key]:value}})); }
  return <section className="studio-output" aria-label="Coupe et impression">
    <header className="studio-output-head">
      <nav aria-label="Préparation de la coupe">
        <button type="button" aria-pressed={view==="print"} onClick={()=>setView("print")}><FileText size={16}/>Impression</button>
        <button type="button" aria-pressed={view==="layout"} onClick={()=>setView("layout")}><Scissors size={16}/>Placement sur tissu</button>
      </nav>
      <div className="print-output-actions">
        <button type="button" className="outline" disabled={!ready} onClick={()=>setPrinting(true)}><Printer size={15}/>Imprimer en A4 · 100 %</button>
        <button type="button" className="primary" disabled={!ready} onClick={onPDF}><FileText size={15}/>Exporter tout en PDF</button>
      </div>
    </header>
    {view==="print" ? <StudioPrintDesk p={p} draft={draft} edit={edit} selectedId={selectedId} onSelectPiece={onSelectPiece}/> :
    <div className="studio-output-layout"><div className="studio-group-head"><h2>Plan de coupe</h2>
      {draft?.layout?.placements?.length>0 && <div className="studio-yardage" aria-label="Métrage à prévoir">
        {[{material:"main",name:draft.layout.fabricLabel || "Tissu principal",layout:draft.layout},...(draft.materialLayouts ?? [])].map(bolt=>
          <span key={bolt.material}>{bolt.name} · <strong>{fmt(bolt.layout.purchaseCm)} cm</strong></span>)}
      </div>}</div>
      {draft?.layout?.placements?.length ? <PlacementEditor p={p} draft={draft} edit={edit}/> :
        <><p>{draft?.layoutError || (draft ? "Valide une pièce dans Patron pour afficher le plan de coupe." : "Calcul du plan de coupe…")}</p>
          <div className="studio-cut-fallback"><NumberField label="Laize utile" value={p.settings.fabricWidth} min={25} max={350} onChange={v=>setting("fabricWidth",v)}/>
            <Toggle label="Tissu au pli" value={!!p.settings.fabricFold} onChange={v=>setting("fabricFold",v)}/></div></>}
    </div>}
    <footer className="studio-output-files">
      <button disabled={!ready} onClick={onGuide}><BookOpen size={15}/>Notice de montage</button>
      <button disabled={!canExportMesh} onClick={onOBJ}><Box size={15}/>Vêtement 3D (.obj)</button>
      <button onClick={onBackup}><Save size={15}/>Projet modifiable (.json)</button>
    </footer>
    {!!draft?.openPieceCount && <p className="print-pending">Valide les esquisses dans Patron pour les inclure dans le PDF.</p>}
    {draft?.layoutError && view==="print" && <p className="inline-error" role="alert">{draft.layoutError}</p>}
    {printing && <PrintA4Dialog project={p} close={()=>setPrinting(false)}/>}
  </section>;
}
