import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BookOpen, CircleHelp, FolderOpen, PanelsTopLeft } from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import { api, useWorkspace } from "./project";
import { Dialog } from "./dialogs";
import { Library } from "./library";
import { PatternGallery } from "./pattern-gallery";
import { Studio } from "./studio";
import { StudioStart } from "./studio-start";
import { stages } from "./studio-workflow";
import "./style.css";

import { Brand } from "./brand";

const defaultMannequin = { profile: "femme", measures: {} };
const pages = [
  ["studio/patron", "Studio 2D/3D", PanelsTopLeft],
  ["patrons", "Patrons", BookOpen],
  ["projets", "Mes projets", FolderOpen],
];

function currentRoute() {
  const hash = location.hash.slice(1);
  const [page, step] = hash.split("/");
  if (page === "patrons" || page === "projets") return hash;
  if (page === "studio" && stages.some(stage => stage.id === step)) return hash;
  return "studio/patron";
}

function StudioEntry({ ws, step, navigate, siteNavigation, fallbackHeader }) {
  const source = ws.project;
  const legacy = source && source.garment !== "custom";
  const [result, setResult] = useState(null);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    if (!legacy) return;
    const controller = new AbortController();
    api("drawing/from-pattern", "POST", source, { signal: controller.signal })
      .then(project => {
        if (!controller.signal.aborted) setResult({ source, project });
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ source, error: error.message });
      });
    return () => controller.abort();
  }, [legacy, source, attempt]);

  if (legacy && (result?.source !== source || result.error)) {
    const error = result?.source === source && result.error;
    return (
      <>{fallbackHeader}<main className="loading">
        <h1>{source.name}</h1>
        <p role={error ? "alert" : "status"}>{error || "Préparation des pièces du patron…"}</p>
        {error && <button className="outline" onClick={() => {
          setResult(null);
          retry(n => n + 1);
        }}>Réessayer</button>}
      </main></>
    );
  }
  const revision = ws.records.find(row => row.id === ws.activeId)?.revision;
  const draftKey = legacy ? "lisiere:studio:drawing:" + ws.activeId + ":" + revision : undefined;
  return (
    <Studio
      key={draftKey ?? ws.activeId ?? "local"}
      ws={ws}
      stepId={step}
      navigate={navigate}
      siteNavigation={siteNavigation}
      initialDrawing={legacy ? result.project : undefined}
      draftKey={draftKey}
    />
  );
}

function App() {
  const ws=useWorkspace();
  const [route,setRoute]=useState(currentRoute);
  const [modal,setModal]=useState(null);
  const [error,setError]=useState("");
  const [section,id,view,part]=route.split("/");
  useEffect(()=>{
    function sync(){
      const route=currentRoute();
      if(location.hash!=="#"+route)history.replaceState(null,"","#"+route);
      setRoute(route);setModal(null);setError("");
    }
    sync();
    window.addEventListener("hashchange",sync);
    return ()=>window.removeEventListener("hashchange",sync);
  },[]);
  function go(route){
    setModal(null);setError("");
    if(location.hash!=="#"+route)location.hash=route;
    setRoute(route);
  }
  async function library(){
    try {await ws.list();go("projets");}
    catch(reason){setError(reason.message);}
  }
  async function create(project) {
    await ws.importProject(project);
    go("studio/patron");
  }
  const siteHeader = <header className="topbar">
      <button className="brand-button" aria-label="Lisière, ouvrir le studio" onClick={()=>go("studio/patron")}><Brand/></button>
      <i className="header-divider"/>
      <nav className="main-nav" aria-label="Navigation principale">{pages.map(([path,title,Icon])=>{
        const active=path.split("/")[0]===section;
        return <button key={path} aria-current={active?"page":undefined} className={(path.startsWith("studio/")?"studio-link ":"")+(active?"active":"")}
          onClick={()=>path==="projets" ? library() : go(path)}><Icon size={16}/>{title}</button>;
      })}</nav>
      <div className="header-right">
        {ws.project && (section!=="studio" || ws.project.garment==="custom") && <span className="save-state"><i/>{ws.status}</span>}
        <button className="help-btn" title="Aide du studio" aria-label="Aide du studio" onClick={()=>setModal({kind:"help"})}><CircleHelp size={19}/></button>
      </div>
    </header>;
  const loading=!ws.project && ws.status!=="Bibliothèque vide";
  return <>
    {(section!=="studio" || loading) && siteHeader}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {section==="patrons" ? <PatternGallery source={ws.project} activeId={id}
      initialPiece={view==="pieces"?part:undefined} select={id=>go(id?"patrons/"+id:"patrons")}
      openStudio={(model,source)=>setModal({kind:"new",choice:model?"catalog":"blank",model,source})}/>
      : loading ? <main className="loading"><h1>Studio Lisière</h1>
        <p role="status">{ws.error || "Ouverture du projet…"}</p>
        {ws.error && <button className="outline" onClick={()=>location.reload()}>Réessayer</button>}</main>
      : section==="projets" ? <main className="shell"><Library ws={ws}
        onOpen={async row=>{await ws.open(row);go("studio/patron");}}
        onNew={()=>setModal({kind:"new",choice:"tee"})}/></main>
      : <StudioEntry ws={ws} step={id} navigate={step=>go("studio/"+step)} fallbackHeader={siteHeader}
          siteNavigation={{catalog:()=>go("patrons"), projects:library, help:()=>setModal({kind:"help"})}}/>}
    {modal?.kind==="new" && <StudioStart source={modal.source ?? ws.project ?? defaultMannequin}
      initialChoice={modal.choice} initialModel={modal.model?.id} active={ws.project} create={create} close={()=>setModal(null)}/>}
    {modal?.kind==="help" && <Dialog title="Utiliser le studio" close={()=>setModal(null)}>
      <p>Dans Patron, trace les contours et les lignes internes à leur taille réelle. La vue partagée permet de choisir une pièce sur le plan et de l’ajuster sur le mannequin.</p>
      <p>Relie les bords dans Coutures. Dans Essayage, lance la simulation pour observer le tombé. Coupe et export regroupe le plan de coupe, le métrage et le PDF à taille réelle.</p>
      <p>Mes projets rassemble les dessins enregistrés, les sauvegardes JSON et les PDF validés.</p>
    </Dialog>}
  </>;
}

createRoot(document.getElementById("root")).render(<App/>);
