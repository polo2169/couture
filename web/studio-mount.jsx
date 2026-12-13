import React,{useEffect,useMemo,useRef,useState} from "react";
import { ArrowDownUp, Check, CornerUpLeft, Crosshair, Scissors } from "lucide-react";
import { extendEdges, mountCm, mountConflict, mountPath, mountRound,
  mountSeams, pointAlong, projectEdge, tapeRange, traceTape } from "./studio-mount-path.js";
import "./studio-mount.css";

const colors=["#007c9c","#ac4e18","#784c9a"];
const labels={source:"Devant",backNeck:"Dos",otherFront:"2ᵉ devant",target:"Ruban 2"};
const cm=mountCm;
const zipRole=(id,panel)=>id===panel.id?"source":"target";

function replacePath(ref,route){
  const {edge,edges,zipRange,reverse,...rest}=ref ?? {};
  return {...rest,...route};
}

export function usePatternMount({definition:f,setDefinition,editing,panel,draft,settings,
  targetView,setTargetView,collarView,setCollarView,switchSource,onGuide,close,waiting,seed}) {
  const zip=f.type==="zipper", enabled=zip || f.type==="collar";
  const [append,setAppend]=useState(false), [free,setFree]=useState(false);
  const [start,setStart]=useState(null), [issue,setIssue]=useState("");
  const [past,setPast]=useState([]), [replace,setReplace]=useState(false);
  const role=zip ? (targetView?"target":"source") : collarView;
  const model=useMemo(()=>{
    if(!enabled)return null;
    const keys=zip ? ["source","target"] : ["source","backNeck","otherFront"].filter(key=>key==="source" || f[key]);
    const rows=keys.map((key,i)=>{
      const ref=key==="source"?f:f[key];
      const piece=key==="source"?panel:draft.pieces.find(p=>p.id===ref?.pieceId);
      const path=mountPath(piece,ref,zip);
      const name=key!=="source"?labels[key]:zip?"Ruban 1":!f.backNeck?"Bord":f.otherFront?"1ᵉʳ devant":"Devant";
      return {key,ref,piece,path,name,color:colors[i]};
    });
    const paths=rows.map(r=>r.path);
    const [a,b]=paths, delta=a && b && zip ? b.length-a.length : null;
    const total=paths.reduce((n,p)=>n+(p?.length||0),0);
    const tails=zip && a && b ? paths.map(p=>p.total-p.end) : [];
    const canSewBelow=tails.length===2 && Math.min(...tails)>=.5-1e-6 &&
      Math.abs(tails[0]-tails[1])<=Math.max(.5,.03*Math.min(...tails));
    const {conflicts,canReplace}=mountSeams(paths,settings.customSeams ?? []);
    let problem="";
    for(const {piece,path} of rows){
      if(!path)continue;
      for(const edge of path.edges){
        const error=mountConflict(piece,edge,settings,panel.id,f.id);
        if(error){problem=piece.name+" · "+error;break;}
      }
    }
    if(!problem && zip && conflicts.length && a && b && !(canReplace && replace))
      problem=canReplace?"Une couture relie ces bords.":"Un bord est déjà cousu. Choisis un bord libre ou retire la couture dans Objets.";
    if(!problem && delta!==null && Math.abs(delta)>Math.max(.5,.03*Math.min(a.length,b.length)))
      problem="Les deux rubans doivent avoir la même longueur.";
    if(!problem && f.sewBelow && !canSewBelow)problem="Prévois la même longueur de couture sous les deux rubans, au moins 5 mm.";
    return {rows,total,delta,conflicts,canReplace,problem,incomplete:paths.some(p=>!p),canSewBelow,tails};
  },[f,panel,draft,settings,replace]);
  const missing=zip && !model.rows[0].path;
  const nextTarget=zip && !missing && !f.target;
  const selected=model?.rows.find(r=>r.key===role) ?? model?.rows[0];
  const tip=free && zip ? start?"Clique sur la fin du ruban sur ce même pan.":"Clique sur le départ du ruban, puis sur sa fin." :
    missing?"Clique sur le premier bord ou crée une ouverture dans la pièce.":
    nextTarget?"Clique sur le bord du second pan. Le point bleu indique la longueur à atteindre.":
    append?"Clique sur un bord voisin pour prolonger le tracé. Reclique pour le retirer.":
    zip?"Glisse les extrémités pour régler le zip. Maj + clic ajoute un bord voisin.":
    "Clique sur l’encolure. Maj + clic ajoute un bord voisin. Clique sur le dos pour l’associer.";
  useEffect(()=>{
    setStart(null);setPast([]);setIssue("");setFree(!!seed?.free);setAppend(false);setReplace(false);
  },[f.type,f.id,panel.id]);
  useEffect(()=>{
    if(!enabled || !onGuide)return;
    onGuide({type:f.type,rows:model.rows,role,tip,free,append,start,problem:model.problem,issue});
    return ()=>onGuide(null);
  },[onGuide,model,role,tip,free,append,start,issue]);
  function activate(key){
    if(zip)setTargetView(key==="target");
    else setCollarView(key);
    setStart(null);setIssue("");
  }
  function commit(next,side=role){
    setPast(list=>[...list.slice(-24),{f,role,replace}]);setReplace(false);
    setDefinition(next);activate(side);
  }
  function undo(){
    setIssue("");
    if(start){setStart(null);return;}
    const previous=past.at(-1);
    if(!previous)return;
    // Undo the mounting only. Keep any subsequent changes to style and colour.
    const restored={...f};
    for(const key of ["edge","edges","reverse","zipRange","target","otherFront","backNeck","sewBelow"]){
      if(key in previous.f)restored[key]=previous.f[key];
      else delete restored[key];
    }
    if(restored.sewBelow)restored.separable=false;
    setPast(past.slice(0,-1));setDefinition(restored);activate(previous.role);setReplace(previous.replace);
  }
  function applyRoute(key,pieceId,route){
    const next=key==="source" ? replacePath(f,route) :
      {...f,[key]:{...replacePath(f[key],route),pieceId}};
    commit(next,zip && key==="source" && !next.target?"target":key);
  }
  function pick(pieceId,xy,edge,{shiftKey=false,unit=.1,grip}={}){
    if(grip){
      applyRoute(grip.key,pieceId,grip.ref);return;
    }
    const p=draft.pieces.find(d=>d.id===pieceId);
    if(!p || !Number.isInteger(edge) || !p.edgePaths?.[edge]){
      setIssue("Vise le contour de la pièce.");return;
    }
    if(p.fold && edge===p.edgePaths.length-1){setIssue("Sélectionne un bord en dehors du pli.");return;}
    if(start && start.pieceId!==pieceId){setIssue("Termine ce ruban sur la même pièce ou appuie sur Retour arrière.");return;}
    const assigned=model.rows.find(r=>r.piece?.id===pieceId);
    const key=zip ? zipRole(pieceId,panel) : assigned?.key ?? (!f.backNeck ? "backNeck" :
      f.otherFront && role==="backNeck" ? "backNeck" : "otherFront");
    const row=model.rows.find(r=>r.key===key);
    let route={edges:[edge]};
    if(zip && free){
      const point=projectEdge(p,edge,xy,8*unit);
      if(!point)return;
      if(!start){setStart(point);setIssue("");return;}
      const match=!missing && key==="target" ? model.rows[0].path?.length : null;
      const run=traceTape(p,start,point,match,unit*9);
      if(!run || run.path.length<.5){setIssue("Espace les points de 5 mm au moins, sans passer par le pli.");return;}
      route=run.ref;
    }else if((append || shiftKey) && row?.path && row.piece.id===pieceId){
      const edges=extendEdges(row.path.edges,edge,p.edgePaths.length);
      if(!edges?.length || edges.length===p.edgePaths.length){
        setIssue("Sélectionne le bord voisin d’une extrémité pour garder un tracé continu.");return;
      }
      route={edges,...(row.ref.reverse!=null && {reverse:row.ref.reverse})};
    }
    for(const index of route.edges){
      const error=mountConflict(p,index,settings,panel.id,f.id);
      if(error){setIssue(error);return;}
    }
    if(zip && missing && key==="target"){
      if(editing){setIssue("Choisis d’abord le bord de la pièce support.");return;}
      switchSource(pieceId,replacePath(f,route),free);return;
    }
    if(!zip && key!=="source" && (p.fold || panel.fold)){
      setIssue("Pour un col complet, choisis deux pièces dépliées.");return;
    }
    applyRoute(key,pieceId,route);
  }
  function updateRange(row,start,length){
    const range=tapeRange(row.path,start,length);
    if(!range){setIssue("Le ruban doit mesurer au moins 5 mm et tenir sur le tracé.");return;}
    applyRoute(row.key,row.piece.id,{edges:row.path.edges,reverse:row.path.reverse,zipRange:range});
  }
  const actions=useRef(null);
  actions.current={undo,close};
  useEffect(()=>{
    if(!enabled || waiting)return;
    const handle=e=>{
      if(document.querySelector("dialog[open]") || e.target.closest("input,textarea,select,[contenteditable=true]"))return;
      const cancel=e.key==="Escape";
      if(!cancel && !["Delete","Backspace"].includes(e.key) && !((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==="z"))return;
      e.preventDefault();e.stopPropagation();
      if(cancel)actions.current.close();else actions.current.undo();
    };
    window.addEventListener("keydown",handle,true);
    return ()=>window.removeEventListener("keydown",handle,true);
  },[enabled,waiting]);
  if(!enabled)return null;
  return {...model,tip,zip,role,selected,issue,activate,pick,missing,nextTarget,commit,
    replace,setReplace,undo,canUndo:!!start || !!past.length,updateRange,applyRoute,
    free,append,start,mode(value){setStart(null);setIssue("");setFree(value==="free");setAppend(value==="append");}};
}


function DistanceField({label,value,max,update}){
  return <label>{label} (cm)<input type="number" step="any" min="0" max={mountRound(max)}
    key={value} defaultValue={mountRound(value)}
    onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}
    onBlur={e=>{
      const n=e.target.valueAsNumber;
      if(n!==mountRound(value))update(n);
      e.target.value=String(mountRound(value));
    }}/></label>;
}

