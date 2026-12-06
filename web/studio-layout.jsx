import React, { useEffect, useRef, useState } from "react";
import { Box, Columns2, Grid2X2 } from "lucide-react";

const storageKey = "lisiere:studio:views";
const clamp = value => Math.max(25,Math.min(75,value));
const modes = [[Grid2X2,"2d","Plan seul"],[Columns2,"both","Les deux"],[Box,"3d","Mannequin seul"]];

export function useStudioLayout(stage) {
  const [small,setSmall] = useState(()=>matchMedia("(max-width:760px)").matches);
  const [prefs,setPrefs] = useState(()=>{
    try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; }
  });
  useEffect(()=>{
    const query=matchMedia("(max-width:760px)"), resize=()=>setSmall(query.matches);
    query.addEventListener("change",resize);
    return ()=>query.removeEventListener("change",resize);
  },[]);
  useEffect(()=>{
    try { localStorage.setItem(storageKey,JSON.stringify(prefs)); } catch { /* Session settings remain usable. */ }
  },[prefs]);
  const key=(small ? "narrow-" : "wide-")+stage, splitKey=small ? "stacked" : "sideBySide";
  const preferred = prefs[key];
  const view=modes.some(([,id])=>id===preferred) ? preferred
    : !small ? "both" : ["arrangement","essayage"].includes(stage) ? "3d" : "2d";
  const split=Number.isFinite(prefs[splitKey]) ? clamp(prefs[splitKey]) : 48;
  return {view,small,split,
    setView:v=>setPrefs(old=>({...old,[key]:v})),
    setSplit:v=>setPrefs(old=>({...old,[splitKey]:clamp(Math.round(v))}))};
}

export function StudioViewSwitch({layout}) {
  return <div className="studio-switch" role="group" aria-label="Vues de l’atelier">
    {modes.map(([Icon,id,name])=><button type="button" key={id} aria-label={name} title={name} aria-pressed={layout.view===id}
      onClick={()=>layout.setView(id)}><Icon size={16}/><span>{name}</span></button>)}
  </div>;
}

export function StudioSplitter({layout}) {
  const gesture=useRef(null);
  const {small,split,setSplit}=layout;
  useEffect(()=>()=>gesture.current?.abort(),[]);
  function start(event) {
    if (event.button!==0 || !event.isPrimary) return;
    event.preventDefault();
    const element=event.currentTarget, rect=element.parentElement.getBoundingClientRect();
    element.focus({preventScroll:true});
    const id=event.pointerId, startAt=small ? event.clientY : event.clientX;
    const extent=small ? element.parentElement.querySelector(".studio-avatar").offsetHeight*100/split : rect.width-element.offsetWidth;
    gesture.current?.abort();
    const controller=new AbortController();
    gesture.current=controller;
    const options={signal:controller.signal,capture:true};
    function move(e) {
      if(e.pointerId===id)setSplit(split+((small ? e.clientY : e.clientX)-startAt)*100/Math.max(1,extent));
    }
    function stop(e) {
      if(e.pointerId!==undefined && e.pointerId!==id)return;
      controller.abort();
      gesture.current=null;
    }
    window.addEventListener("pointermove",move,options);
    window.addEventListener("pointerup",stop,options);
    window.addEventListener("pointercancel",stop,options);
    window.addEventListener("blur",stop,options);
    element.setPointerCapture(id);
  }
  function key(event) {
    const step=event.shiftKey ? 10 : 2;
    const values=small ? {ArrowUp:split-step,ArrowDown:split+step} : {ArrowLeft:split-step,ArrowRight:split+step};
    const next={...values,Home:25,End:75,Enter:50}[event.key];
    if (next!==undefined) {event.preventDefault();setSplit(next);}
  }
  return <div role="separator" aria-label="Répartir le mannequin et le plan" aria-orientation={small ? "horizontal" : "vertical"}
    aria-valuemin={25} aria-valuemax={75} aria-valuenow={split} aria-valuetext={split+" % pour le mannequin"}
    aria-controls="studio-avatar-pane studio-pattern-pane" tabIndex={0} className="studio-divider"
    title="Glisser pour répartir les vues. Double-cliquer pour les égaliser."
    onPointerDown={start}
    onKeyDown={key} onDoubleClick={()=>setSplit(50)}><span aria-hidden="true"/></div>;
}
