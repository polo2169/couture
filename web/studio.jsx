import React, { useEffect, useRef, useState } from "react";
import { BookOpen, Box, Camera, Grid2X2, Maximize2, Minimize2, MousePointer2, PencilRuler, Scissors, X } from "lucide-react";
import { Dialog, ExportDialog, Guide } from "./dialogs";
import { FabricPanel } from "./fabric-panel";
import { MeasurementDialog } from "./measurement-dialog";
import { ProfilesDialog } from "./profiles";
import { MannequinPanel } from "./panels";
import { FittingJournal } from "./fitting-journal";
import { SewingGuideDialog } from "./sewing-guide";
import { PieceLibrary } from "./piece-library";
import { saveProjectFile } from "./library";
import { api } from "./project";
import { DEFAULT_MOUNT } from "./custom-surface";
import { StudioPattern } from "./studio-pattern";
import { isDrawingClosed } from "./custom-drawing-geometry.js";
import { StudioScene } from "./studio-scene";
import { studioProject } from "./studio-model";
import { StudioSplitter, useStudioLayout } from "./studio-layout";
import { StudioStart } from "./studio-start";
import { StudioFinishes } from "./studio-finishes";
import { StudioObjects, seamKey } from "./studio-objects";
import { newPieceId } from "./studio-drafting.js";
import { removePatternSelection } from "./studio-remove.js";
import { ClosureControls } from "./studio-closure-controls";
import { closureGeometry } from "./studio-closure-state.js";
import { StudioFinishGuide } from "./studio-finish-guide";
import { ArrangementDesk, CutDesk, FabricDesk, stages } from "./studio-workflow";
import { StudioHistory } from "./studio-history";
import { stepHistory } from "./project-history";
import { StudioHeader } from "./studio-header";
import "./studio.css";
import "./studio-workbench.css";

const sewingTools = [[MousePointer2,"select","Sélectionner"],[Scissors,"sew","Coudre"]];

function loadDrawing(source, draftKey, initialDrawing) {
  try {
    const drawing = JSON.parse(localStorage.getItem(draftKey));
    if (drawing?.garment === "custom" && Array.isArray(drawing.settings?.customPieces)) return drawing;
  } catch { /* A missing browser draft starts a new study. */ }
  return initialDrawing ?? studioProject(source,"tee");
}