export function MountControls({mount:m,definition:f,autoNeck,split,prepared,docked,children}){
  const {rows,zip,role,selected:r,delta}=m;
  const path=r?.path;
  const paired=rows.every(row=>row.path);
  const [first,second]=rows;
  const longer=delta>0?second:first, shorter=delta>0?first:second;
  const mode=m.free?"free":m.append?"append":"edge";
  const title=zip?"Pose du zip":"Encolure";
  function clearMate(){
    if(zip){
      const {target,...rest}=f;m.commit(rest,"source");
    }else{
      const {backNeck,otherFront,...rest}=f;m.commit(rest,"source");
    }
  }
  return <div className="mount-panel" data-zip={zip}>
    <div className="mount-heading"><strong>{title}</strong>
      {!zip && <output>{cm(m.total)}</output>}
      <button type="button" className="mount-undo" disabled={!m.canUndo} title="Annuler le dernier tracé · Retour arrière"
        aria-label="Annuler le dernier tracé" onClick={m.undo}><CornerUpLeft size={14}/></button>
    </div>
    {prepared && <small>Ouverture en aperçu. Annuler conserve la pièce entière.</small>}
    {split && !prepared && <button className="mount-split" type="button" onClick={split}><Scissors size={14}/>Créer une ouverture zippée</button>}
    <div className="mount-rows">
      {rows.map(({key,name,path,piece,color},i)=><button type="button" key={key} style={{"--side":color}}
        aria-pressed={key===role}
        disabled={!piece && m.missing} onClick={()=>m.activate(key)}>
        <span>{i+1}</span><span>{name}{(path?.name ?? piece?.name)!==name && <small>{path?path.name:piece?.name ?? "À choisir"}</small>}</span>
        <b>{path?cm(path.length):"—"}</b>
      </button>)}
    </div>
    {zip && paired && <div className="mount-delta" data-match={Math.abs(delta)<.01}>
      {Math.abs(delta)<.01?<><Check size={14}/>Rubans de même longueur</>:<>Écart de {cm(Math.abs(delta))}
        <button type="button" title="Raccourcir le ruban le plus long depuis sa base" onClick={()=>m.updateRange(longer,longer.path.start,shorter.path.length)}>Égaliser</button></>}
    </div>}
    {zip && (m.canSewBelow || f.sewBelow) && <label className="finish-check"><input type="checkbox" checked={!!f.sewBelow}
      onChange={e=>m.commit({...f,sewBelow:e.target.checked,separable:false})}/>
      Coudre sous le zip{m.canSewBelow?" · "+cm(m.tails[0]):""}</label>}
    {zip && m.canReplace && <label className="finish-check"><input type="checkbox" checked={m.replace} onChange={e=>m.setReplace(e.target.checked)}/>Remplacer la couture par ce zip</label>}
    <div className="finish-neck-sides" role="group" aria-label="Tracé du montage">
      {[["edge","Bord"],["append","Enchaîner"],...(zip?[["free","Deux points"]]:[])].map(([key,label])=>
        <button key={key} type="button" aria-pressed={mode===key} onClick={()=>m.mode(key)}>{label}</button>)}
    </div>
    <small className="mount-instruction" role="status" data-issue={!!m.issue}>{m.issue ||
      (docked ? m.tip : m.free ? "Choisis deux points dans l’aperçu de la pièce." : "Choisis les bords dans l’aperçu ou dans la liste.")}</small>
    {!zip && <div className="mount-commands">
      <button type="button" onClick={()=>m.commit(autoNeck(),"source")} title="Détecter l’encolure à partir des épaules"><Crosshair size={14}/>Détecter le col</button>
      {f.backNeck && <button type="button" onClick={clearMate}>Bord seul</button>}
    </div>}
    {zip && path && <>
      <div className="mount-commands">
        <button type="button" onClick={()=>m.applyRoute(role,path.pieceId,{edges:path.edges,reverse:!path.reverse,
          ...(r.ref.zipRange && {zipRange:[1-r.ref.zipRange[1],1-r.ref.zipRange[0]]})})}><ArrowDownUp size={13}/>Inverser</button>
        {r.ref.zipRange && <button type="button" onClick={()=>m.applyRoute(role,path.pieceId,{edges:path.edges,reverse:path.reverse})}>Bord entier</button>}
      </div>
      <div className="finish-nums">
        <DistanceField label="Départ" value={path.start} max={path.total-path.length} update={x=>m.updateRange(r,x,path.length)}/>
        <DistanceField label="Longueur" value={path.length} max={path.total-path.start} update={x=>m.updateRange(r,path.start,x)}/>
      </div>
    </>}
    <details className="mount-details" open={!docked || undefined}><summary>Pièces et bords</summary>
      <div>{children}</div>
    </details>
  </div>;
}


