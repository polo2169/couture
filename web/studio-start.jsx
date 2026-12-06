import React, { useRef, useState } from "react";
import { Dialog } from "./dialogs";
import { MODELS } from "./models";
import { fillMeasures, MEASURES, PROFILES } from "./catalog";
import { api, makeProject } from "./project";
import { readStudioProjectFile } from "./library";
import { readDxf, dxfPieces, dxfUnits } from "./studio-dxf";
import { studioProject, studioTemplates } from "./studio-model";

const fields = ["height","chest","waist","hip"];
function mannequin(source, profile) {
  const values = source.profile===profile ? source.measures : source.profileMeasures?.[profile];
  return fillMeasures("custom",profile,values);
}

export function StudioStart({source,active,create,close,initialChoice="tee",initialModel}) {
  const [choice,choose]=useState(initialChoice), [catalog,setCatalog]=useState(initialModel ?? MODELS[0].id);
  const model=MODELS.find(item=>item.id===catalog);
  const [localDraft]=useState(()=>{
    try {const saved=JSON.parse(localStorage.getItem("lisiere:studio:drawing"));
      return saved?.garment==="custom" && Array.isArray(saved.settings?.customPieces) ? saved : null;
    }catch{return null;}
  });
  const [profile,setProfile]=useState(source.profile), [name,setName]=useState(studioTemplates[initialChoice]?.name ??
    (initialChoice==="catalog" ? model.name : active?.name ?? "")), [file,setFile]=useState(null);
  const [measures,setMeasures]=useState(()=>mannequin(source,source.profile));
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [drawing,setDrawing]=useState(null), [layer,setLayer]=useState(""), [unit,setUnit]=useState("");
  const inputToken=useRef(0);
  function chooseBase(value) {
    inputToken.current++; choose(value); setError(""); setFile(null);setDrawing(null);
    setName(studioTemplates[value]?.name ?? (value==="local" ? localDraft.name : value==="active" ? active.name+" — dessin" : value==="catalog" ? model.name : ""));
  }
  async function openDxf(file) {
    const token=++inputToken.current;
    setDrawing(null);setError("");setName("");
    if(!file) return;
    try {
      if(file.size>5*1024*1024) throw new Error("Choisis un DXF texte de moins de 5 Mo.");
      const drawing=readDxf(await file.text());
      if(token!==inputToken.current) return;
      setDrawing(drawing);setLayer(drawing.layers[0]);setUnit(drawing.units || "");setName(file.name.replace(/\.dxf$/i,"").slice(0,70));
    } catch(e) { if(token===inputToken.current) setError(e.message); }
  }
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const body={...source,profile,measures};
      if (profile!==source.profile || fields.some(key=>measures[key]!==source.measures[key])) delete body.measurementReference;
      let next;
      if (choice==="dxf") {
        next=studioProject(body,"blank");
        next.settings.customPieces=dxfPieces(drawing,layer || null,unit);
      } else if (choice==="local") {
        next=localDraft;
      } else if (choice==="file") {
        next=await readStudioProjectFile(file);
      } else if (choice==="catalog" || choice==="active") {
        const original=choice==="active" ? active : makeProject(model.name,model.garment,body,model.patternId);
        next=await api("drawing/from-pattern","POST",original);
      } else next=studioProject(body,choice);
      const project={...next,name:name.trim() || next.name,settings:{...next.settings,studio:true}};
      await create(project);
      if(choice==="local"){try{localStorage.removeItem("lisiere:studio:drawing");}catch{}}
    } catch (reason) { setError(reason.message); setBusy(false); }
  }
  return <Dialog title="Nouveau projet de couture" close={()=>{if(!busy)close();}}>
    <form className="studio-dialog" onSubmit={submit}><label>Point de départ<select value={choice} onChange={e=>chooseBase(e.target.value)}>
      {Object.entries(studioTemplates).map(([v,{name:n}])=><option key={v} value={v}>{v==="blank" ? "Page blanche" : n}</option>)}
      <option value="catalog">Patron du catalogue</option>
      {localDraft && <option value="local">Brouillon de cet appareil · {localDraft.name}</option>}
      {active?.garment!=="custom" && active && <option value="active">Copie du projet actif · {active.name}</option>}
      <option value="dxf">Contours de couture DXF</option>
      <option value="file">Projet Lisière (.json)</option>
    </select></label>
    {choice==="catalog" && <label>Modèle<select value={catalog} onChange={e=>{
      const selected=MODELS.find(m=>m.id===e.target.value); setCatalog(selected.id);setName(selected.name);
    }}>{MODELS.filter(m=>m.garment!=="custom").map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
    {(choice==="catalog" || choice==="active") && <p>Le studio reprend les contours et les repères du patron. Dans le menu de la pièce, déplie les gabarits au pli ou développe les paires avant de définir les coutures et le placement.</p>}
    {choice==="dxf" && <><label>Fichier DXF<input type="file" accept=".dxf" required onChange={e=>openDxf(e.target.files[0])}/></label>
      <p>Choisis les lignes de couture sous forme de polylignes 2D fermées dans l’espace objet. L’atelier ajoutera les marges de coupe.</p>
      {drawing && <><label>Calque des lignes de couture<select value={layer} onChange={e=>setLayer(e.target.value)}>
        {drawing.layers.map(n=><option key={n}>{n}</option>)}{drawing.layers.length>1 && <option value="">Tous les calques</option>}
      </select></label><label>Unité du fichier<select required value={unit} onChange={e=>setUnit(e.target.value)}>
        <option value="" disabled>Choisir l’unité</option>{Object.entries(dxfUnits).map(([v,n])=><option key={v} value={v}>{n}</option>)}
      </select></label><p>{drawing.shapes.filter(shape=>!layer || shape.layer===layer).length} contour(s) à importer{drawing.skipped ? " · "+drawing.skipped+" autre(s) entité(s) ignorée(s)" : ""}.</p></>}
    </>}
    {choice==="file" ? <label>Sauvegarde à ouvrir<input type="file" accept=".json,application/json" required onChange={e=>setFile(e.target.files[0] || null)}/></label>
      : <label>Nom du projet<input required maxLength={70} value={name} onChange={e=>setName(e.target.value)}/></label>}
    {!["file","active","local"].includes(choice) && <fieldset className="studio-base-measures"><legend>Mannequin de départ</legend>
      <label>Morphologie<select value={profile} onChange={e=>{setProfile(e.target.value);setMeasures(mannequin(source,e.target.value));}}>
        {Object.keys(PROFILES).map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</select></label>
      {fields.map(key=><label key={key}>{MEASURES[key][0]} (cm)<input type="number" step=".1" required min={MEASURES[key][1]} max={MEASURES[key][2]} value={measures[key] ?? PROFILES[profile][key]} onChange={e=>setMeasures({...measures,[key]:e.target.value==="" ? "" : e.target.valueAsNumber})}/></label>)}
    </fieldset>}
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy || (choice==="file" ? !file : !name.trim()) || (choice==="dxf" && (!drawing || !unit))}>{busy ? "Création…" : "Créer le projet"}</button>
    </form></Dialog>;
}