export function Studio({ws,stepId,navigate,siteNavigation,initialDrawing,draftKey="lisiere:studio:drawing"}) {
  const saved = ws.project?.garment === "custom";
  const [buffer, setBuffer] = useState(() => loadDrawing(ws.project,draftKey,initialDrawing));
  const currentBuffer = useRef(buffer);
  const history = useRef({past:[],future:[]});
  const capture = useRef(null), exportObj = useRef(null);
  const paperDrop=useRef(null);
  const [sewingDirections,setSewingDirections] = useState(null);
  const p = saved ? ws.project : buffer;
  const liveProject=useRef(p);liveProject.current=p;
  const stage = stages.find(step=>step.id===stepId) ?? stages[1];
  const [pending, setPending] = useState(false), [result, setResult] = useState(null);
  const [selectionIds, setSelectionIds] = useState([]), [tool,setTool] = useState("select");
  const [wholePieceRequest, setWholePieceRequest] = useState(0);
  const [objectFocus,setObjectFocus] = useState(null);
  const [settingsHost,setSettingsHost] = useState(null);
  const [paperRequest,setPaperRequest] = useState(null);
  const [frameRequest,setFrameRequest] = useState(null);
  const [multiSelect,setMultiSelect] = useState(false);
  const [running,setRunning] = useState(false), [resetKey,reset] = useState(0), [started,setStarted] = useState(false);
  const [fabricTarget,setFabricTarget] = useState("");
  const [dialog,setDialog] = useState(""), [name,setName] = useState("");
  const [message,setMessage] = useState(""), [sceneError,setSceneError] = useState("");
  const clearError = useRef(null);
  const layout = useStudioLayout(stage.id);
  const [wideDock,setWideDock]=useState(()=>matchMedia("(min-width:1000px)").matches);
  const [desktopObjects,setDesktopObjects]=useState(true), [mobileObjects,setMobileObjects]=useState(false);
  const showObjects=wideDock ? desktopObjects : mobileObjects;
  const setShowObjects=wideDock ? setDesktopObjects : setMobileObjects;
  const dockButton=useRef(null), drawerClose=useRef(null);
  useEffect(()=>{
    const media=matchMedia("(min-width:1000px)");
    const change=()=>{setWideDock(media.matches);setMobileObjects(false);};
    media.addEventListener("change",change);
    return ()=>media.removeEventListener("change",change);
  },[]);
  useEffect(()=>{setMobileObjects(false);},[stage.id]);
  function closeDrawer() {
    setMobileObjects(false);
    dockButton.current?.focus();
  }
  useEffect(()=>{
    if(wideDock || !mobileObjects)return;
    drawerClose.current?.focus({preventScroll:true});
    const dismiss=event=>{
      if(event.key==="Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")){
        event.preventDefault();closeDrawer();
      }
    };
    document.addEventListener("keydown",dismiss);
    return ()=>document.removeEventListener("keydown",dismiss);
  },[wideDock,mobileObjects]);
  const [selectedEdge,setSelectedEdge]=useState(null);
  const [avatarOutline,setAvatarOutline]=useState(null);
  const [ribbonHost,setRibbonHost]=useState(null);
  const paperFocus=layout.view==="2d";
  const s = p.settings, pieces = s.customPieces ?? [];
  const selectedIds = selectionIds.filter(id=>pieces.some(part=>part.id===id));
  const selected = pieces.find(part=>part.id===selectedIds.at(-1)) ?? pieces.find(part=>part.sketchEditing && part.closed===false && !part.sketchRole) ?? pieces[0];
  const members = selectedIds.length ? selectedIds : selected ? [selected.id] : [];
  function select(id, ids) {
    setObjectFocus(null);
    setSelectionIds(Array.isArray(ids) ? ids : id ? [id] : []);
  }
  function togglePiece(id) {
    if (!members.includes(id)) select(id,[...members,id]);
    else if (members.length > 1) setSelectionIds(members.filter(member=>member!==id));
  }
  const arranged = isDrawingClosed(selected) ? selected : pieces.find(isDrawingClosed);
  const draft = result?.project === p ? result.draft : null;
  const error = result?.project === p ? result.error : "";
  // Only cloth geometry, sewing, fabric physics, arrangement or a change of body
  // invalidates a fitting. Archiving notes or preparing a cut preserves the pose.
  const flatKey = JSON.stringify([s.customSeams,pieces.map(({id,closed,vertices,curves,paper,paperPositions,nativeLiningFor,finishes})=>
    [id,closed,vertices,curves,paper,paperPositions,nativeLiningFor,finishes?.map(closureGeometry)])]);
  const geometryKey = JSON.stringify([flatKey,p.profile,p.measures,s.customMounts,s.clothPhysics,pieces.map(piece=>piece.reinforced)]);
  const sceneDraft = result?.flatKey === flatKey ? result.sceneDraft : null;
  const canPlay = Boolean(sceneDraft?.pieces?.length && !sceneError);
  const fasteners = pieces.flatMap(piece=>(piece.finishes ?? []).filter(f=>f.target && (f.type==="button" || f.type==="fly")).map((f,i)=>({
    piece,finish:f,label:(f.type==="fly" ? "Braguette" : f.count>1 ? "Rangée de boutons" : "Bouton")+" "+(i+1)+" · "+piece.name
  })));
  const ready = Boolean(draft?.pieces?.length && !draft.openPieceCount && !draft.layoutError);
  const isAvatar=stage.id==="mannequin", isCut=stage.id==="coupe", isFitting=stage.id==="essayage", isArrange=stage.id==="arrangement";
  const workbench=!isAvatar && !isCut;
  const initialPlacement=(isArrange || stage.id==="patron") && !started;
  function chooseObject(id,additive){
    setWholePieceRequest(n=>n+1);
    if(stage.id==="patron" && tool==="select" && (additive || multiSelect))togglePiece(id); else select(id);
    if(stage.id==="patron" && tool!=="select")setTool("select");
  }
  const seams=s.customSeams ?? [];
  const inspectedSeam=objectFocus?.kind==="seam" ? seams.findIndex(seam=>seamKey(seam)===objectFocus.key) : -1;
  function chooseSeam(seam) {
    setSelectionIds([seam.a.pieceId]);
    setWholePieceRequest(n=>n+1);
    setObjectFocus({kind:"seam",key:seamKey(seam)});
  }
  function onPaper(stageId,command,ids=[]) {
    setMultiSelect(false);
    setMobileObjects(false);
    setPaperRequest({stageId,command,ids});
    if(stage.id!==stageId)navigate(stageId);
  }
  function addPiece() {
    if(pending || pieces.length>=24)return;
    let number=1;
    while(pieces.some(piece=>piece.name==="Pièce "+number))number++;
    const piece={id:newPieceId(), name:"Pièce "+number, quantity:1, vertices:[], closed:false, sketchEditing:true};
    edit(old=>({...old,settings:{...old.settings,customPieces:[...old.settings.customPieces,piece]}}));
    select(piece.id);
    onPaper("patron","draw",[piece.id]);
  }
  function editPiece(piece) {
    select(piece.id);
    onPaper("patron",isDrawingClosed(piece) || piece.sketchRole ? "select" : "draw",[piece.id]);
  }
  function removePiece(id) {
    const remaining=pieces.filter(piece=>piece.id!==id);
    edit(old=>removePatternSelection(old,{id,kind:"body"}));
    select(remaining[Math.min(pieces.findIndex(piece=>piece.id===id),remaining.length-1)]?.id);
    notify("Pièce supprimée.");
  }
  function updateSeam(seam,mode) {
    const identity=seamKey(seam);
    edit(old=>{
      const current=old.settings.customSeams ?? [];
      const customSeams=current.flatMap(join=>{
        if(seamKey(join)!==identity)return [join];
        if(mode==="remove")return [];
        const {reverse,...ends}=join;
        return [mode==="auto" ? ends : {...ends,reverse:mode==="true"}];
      });
      return {...old,settings:{...old.settings,customSeams}};
    });
    if(mode==="remove"){setObjectFocus(null);notify("Couture retirée.");}
  }

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api("pattern","POST",p,{signal:controller.signal}).then(draft => {
        if (!controller.signal.aborted) setResult(previous=>({project:p,draft,flatKey,
          sceneDraft:previous?.flatKey===flatKey && previous.sceneDraft ? previous.sceneDraft : draft}));
      }).catch(reason => {
        if (!controller.signal.aborted) setResult({project:p,error:reason.message});
      });
    },55);
    return () => {clearTimeout(timer);controller.abort();};
  }, [p,flatKey]);
  useEffect(() => { setRunning(false); setStarted(false); }, [geometryKey]);
  useEffect(() => { if (sceneError) { setRunning(false); setStarted(false); } }, [sceneError]);
  useEffect(() => {
    setTool(stage.id==="coutures" ? "sew" : "select");
    setMultiSelect(false);
    if (stage.id!=="essayage") setRunning(false);
    if (stage.id==="arrangement" || stage.id==="patron" && started) restart();
  },[stage.id]);
  // Apply the explorer's tool after navigation has restored the destination's view.
  useEffect(()=>{
    if(!paperRequest || stage.id!==paperRequest.stageId)return;
    if(layout.view==="3d")layout.setView("both");
    setTool(paperRequest.command);
    setFrameRequest(paperRequest);
    setWholePieceRequest(n=>n+1);
    setPaperRequest(null);
  },[paperRequest,stage.id]);
  useEffect(() => () => clearTimeout(clearError.current), []);

  function notify(text) {
    clearTimeout(clearError.current);
    setMessage(text);
    clearError.current = setTimeout(() => setMessage(""), 6000);
  }
  function edit(update, historyKey) {
    if (pending) return;
    if (saved) return ws.edit(update, historyKey);
    const next = update(currentBuffer.current);
    if (next === currentBuffer.current) return;
    history.current.past = [...history.current.past.slice(-49),currentBuffer.current];
    history.current.future = [];
    showBuffer(next);
  }
  function showBuffer(next) {
    currentBuffer.current = next;
    setBuffer(next);
    try { localStorage.setItem(draftKey,JSON.stringify(next)); }
    catch { notify("Le stockage du navigateur est plein. Enregistre le dessin dans Mes projets."); }
  }
  function goToEdit(offset) {
    if(pending || !offset)return;
    if(saved)return ws.goToEdit(offset);
    const next=stepHistory(history.current,currentBuffer.current,offset);
    if(next!==currentBuffer.current)showBuffer(next);
  }
  function travel(forward) {goToEdit(forward ? 1 : -1);}
  useEffect(() => {
    function shortcut(event) {
      if (dialog || document.querySelector("dialog[open]") || event.defaultPrevented || (!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== "z"
        || event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      event.preventDefault(); travel(event.shiftKey);
    }
    window.addEventListener("keydown",shortcut);
    return () => window.removeEventListener("keydown",shortcut);
  });
  function place(id, patch) {
    if (!pieces.some(piece=>piece.id===id)) return;
    edit(old => ({...old,settings:{...old.settings,customMounts:{...old.settings.customMounts,
      [id]:{...old.settings.customMounts?.[id],...patch}}}}), "placement-"+id+"-"+Object.keys(patch).join("-"));
  }
  async function save(next) {
    setPending(true);
    try {
      await ws.importProject(next);
      setDialog(""); setRunning(false); setMessage("");
    } finally { setPending(false); }
  }
  function restart() { setRunning(false); setStarted(false); reset(value => value+1); }
  function simulate() {
    if (!isFitting) navigate("essayage");
    setStarted(true); setRunning(value=>!value);
  }
  function pickTool(id) {
    if (id!=="select") {setMultiSelect(false);select(selected?.id);}
    if (id==="sew" && stage.id!=="coutures") navigate("coutures");
    else if (id!=="sew" && stage.id!=="patron") {navigate("patron");}
    setTool(id);
  }

  return <main className="studio-shell" data-workbench={workbench}>
    <StudioHeader projectName={p.name} stage={stage} navigate={navigate} site={siteNavigation}
      status={saved ? ws.status : "Brouillon sur cet appareil"} layout={workbench ? layout : null}
      dockButton={dockButton} showObjects={showObjects} toggleObjects={()=>setShowObjects(value=>!value)}
      undo={()=>travel(false)} redo={()=>travel(true)} canUndo={saved ? ws.canUndo : !!history.current.past.length}
      canRedo={saved ? ws.canRedo : !!history.current.future.length}
      newProject={()=>{setMessage("");setDialog("new");}} save={!saved && (()=>{setName(p.name);setMessage("");setDialog("save");})}
      canSave={!pending && !!draft} running={running} started={started} canPlay={canPlay} simulate={simulate} restart={restart}/>
    {(error || sceneError || (!dialog && message) || ws.error) && <p className="studio-feedback" data-toast={!error && !sceneError && !ws.error && Boolean(message)} role="status">{error || sceneError || message || ws.error}</p>}
    <div className="studio-workarea" data-docked={showObjects}>
      {showObjects && <div className="studio-dock">
        <button className="studio-drawer-close" ref={drawerClose} onClick={closeDrawer} aria-label="Fermer le panneau du projet"><X size={16}/></button>
    <StudioObjects project={p} draft={draft ?? sceneDraft} selected={selected} members={members} select={chooseObject} edge={selectedEdge}
      focus={objectFocus} selectSeam={chooseSeam} selectCloth={key=>setObjectFocus({kind:"fabric",key})}
      settingsHost={setSettingsHost} addPiece={addPiece} editPiece={editPiece} removePiece={removePiece}
      addSeam={()=>{setObjectFocus(null);onPaper("coutures","sew");}}
      showSeam={seam=>{chooseSeam(seam);onPaper("coutures","sew",[seam.a.pieceId,seam.b.pieceId]);}} updateSeam={updateSeam}
      openFabric={target=>{setFabricTarget(target);setDialog("swatches");}} openFinishes={()=>setDialog("editFinishes")}
      guide={()=>setDialog("finishes")} library={()=>setDialog("pieces")}>
      {(isArrange || stage.id==="patron") && <details className="object-placement" key={stage.id} open={isArrange}>
        <summary>Placement 3D</summary><ArrangementDesk pieces={pieces.filter(isDrawingClosed)} selected={isDrawingClosed(selected) ? selected : null} mount={{...DEFAULT_MOUNT,...s.customMounts?.[selected?.id]}} select={select} place={place}/>
      </details>}
    </StudioObjects>
        <StudioHistory history={saved ? ws.history : history.current} project={p} go={goToEdit}/>
      </div>}
      {showObjects && !wideDock && <button className="studio-drawer-scrim" tabIndex={-1} aria-label="Revenir à l’espace de travail" onClick={closeDrawer}/>}
      <div className="studio-desk" inert={!wideDock && mobileObjects ? "" : undefined}>
    <div className="studio-panes" data-view={isAvatar ? "avatar" : layout.view} data-stage={stage.id}
      data-paper-focus={paperFocus && stage.id==="patron"} hidden={isCut}
      style={{"--avatar-share":layout.split+"fr","--plan-share":(100-layout.split)+"fr",
        "--avatar-height":layout.split*.95+"svh","--plan-height":(100-layout.split)*.95+"svh"}}>
      <section id="studio-avatar-pane" className="studio-pane studio-avatar"><div className="studio-pane-head">
        <h2><Box size={17}/> Essayage 3D</h2>
        <span className="studio-mode" data-running={running}>{running ? "Simulation en cours" : started ? "Simulation en pause" : "Placement initial"}</span>
      </div>
        <StudioScene project={p} draft={sceneDraft} running={running} resetKey={resetKey} selectedPieceId={selected?.id} selectedEdge={selectedEdge} selectedSeam={seams[inspectedSeam]}
          avatarOnly={isAvatar} fittingEnabled={isFitting} placementEnabled={initialPlacement && isDrawingClosed(selected)} onPlacePiece={place} showSeams={stage.id==="coutures" || isArrange}
          onSewingDirections={(_,guides)=>setSewingDirections({geometryKey,guides})} captureRef={capture} exportObjRef={exportObj} paperDropRef={paperDrop} onProfileOutline={setAvatarOutline}
          onSelectPiece={id=>{select(id);setWholePieceRequest(n=>n+1);}} onError={setSceneError}/>
      </section>
      {!isCut && !isAvatar && layout.view==="both" && <StudioSplitter layout={layout}/>}
      {isAvatar && <section className="studio-body-desk"><MannequinPanel p={p} edit={edit} guide={()=>setDialog("guide")} profiles={()=>setDialog("profiles")} allMeasurements={()=>setDialog("body")}/></section>}
      <section id="studio-pattern-pane" className="studio-pane studio-paper" hidden={isAvatar}><div className="studio-pane-head">
        <div className="studio-paper-heading"><h2><Grid2X2 size={17}/> Patron 2D</h2>
          {stage.id==="patron" && <button className="studio-focus-toggle" type="button" aria-pressed={paperFocus}
            title={paperFocus ? "Revenir à la vue partagée" : "Agrandir la table de dessin"}
            aria-label={paperFocus ? "Revenir à la vue partagée" : "Agrandir la table de dessin"} onClick={()=>layout.setView(paperFocus ? "both" : "2d")}>
            {paperFocus ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>}
        </div>
        {stage.id==="patron" && <button className="outline studio-finish-launch" type="button" disabled={!draft || !arranged}
          onClick={()=>setDialog("editFinishes")}>Finitions</button>}
        {stage.id!=="patron" && <div className="studio-tools" role="group" aria-label="Outils du patron">{sewingTools.map(([Icon,id,label]) =>
          <button key={id} title={label} aria-label={label} aria-pressed={tool===id} onClick={()=>pickTool(id)}><Icon size={15}/><span>{label}</span></button>)}</div>}
      </div>
        {stage.id==="patron" && layout.view!=="3d" && <div ref={setRibbonHost} className="studio-ribbon-host"/>}
        <StudioPattern key={saved ? ws.activeId : "local"} project={p} draft={draft} sewingDirections={sewingDirections?.geometryKey===geometryKey ? sewingDirections.guides : undefined} edit={edit} selectedPieceId={selected?.id} onSelectPiece={select} onEdgeSelection={setSelectedEdge} tool={tool} onTool={pickTool} ribbonHost={ribbonHost} onMessage={notify}
          avatarOutline={avatarOutline} silhouettePlacement={initialPlacement} onAvatarDrop={initialPlacement && layout.view==="both" ? (event,id,commit)=>paperDrop.current?.(event,id,commit) : undefined}
          settingsHost={settingsHost} objectsVisible={showObjects} onResumeOnPlan={()=>{setMobileObjects(false);if(layout.view==="3d")layout.setView("both");}} frameRequest={frameRequest} inspectedSeam={inspectedSeam} onSelectSeam={chooseSeam}
          sketch={stage.id==="patron"} members={members} multiSelect={multiSelect} onMultiSelect={setMultiSelect}
          onTogglePiece={togglePiece} wholePieceRequest={wholePieceRequest}/>
      </section>
    </div>
    {isArrange && !showObjects && <div className="studio-inspector"><ArrangementDesk pieces={pieces.filter(isDrawingClosed)} selected={arranged} mount={{...DEFAULT_MOUNT,...s.customMounts?.[arranged?.id]}} select={select} place={place}/></div>}
    {isFitting && <div className="studio-inspector studio-fitting"><FabricDesk p={p} edit={edit} selected={selected} openSwatches={()=>{setFabricTarget("");setDialog("swatches");}}/>
      {fasteners.length>0 && <section className="studio-fastener-list"><h2>Fermetures du vêtement</h2>
        {fasteners.map(({piece,finish,label})=><ClosureControls key={piece.id+"/"+finish.id} label={label}
          finish={finish} change={patch=>edit(old=>({...old,settings:{...old.settings,customPieces:old.settings.customPieces.map(p=>
            p.id!==piece.id ? p : {...p,finishes:p.finishes.map(f=>f.id===finish.id ? {...f,...patch} : f)})}}),
            patch.zipPosition!=null ? "glissière-"+piece.id+"-"+finish.id : undefined)}/>)}
      </section>}
      <section><h2>Relevé d’essayage</h2><div className="studio-doc-actions">
        <button className="outline" disabled={!canPlay} onClick={()=>capture.current?.()}><Camera size={15}/> Photographier la vue</button>
        <button className="outline" disabled={!canPlay} onClick={()=>exportObj.current?.()}><Box size={15}/> Exporter le vêtement 3D</button>
        <button className="outline" disabled={!ready} onClick={()=>setDialog("fitting")}><BookOpen size={15}/> Carnet d’essayage</button>
        <button className="outline" onClick={()=>navigate("patron")}><PencilRuler size={15}/> Retoucher le patron</button>
      </div></section></div>}
    {isCut && <CutDesk p={p} draft={draft} ready={ready} edit={edit} onPDF={()=>setDialog("export")} onGuide={()=>setDialog("instructions")}
      canExportMesh={canPlay} onOBJ={()=>exportObj.current?.()} onBackup={()=>saveProjectFile(p).catch(e=>notify(e.message))}/>}
      </div>
    </div>
    {dialog==="new" && <StudioStart source={p} active={ws.project} close={()=>setDialog("")} create={async next=>{
      await save(next);select("");restart();setTool("select");navigate("patron");
    }}/>}
    {dialog==="profiles" && <ProfilesDialog p={p} edit={edit} close={()=>setDialog("")}/>}
    {dialog==="body" && <MeasurementDialog p={p} edit={edit} close={()=>setDialog("")}/>}
    {dialog==="guide" && <Guide garment="custom" close={()=>setDialog("")}/>}
    {dialog==="editFinishes" && <StudioFinishes project={p} draft={draft} pieceId={arranged?.id} close={()=>setDialog("")}
      onApply={candidate=>{
        if(liveProject.current!==p || pending) throw new Error("Le patron a changé. Vérifie la finition sur la pièce actuelle.");
        edit(old=>old===p ? candidate : old);setDialog("");notify("Finitions mises à jour sur le patron.");
      }}/>}
    {dialog==="finishes" && <StudioFinishGuide close={()=>setDialog("")}/>}
    {dialog==="pieces" && <PieceLibrary p={p} draft={draft} ws={{...ws,edit}} selected={selected?.id} selectPiece={select} close={()=>setDialog("")}/>}
    {dialog==="swatches" && <Dialog title="Tissus et motifs" close={()=>setDialog("")}>
      <FabricPanel p={p} draft={draft} edit={edit} target={fabricTarget} setTarget={setFabricTarget}/>
    </Dialog>}
    {dialog==="fitting" && <FittingJournal p={p} edit={edit} close={()=>setDialog("")}/>}
    {dialog==="export" && <ExportDialog p={p} draft={ready ? draft : null} error={error || draft?.layoutError} projectId={saved ? ws.activeId : null} archiveProjectId={initialDrawing ? ws.activeId : undefined} flush={ws.flush}
      edit={edit} close={()=>setDialog("")} openGuide={()=>setDialog("export-guide")}/>}
    {(dialog==="instructions" || dialog==="export-guide") && <SewingGuideDialog project={p} close={()=>setDialog(dialog==="export-guide" ? "export" : "")}/>}
    {dialog==="save" && <Dialog title="Enregistrer dans Mes projets" close={()=>{if(!pending)setDialog("");}}>
      <form className="studio-dialog" onSubmit={event=>{event.preventDefault();save({...p,name:name.trim(),settings:{...p.settings,studio:true}})
        .then(()=>{try{localStorage.removeItem(draftKey);}catch{}}).catch(e=>setMessage(e.message));}}>
        {initialDrawing && <p>Cette copie modifiable reprend les pièces de « {ws.project.name} ». Le projet d’origine garde ses PDF dans Mes projets.</p>}
        <label>Nom du projet<input required maxLength={70} value={name} onChange={e=>setName(e.target.value)}/></label>
        {message && <p role="alert">{message}</p>}
        <button className="primary" disabled={!name.trim() || pending}>{pending ? "Enregistrement…" : "Enregistrer le projet"}</button>
      </form></Dialog>}
  </main>;
}