export function MountTools({start,finishes,disabled}){
  return <div className="mount-tools" role="group" aria-label="Finitions du patron">
    <button type="button" disabled={disabled} aria-label="Col" title="Créer ou modifier un col sur l’encolure" onClick={()=>start("collar")}>
      <svg viewBox="0 0 24 20" aria-hidden="true"><path d="M5 3Q12 0 19 3L23 10L19 17L12 10L5 17L1 10ZM5 3Q12 16 19 3M12 10V19"/></svg>Col
    </button>
    <button type="button" disabled={disabled} aria-label="Zip" title="Poser une fermeture éclair ou ouvrir une pièce en deux" onClick={()=>start("zipper")}>
      <svg viewBox="0 0 24 20" aria-hidden="true"><path d="M5 1L9 8V19M19 1L15 8V19M9 11H12M15 13H12M9 15H12M15 17H12M10 6H14V10H10Z"/></svg>Zip
    </button>
    <button type="button" disabled={disabled} className="studio-finish-launch" onClick={finishes}>Finitions</button>
  </div>;
}

function MountStroke({path,origin,color,unit,index,active,ghost=false,zip,grips}){
  const {points,length}=path;
  const [x,y]=points[0],[ex,ey]=points.at(-1);
  const mid=pointAlong(points,length/2);
  const [ax,ay]=pointAlong(points,length*.41), [bx,by]=pointAlong(points,length*.59);
  const angle=Math.atan2(by-ay,bx-ax)*180/Math.PI;
  const label=(ghost?"":(index+1)+" · ")+cm(length);
  const width=label.length*6+14;
  const vertical=zip && Math.abs(by-ay)>Math.abs(bx-ax);
  const dx=vertical?(Math.sign(path.toCenter) || (index===1?1:-1))*(width/2+11):
    !zip ? Math.max(-width*.43,Math.min(width*.43,path.toCenter/unit)) : 0;
  const caption=vertical?pointAlong(points,length*.31):mid;
  const dy=vertical?0:zip?-17:(Math.max(y,ey,mid[1])-mid[1])/unit+18;
  return <g transform={"translate("+origin.join(" ")+")"} data-mount-side={ghost?"preview":index+1} color={color}>
    <path d={"M"+points.map(p=>p.join(" ")).join("L")} fill="none" stroke="currentColor" strokeLinecap="round"
      strokeDasharray={ghost?"5 3":undefined} strokeLinejoin="round" strokeWidth={active?3.6:2.5} vectorEffect="non-scaling-stroke"/>
    <circle cx={x} cy={y} r={unit*4} stroke="white" strokeWidth={unit*1.2} fill="currentColor"/>
    <rect x={ex-unit*3.4} y={ey-unit*3.4} width={unit*6.8} height={unit*6.8} stroke="white" strokeWidth={unit} fill="currentColor"/>
    {zip && length>unit*24 && <path d="M-5 -4 L4 0 L-5 4" transform={"translate("+mid.join(" ")+") rotate("+angle+") scale("+unit+")"}
      stroke="currentColor" strokeWidth="2.2" fill="white"/>}
    {grips && [["top",x,y],["base",ex,ey]].map(([end,cx,cy])=>
      <circle key={end} data-mount-grip={end} data-row={index} cx={cx} cy={cy} r={unit*7}
        fill="white" fillOpacity=".65" stroke="currentColor" strokeWidth={unit*1.6}>
        <title>{end==="top"?"Déplacer le haut du ruban":"Déplacer la base du ruban"}</title>
      </circle>)}
    <g transform={"translate("+caption.join(" ")+") scale("+unit+") translate("+dx+" "+dy+")"}>
      <rect x={-width/2} y="-9" width={width} height="18" rx="4" stroke="white" strokeWidth=".8" fill="currentColor"/>
      <text fill="white" fontSize="10.5" fontWeight="600" textAnchor="middle" y="3.5">{label}</text>
    </g>
  </g>;
}

