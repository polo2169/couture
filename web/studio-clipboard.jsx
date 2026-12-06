import React, { useEffect, useRef, useState } from "react";
import { ClipboardPaste, Copy, CopyPlus, Crosshair, Scissors } from "lucide-react";
import { pieceFabricProject } from "./fabric-zones";
import { selectedFabric } from "./fabrics";
import { canCopySketch, copySketch, cutSketch, decodeSketch, encodeSketch, pasteSketch } from "./studio-clipboard-model.js";
import "./studio-clipboard.css";

const storageKey = "lisiere:studio:clipboard";
let remembered = "";
let localOnly = false;

function remember(text) {
  remembered = text;
  try { sessionStorage.setItem(storageKey,text); } catch { /* Memory still works on private or full storage. */ }
}

function recalled() {
  if (remembered) return remembered;
  try { return sessionStorage.getItem(storageKey) || ""; } catch { return ""; }
}

export function fabricOf(project,id,material) {
  const resolved = pieceFabricProject(project,id,material);
  const spec = selectedFabric(resolved);
  return {...spec,...(resolved.settings.color && {color:resolved.settings.color})};
}

export function StudioClipboard({project,selection,pieceIds,layouts,busy,active,svg,commit,onSelect,onMessage,onError}) {
  const [precise,setPrecise] = useState(false);
  const [xy,setXY] = useState(["",""]);
  const [working,setWorking] = useState(false);
  const current = useRef(project), mounted = useRef(true), locked = useRef(false);
  current.current = project;
  useEffect(()=>{
    mounted.current = true;
    return ()=>{mounted.current=false;};
  },[]);
  const canCopy = canCopySketch(selection,pieceIds);
  function payload() {
    return copySketch(project,selection,pieceIds,layouts,fabricOf);
  }
  async function store(text,event) {
    remember(text);
    localOnly = true;
    try {
      if(event?.clipboardData){
        event.clipboardData.setData("text/plain",text);
        event.preventDefault();
        localOnly = false;
      }else if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(text);
        if(remembered===text)localOnly=false;
      }
    }catch{ /* The same-tab clipboard remains available on HTTP or when OS access is denied. */ }
  }
  async function copy(event) {
    try {
      const data = payload();
      await store(encodeSketch(data),event);
      if (!mounted.current) return;
      onError?.("");
      onMessage?.(data.kind==="trace" ? "Tracé copié." : data.items.length===1 ? "Pièce copiée." : data.items.length+" pièces copiées.");
    } catch (reason) { if (mounted.current) onError?.(reason.message); }
  }
  async function cut(event) {
    if(busy || locked.current || !canCopy)return;
    locked.current=true;
    setWorking(true);
    try {
      const result=cutSketch(project,selection,pieceIds,layouts,fabricOf);
      // store() makes the selection available in this tab synchronously.
      void store(result.text,event);
      if(current.current!==project || !await commit(result.project) || !mounted.current)return;
      onSelect(result.selection?.id ?? "",result.selection,result.pieceIds);
      svg.current?.focus({preventScroll:true});
      onMessage?.(result.payload.kind==="trace" ? "Tracé coupé." : result.payload.items.length===1 ? "Pièce coupée." : result.payload.items.length+" pièces coupées.");
    }catch(reason){if(mounted.current)onError?.(reason.message);}
    finally{locked.current=false;if(mounted.current)setWorking(false);}
  }
  async function clipboardText() {
    if (!localOnly && navigator.clipboard?.readText) {
      try { return await navigator.clipboard.readText(); }
      catch { /* Some browsers limit reads to a native paste gesture. */ }
    }
    return recalled();
  }
  async function place({event,duplicate=false,at}={}) {
    if (busy || locked.current) return;
    const source = project;
    locked.current = true;
    setWorking(true);
    try {
      let data;
      if (duplicate) data = payload();
      else {
        const supplied = event?.clipboardData?.getData("text/plain");
        const text = localOnly ? recalled() : supplied ?? await clipboardText();
        if (!text) throw new Error("Copie d’abord une pièce, un bord ou un tracé dans le patron.");
        data = decodeSketch(text);
        if (event) event.preventDefault();
      }
      if (!mounted.current || current.current!==source) return;
      const result = pasteSketch(source,data,selection?.id,layouts,at,fabricOf);
      if (!await commit(result.project) || !mounted.current) return;
      const {id} = result.selection;
      onSelect(id,result.selection,result.pieceIds);
      setPrecise(false);
      svg.current?.focus({preventScroll:true});
      const trace=["edge","draftEdge","internal"].includes(result.selection.kind);
      const subject = trace ? "Tracé" : result.pieceIds.length===1 ? "Pièce" : result.pieceIds.length+" pièces";
      const operation = duplicate ? "dupliqué" : "collé";
      const ending = trace ? "" : result.pieceIds.length===1 ? "e" : "es";
      onMessage?.(subject+" "+operation+ending+".");
    } catch (reason) { if (mounted.current) onError?.(reason.message); }
    finally {
      locked.current = false;
      if (mounted.current) setWorking(false);
    }
  }
  useEffect(()=>{
    if (!active) return;
    function owns(event) {
      const target = event.target;
      return !event.defaultPrevented && !document.querySelector("dialog[open]") && !svg.current?.closest("[hidden]")
        && svg.current?.getClientRects().length && !target.closest?.("input,textarea,select,[contenteditable=true]")
        && (target===document.body || target===document || target.closest?.(".studio-paper,.studio-inventory"))
        && !document.getSelection()?.toString();
    }
    function onCopy(event) { if (owns(event) && canCopy && !busy) copy(event); }
    function onCut(event) { if (owns(event)) cut(event); }
    function onPaste(event) { if (owns(event)) place({event}); }
    function onKey(event) {
      const key=event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ["d","x"].includes(key)
        && owns(event) && canCopy) {
        event.preventDefault();
        if (!event.repeat) {if(key==="x")cut();else place({duplicate:true});}
      }
    }
    window.addEventListener("copy",onCopy);
    window.addEventListener("cut",onCut);
    window.addEventListener("paste",onPaste);
    window.addEventListener("keydown",onKey);
    return ()=>{
      window.removeEventListener("copy",onCopy);
      window.removeEventListener("cut",onCut);
      window.removeEventListener("paste",onPaste);
      window.removeEventListener("keydown",onKey);
    };
  });
  if (!active) return null;
  const disabled = busy || working;
  const values = xy.map(v=>v.trim() ? Number(v.replace(",",".")) : NaN);
  return <div className="studio-clipboard" role="group" aria-label="Presse-papiers de l’esquisse">
    <button type="button" disabled={!canCopy || disabled} onClick={()=>cut()} title="Couper (⌘/Ctrl+X)" aria-keyshortcuts="Meta+X Control+X"><Scissors size={14}/>Couper</button>
    <button type="button" disabled={!canCopy || disabled} onClick={()=>copy()} title="Copier (⌘/Ctrl+C)" aria-keyshortcuts="Meta+C Control+C"><Copy size={14}/>Copier</button>
    <button type="button" disabled={disabled} onClick={()=>place()} title="Coller (⌘/Ctrl+V)" aria-keyshortcuts="Meta+V Control+V"><ClipboardPaste size={14}/>Coller</button>
    <button type="button" className="studio-precise-toggle" aria-label="Coller à des coordonnées" title="Coller à des coordonnées" aria-expanded={precise}
      disabled={disabled} onClick={()=>setPrecise(v=>!v)}><Crosshair size={14}/></button>
    <button type="button" disabled={!canCopy || disabled} onClick={()=>place({duplicate:true})} title="Dupliquer (⌘/Ctrl+D)" aria-keyshortcuts="Meta+D Control+D"><CopyPlus size={14}/>Dupliquer</button>
    {precise && <form className="studio-paste-point" onSubmit={event=>{event.preventDefault();if(values.every(Number.isFinite))place({at:values});}}>
      <span>Centre du collage en cm</span>
      {["X","Y"].map((axis,i)=><label key={axis}>{axis}<input aria-label={axis+" du collage"} inputMode="decimal" required
        value={xy[i]} onChange={event=>setXY(xy.map((v,k)=>k===i ? event.target.value : v))}/></label>)}
      <button type="submit" disabled={disabled || !values.every(Number.isFinite)}>Placer la copie</button>
      <small>Coordonnées de la feuille pour les pièces, de la pièce pour un tracé interne.</small>
    </form>}
  </div>;
}
