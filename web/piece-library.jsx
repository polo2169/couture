import React, { useEffect, useRef, useState } from "react";
import { Dialog } from "./dialogs";
import { api, fmt } from "./project";
import { drawingControlPoints, piecePath } from "./custom-drawing-geometry.js";

function PiecePreview({item}) {
  const piece = item.piece;
  const shape = item.preview?.cut || drawingControlPoints(piece);
  const xs=shape.map(p=>p[0]), ys=shape.map(p=>p[1]);
  const x=Math.min(...xs), y=Math.min(...ys), w=Math.max(...xs)-x, h=Math.max(...ys)-y;
  const pad=Math.max(1,Math.max(w,h)*.07);
  return <figure className="shelf-preview">
    <svg role="img" aria-label={"Tracé de "+piece.name} viewBox={[x-pad,y-pad,w+2*pad,h+2*pad].join(" ")}>
      {item.preview ? <>
        <polygon points={shape.map(p=>p.join(",")).join(" ")} fill="#e2e4d8" stroke="#525d47" vectorEffect="non-scaling-stroke"/>
        <polygon points={item.preview.seam.map(p=>p.join(",")).join(" ")} fill="none" stroke="#788367" strokeDasharray="3 3" vectorEffect="non-scaling-stroke"/>
      </> : <path d={piecePath(piece)} fill="#e2e4d8" stroke="#525d47" vectorEffect="non-scaling-stroke"/>}
    </svg>
    <figcaption>{piece.name} · {fmt(w)} × {fmt(h)} cm</figcaption>
  </figure>;
}

export function PieceLibrary({p, draft, ws, close, selected, selectPiece, onDrawing}) {
  const [list,setList] = useState([]), [chosen,select] = useState(selected || draft?.pieces?.[0]?.id || "");
  const [name,setName] = useState(""), [entry,setEntry] = useState("");
  const [preview,setPreview] = useState(null);
  const [message,setMessage] = useState(""), [busy,setBusy] = useState(false);
  const subject = draft?.pieces?.find(piece => piece.id === chosen) || draft?.pieces?.[0];
  const live = useRef(p);
  live.current = p;
  useEffect(() => {setName(subject?.name || "");}, [subject?.id,subject?.name]);
  useEffect(() => {
    const controller = new AbortController();
    api("drawing/library", "GET", undefined, {signal:controller.signal}).then(rows=>{
      setList(rows); setEntry(rows[0]?.id || "");
    }).catch(e=>{if (!controller.signal.aborted) setMessage(e.message);});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setPreview(null);
    if (!entry) return;
    const controller = new AbortController();
    api("drawing/library/"+entry,"GET",undefined,{signal:controller.signal}).then(setPreview)
      .catch(e=>{if (!controller.signal.aborted) setMessage(e.message);});
    return () => controller.abort();
  }, [entry]);
  async function run(task) {
    setBusy(true);setMessage("");
    try {await task();} catch(e) {setMessage(e.message);} finally {setBusy(false);}
  }
  async function addItem() {
    const item = await api("drawing/library/"+entry);
    const piece = item.piece;
    const source = p.garment === "custom" ? p : await api("drawing/from-pattern","POST",p);
    const settings = {...source.settings, customPieces:[...(source.settings.customPieces||[]),piece],
      pieceFabrics:{...source.settings.pieceFabrics}, customMounts:{...source.settings.customMounts,[piece.id]:item.mount}};
    for (const [layer,spec] of Object.entries(item.fabrics))
      settings.pieceFabrics[layer+"/"+piece.id] = spec;
    for (const {material,suffix,spec} of item.finishFabrics ?? [])
      settings.pieceFabrics[material+"/"+piece.id+suffix] = spec;
    const next = {...source,settings};
    if (p.garment === "custom") {
      await api("pattern","POST",next);
      if (live.current !== p) throw new Error("Le dessin a changé. Sélectionnez à nouveau la pièce.");
      ws.edit(old=>old===p ? next : old);
    } else await ws.importProject(next);
    selectPiece(piece.id);close();onDrawing?.();
  }
  return <Dialog title="Bibliothèque de pièces" close={close}><div className="piece-library">
    {subject && <form onSubmit={e=>{e.preventDefault();run(async()=>{
      const row=await api("drawing/library","POST",{project:p,pieceId:subject.id,name});
      setList(old=>[row,...old]);setEntry(row.id);setMessage("Pièce enregistrée dans la bibliothèque de l’atelier.");
    });}}>
      <h3>Conserver une pièce du patron</h3>
      <label>Gabarit du projet <select aria-label="Gabarit du projet" value={subject.id} onChange={e=>select(e.target.value)}>
        {draft.pieces.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Nom dans la bibliothèque <input required maxLength={64} value={name} onChange={e=>setName(e.target.value)}/></label>
      <button className="outline" disabled={busy || !name.trim()}>Enregistrer la pièce</button>
    </form>}
    <h3>Réutiliser une pièce</h3>
    {list.length ? <><label>Pièce enregistrée <select aria-label="Pièce enregistrée" value={entry} onChange={e=>setEntry(e.target.value)}>
      {list.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      {preview && <PiecePreview item={preview}/>}
      <p>La pièce garde les dimensions auxquelles elle a été enregistrée.</p>
      <button className="primary" disabled={busy || !entry} onClick={()=>run(addItem)}>{p.garment==="custom" ? "Ajouter au dessin" : "Ajouter à une copie dessinée"}</button></>
      : <p>Les pièces enregistrées ici seront disponibles dans les autres projets de cet atelier.</p>}
    {message && <p role="status">{message}</p>}
  </div></Dialog>;
}

export function CopyDrawing({p,ws,close,done}) {
  const [busy,setBusy] = useState(false),[error,setError] = useState("");
  async function copy() {
    setBusy(true);setError("");
    try {const copy = await api("drawing/from-pattern","POST",p); await ws.importProject(copy); done();}
    catch(e) {setBusy(false);setError(e.message);}
  }
  return <Dialog title="Dessiner à partir de ce patron" close={close}>
    <p>Créer un dessin modifiable aux mensurations de « {p.name} ». La copie reprend les pièces, les repères, les tissus et les marges actuelles. Tu peux ensuite déplacer les sommets et courber les bords.</p>
    <p>Dans le dessin libre, le mannequin présente un exemplaire de chaque gabarit. Règle leur position et indique les bords à assembler dans « Assemblage des pièces ».</p>
    <button className="primary" disabled={busy} onClick={copy}>{busy ? "Copie en cours…" : "Créer le dessin"}</button>
    {error && <p role="alert">{error}</p>}
  </Dialog>;
}