export function MountDrawing({guide:g,hover,origins,unit,draft,drag}){
  const zip=g.type==="zipper", a=g.rows[0].path;
  const panel=draft?.pieces.find(p=>p.id===hover?.pieceId && Array.isArray(p.edgePaths));
  const origin=origins.get(panel?.id);
  const point=origin && projectEdge(panel,hover.edge,hover.xy,unit*8);
  const length=zip && a && a.pieceId!==panel?.id ? a.length : null;
  const trace=g.free && g.start && point && traceTape(panel,g.start,point,length,unit*9);
  const path=trace?.path ?? (!g.free && point ? mountPath(panel,{edge:hover.edge},zip) : null);
  const marker=trace?.marker ?? (path && length && length<=path.total+.005 ? pointAlong(path.full,length) : null);
  const startOrigin=origins.get(g.start?.pieceId);
  const same=path && g.rows.some(row=>row.path?.pieceId===path.pieceId && row.path.edges.includes(hover.edge));
  return <g className="mount-drawing" pointerEvents="none" aria-hidden="true">
    {g.rows.map(({key,path,color},index)=>path && origins.has(path.pieceId) && <MountStroke key={key}
      path={drag?.key===key?drag.path:path} color={color} active={key===g.role} grips={zip && !g.free && !g.append && path.length>unit*14} zip={zip} index={index} unit={unit} origin={origins.get(path.pieceId)}/>)}
    {drag?.marker && <circle transform={"translate("+origins.get(drag.path.pieceId).join(" ")+")"}
      cx={drag.marker[0]} cy={drag.marker[1]} r={unit*(drag.matched?5:3.5)} stroke="white" fill="#006aff" strokeWidth={unit}/>}
    {path && (!same || trace) && <MountStroke path={path} origin={origin} color="#236bb4" unit={unit} index={length?1:0} ghost zip={zip}/>}
    {startOrigin && <circle transform={"translate("+startOrigin.join(" ")+")"} cx={g.start.point[0]} cy={g.start.point[1]} r={unit*5} fill="#2265ae" stroke="white" strokeWidth={unit*1.5}/>}
    {origin && <g transform={"translate("+origin.join(" ")+")"}>
      {point && g.free && <circle cx={point.point[0]} cy={point.point[1]} r={unit*4} stroke="#056697" fill="white" strokeWidth={unit*1.5}/>}
      {marker && <circle data-zip-match="" cx={marker[0]} cy={marker[1]} r={unit*(trace?.matched?6:4)} stroke="white" fill="#006aff" strokeWidth={unit*1.5}/>}
    </g>}
  </g>;
}
