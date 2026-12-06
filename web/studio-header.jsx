import React, { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, CircleHelp, FilePlus2, FolderOpen, PanelLeft, Pause, Play, Redo2, RotateCcw, Save, Undo2 } from "lucide-react";
import { Brand } from "./brand";
import { StudioViewSwitch } from "./studio-layout";
import { StageNav } from "./studio-workflow";

import "./studio-header.css";

export function StudioHeader({projectName,stage,navigate,site,status,layout,dockButton,showObjects,toggleObjects,
  undo,redo,canUndo,canRedo,newProject,save,canSave,running,started,canPlay,simulate,restart}) {
  const [menu,setMenu]=useState(null);
  const stageButton=useRef(null), projectButton=useRef(null);
  const StageIcon=stage.icon;
  useEffect(()=>{
    if(!menu)return;
    const trigger=menu==="project" ? projectButton : stageButton;
    function outside(event){
      if(!trigger.current?.parentElement.contains(event.target))setMenu(null);
    }
    function key(event){
      if(event.key==="Escape"){
        event.preventDefault();setMenu(null);trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    document.addEventListener("keydown",key);
    return ()=>{
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("focusin",outside);
      document.removeEventListener("keydown",key);
    };
  },[menu]);
  const run=fn=>()=>{setMenu(null);fn();};
  const action=running ? "Pause" : started ? "Reprendre" : "Simuler";
  return <header className="studio-header" aria-label="Commandes du studio">
    <div className="studio-header-menu">
      <button ref={projectButton} className="studio-project-menu" aria-label="Menu du projet" aria-expanded={menu==="project"}
        aria-controls="studio-project-menu" title="Menu du projet" onClick={()=>setMenu(menu==="project" ? null : "project")}><Brand/><ChevronDown size={13}/></button>
      {menu==="project" && <nav id="studio-project-menu" className="studio-popover" aria-label="Projet et bibliothèque">
        <div className="studio-menu-project"><strong>{projectName}</strong><small>{status}</small></div>
        <button onClick={run(newProject)}><FilePlus2/>Nouveau projet</button>
        {save && <button onClick={run(save)} disabled={!canSave}><Save/>Enregistrer le projet</button>}
        <button onClick={run(site.projects)}><FolderOpen/>Mes projets</button>
        <button onClick={run(site.catalog)}><BookOpen/>Patrons</button>
        <button onClick={run(restart)}><RotateCcw/>Replacer les pièces</button>
        <button onClick={run(site.help)}><CircleHelp/>Aide du studio</button>
      </nav>}
    </div>
    <button className="studio-dock-toggle" ref={dockButton} onClick={toggleObjects} aria-expanded={showObjects}
      aria-controls="studio-objects" aria-label="Panneau du projet" title="Pièces, coutures, finitions et tissus"><PanelLeft size={18}/></button>
    <h1 title={projectName}>{projectName}</h1>
    <div className="studio-header-menu studio-stage-menu">
      <button ref={stageButton} aria-label={"Étape de confection · "+stage.label} aria-controls="studio-stage-menu" aria-expanded={menu==="stage"}
        title="Changer d’étape" onClick={()=>setMenu(menu==="stage" ? null : "stage")}><StageIcon size={16}/><span>{stage.label}</span><ChevronDown size={13}/></button>
      {menu==="stage" && <div className="studio-popover" id="studio-stage-menu">
        <StageNav active={stage} change={id=>{setMenu(null);navigate(id);stageButton.current?.focus();}}/>
        {layout && <div className="studio-menu-views"><StudioViewSwitch layout={{...layout,setView:v=>{layout.setView(v);setMenu(null);stageButton.current?.focus();}}}/></div>}
      </div>}
    </div>
    {layout && <div className="studio-header-views"><StudioViewSwitch layout={layout}/></div>}
    <div className="studio-header-actions">
      <span className="studio-header-status" title={status} aria-label={status}>{status}</span>
      <div className="studio-history">
        <button title="Annuler (⌘/Ctrl+Z)" aria-label="Annuler" disabled={!canUndo} onClick={undo}><Undo2 size={16}/></button>
        <button title="Rétablir (⌘/Ctrl+Maj+Z)" aria-label="Rétablir" disabled={!canRedo} onClick={redo}><Redo2 size={16}/></button>
      </div>
      {save && <button className="studio-header-save" disabled={!canSave} onClick={save} aria-label="Enregistrer" title="Enregistrer"><Save size={16}/></button>}
      <button className="studio-run" disabled={!canPlay} aria-label={action} aria-pressed={running} title={action} onClick={simulate}>
        {running ? <Pause size={15}/> : <Play size={15}/>}<span>{action}</span>
      </button>
    </div>
  </header>;
}
