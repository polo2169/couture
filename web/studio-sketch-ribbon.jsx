import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Copy, Crosshair, FlipHorizontal2, Grid2X2, Hexagon, LockKeyhole, MousePointer2, Orbit, Ruler, Scaling, Scissors, Trash2, Type } from "lucide-react";
import { sketchCreateTools } from "./studio-sketch-create-geometry.js";
import { SketchConstraintLegend } from "./studio-sketch-constraints-view";
import "./studio-sketch-ribbon.css";

const definitions = {
  select:["Sélectionner","select","V"], draw:["Ligne","line","L"], centerline:["Ligne centrale","axis"],
  "rect-corners":["Par deux coins","rectangle","R"], "rect-center":["Par le centre","rectCenter"], "rect-three":["Par trois points","rectAngle"],
  rectangle:["Par dimensions","rectangle"], "circle-radius":["Centre et rayon","circle","C"], "circle-diameter":["Par deux points du diamètre","diameter"],
  "circle-three":["Par trois points","circle3"], circle:["Par diamètre coté","diameter"], "circle-mark":["Cercle interne coté","circle"],
  "arc-three":["Par trois points","arc","A"], "arc-center":["Centre et extrémités","arc"],
  "polygon-inscribed":["Inscrit dans un cercle","polygon"], "polygon-circumscribed":["Circonscrit à un cercle","polygon"],
  "ellipse-axes":["Ellipse","ellipse"], "slot-centers":["Rainure par centres","slot"],
  "conic-three":["Courbe conique","arc"],"spline-fit":["Spline par points","spline","S"],
  "curve-through":["Courbe par trois points","spline"], "curve-bezier":["Bézier à deux poignées","bezier","B"],
  "internal-line":["Ligne droite interne","axis"],"internal-curve":["Courbe interne","spline"],"internal-bezier":["Bézier interne","bezier"],
  "sketch-point":["Point de construction","point"],"sketch-text":["Texte de repère","text"], mirror:["Symétrie miroir du tracé","mirror"], "mirror-piece":["Symétrie de pièce entière","mirror"],
  "rectangular-pattern":["Réseau rectangulaire","grid"], "circular-pattern":["Réseau circulaire","orbit"], "project-trace":["Projeter un tracé","project"],
  dimension:["Cote d’esquisse","dimension","D"],measure:["Mesurer deux points","ruler","M"],
  fillet:["Congé","fillet","F"], chamfer:["Chanfrein","chamfer"], offset:["Décaler","offset","O"],
  trim:["Ajuster","split","T"], split:["Diviser un bord","divide"], "split-piece":["Couper la pièce en deux","split"], trash:["Supprimer la sélection","trash"], transform:["Redimensionner / symétrie","size"],
  "constraint-coincident":["Coïncidence","point"],"constraint-horizontal":["Horizontal","horizontal","H"],"constraint-vertical":["Vertical","vertical"],
  "constraint-tangent":["Tangence","tangent"],"constraint-parallel":["Parallèle","parallel"],"constraint-perpendicular":["Perpendiculaire","perpendicular"],"constraint-fix":["Fixer / libérer","fix"]
};
const family = (label,icon,items)=>({label,icon,items});
const groups = [
  {id:"create",label:"Créer",quick:["draw","rect-corners","circle-radius","curve-bezier"],items:[
    "draw","centerline",family("Rectangle","rectangle",["rect-corners","rect-center","rect-three","rectangle"]),
    family("Cercle","circle",["circle-radius","circle-diameter","circle-three","circle","circle-mark"]),
    family("Arc","arc",["arc-three","arc-center"]),family("Polygone","polygon",["polygon-inscribed","polygon-circumscribed"]),
    "ellipse-axes","slot-centers",family("Spline","spline",["spline-fit","curve-through","curve-bezier"]),"conic-three",
    family("Tracé interne","axis",["internal-line","internal-curve","internal-bezier"]),"sketch-point","sketch-text",
    null,"mirror","rectangular-pattern","circular-pattern","project-trace",null,"dimension","measure"]},
  {id:"modify",label:"Modifier",quick:["fillet","trim","offset"],items:["fillet","chamfer","trim","split","split-piece","offset","transform","mirror","mirror-piece",null,"trash"]},
  {id:"constrain",label:"Contraintes",quick:["constraint-horizontal","constraint-perpendicular","constraint-tangent"],items:[
    "constraint-coincident","constraint-horizontal","constraint-vertical","constraint-parallel","constraint-perpendicular","constraint-tangent","constraint-fix"]}
];

export const sketchShortcuts = Object.fromEntries(Object.entries(definitions).filter(([,v])=>v[2]).map(([id,v])=>[v[2].toLowerCase(),id]));
const longLabels = {rectangle:"Rectangle par dimensions",circle:"Cercle par diamètre coté","curve-through":"Courbe par point de passage",transform:"Redimensionner / symétrie"};
export const sketchCommandLabel = id=>longLabels[id] ?? sketchCreateTools[id]?.label ?? definitions[id]?.[0] ?? "";
const simpleIcons={select:MousePointer2,point:Crosshair,text:Type,polygon:Hexagon,grid:Grid2X2,orbit:Orbit,mirror:FlipHorizontal2,
  size:Scaling,project:Copy,split:Scissors,fix:LockKeyhole,ruler:Ruler,trash:Trash2};
const sketches={
  line:["M3 22H13a8 8 0 0 0 0-16",[[3,22],[13,22],[13,6]]],
  axis:["M3 25 27 3",[[3,25],[27,3]]], rectangle:["M4 5H26V23H4Z",[[4,5],[26,23]]],
  rectCenter:["M3 6H27V22H3ZM12 14h6m-3-3v6",[[3,6],[27,22]]],
  rectAngle:["m2 16 19-11 7 11-19 10z",[[2,16],[21,5],[28,16]]],
  circle:["M27 14a12 12 0 1 1-24 0 12 12 0 1 1 24 0","M15 14 24 6m-5 1 5-1-1 5"],
  diameter:["M27 14a12 12 0 1 1-24 0 12 12 0 1 1 24 0","M6 22 24 6m-5 1 5-1-1 5M7 17l-1 5 5-1"],
  circle3:["M27 14a12 12 0 1 1-24 0 12 12 0 1 1 24 0",[[4,9],[26,10],[15,26]]],
  arc:["M3 23Q5 3 26 6",[[3,23],[26,6]]], ellipse:["M28 14a13 8 0 1 1-26 0 13 8 0 1 1 26 0",[[2,14],[28,14]]],
  slot:["M10 6h11a8 8 0 0 1 0 16H10A8 8 0 0 1 10 6Z",[[10,14],[21,14]]],
  spline:["M2 25Q6 1 14 15T28 3",[[2,25],[14,15],[28,3]]],bezier:["M3 23C6 0 24 28 27 5","M3 23 7 5m16 18 4-18"],
  fillet:["M3 26V15A11 11 0 0 1 14 4h13","M3 16A12 12 0 0 1 15 4"],
  chamfer:["M3 25V14L14 3h13","M3 14 14 3"],offset:["M27 6H12a9 9 0 0 0 0 18h15","M27 11H12a4 4 0 0 0 0 8h15"],
  dimension:["M3 4v20m24-20v20M3 15h24m-19-4-5 4 5 4m14-8 5 4-5 4"],
  horizontal:["M3 17h24","M4 22h23"],vertical:["M13 3v23","M19 3v23"],
  divide:["M2 14h26",[[3,14],[15,14],[27,14]]],tangent:["M9 2l18 15","M20 20a8 8 0 1 1-16 0 8 8 0 1 1 16 0"],
  perpendicular:["M5 3v22h22","M5 18h7v7"],parallel:["M3 23 17 4","M13 25 27 6"]
};
function Glyph({name,size=24}) {
  const Icon=simpleIcons[name];
  if (Icon) return <Icon size={size} strokeWidth={1.6} aria-hidden="true"/>;
  const [ink,accent]=sketches[name] ?? sketches.line;
  return <svg viewBox="0 0 30 29" width={size} height={size} aria-hidden="true" fill="none" strokeWidth="1.55">
    <path d={ink} stroke="currentColor" strokeDasharray={name==="axis" ? "6 2 1 2" : undefined}/>
    {typeof accent==="string" ? <path d={accent} className="sketch-accent" /> :
      accent?.map(([x,y])=><rect key={x+","+y} x={x-1.6} y={y-1.6} width="3.2" height="3.2" className="sketch-node"/>)}
  </svg>;
}

export function SketchRibbon({active,onCommand,disabled=false}) {
  const [menu,setMenu]=useState(null), [sub,setSub]=useState(null);
  const root=useRef(null), list=useRef(null), opener=useRef(null);
  function close(restore=false) {setMenu(null);setSub(null);if(restore)opener.current?.focus();}
  function choose(id) {close();onCommand(id);}
  function open(event,id) {
    if(menu===id){close(true);return;}
    opener.current=event.currentTarget;setSub(null);setMenu(id);
  }
  useEffect(()=>{
    if(!menu)return;
    const dismiss=e=>{if(!root.current?.contains(e.target))close();};
    document.addEventListener("pointerdown",dismiss);
    document.addEventListener("focusin",dismiss);
    list.current?.querySelector('[role="menuitem"]')?.focus({preventScroll:true});
    return ()=>{document.removeEventListener("pointerdown",dismiss);document.removeEventListener("focusin",dismiss);};
  },[menu,sub]);
  function menuKeys(e) {
    const buttons=[...list.current.querySelectorAll('[role="menuitem"]')], i=buttons.indexOf(document.activeElement);
    const index={ArrowDown:(i+1)%buttons.length,ArrowUp:(i+buttons.length-1)%buttons.length,Home:0,End:buttons.length-1}[e.key];
    if(index!==undefined){e.preventDefault();buttons[index]?.focus();return;}
    if(e.key==="ArrowRight" && document.activeElement?.hasAttribute("aria-haspopup")){e.preventDefault();document.activeElement.click();}
    if(e.key==="ArrowLeft" && sub){e.preventDefault();setSub(null);}
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close(true);}
    if(e.key==="Tab")close();
  }
  function quick(id,index=0) {
    const [label,icon,key]=definitions[id], title=sketchCommandLabel(id) || label;
    return <button type="button" className="sketch-quick" key={id} data-command={id} data-priority={index} aria-label={title}
      aria-pressed={active===id} title={title+(key?" ("+key+")":"")} disabled={disabled} onClick={()=>choose(id)}>
      <Glyph name={icon} size={29}/></button>;
  }
  return <div ref={root} className="sketch-ribbon" role="toolbar" aria-label="Outils d’esquisse du patron">
    <div className="sketch-single">{quick("select")}<span>Sélection</span></div>
    {groups.map(group=><div key={group.id} className="sketch-group" data-group={group.id}>
      <div className="sketch-quickset">{group.quick.map(quick)}</div>
      <button className="sketch-group-menu" type="button" aria-expanded={menu===group.id} aria-haspopup="menu" disabled={disabled}
        onClick={e=>open(e,group.id)} onKeyDown={e=>{if(e.key==="ArrowDown"){e.preventDefault();if(menu!==group.id)open(e,group.id);}}}>{group.label}<ChevronDown size={12}/></button>
      {menu===group.id && <div ref={list} className="sketch-menu" role="menu" aria-label={sub?.label ?? group.label} onKeyDown={menuKeys}>
        {sub && <button className="sketch-back" type="button" role="menuitem" onClick={()=>setSub(null)}><ArrowLeft size={16}/> {sub.label}</button>}
        {(sub?.items ?? group.items).map((item,i)=>{
          if(item===null)return <hr key={i} role="separator"/>;
          if(typeof item==="object")return <button key={item.label} type="button" role="menuitem" aria-haspopup="menu" onClick={()=>setSub(item)}>
            <Glyph name={item.icon} size={18}/><span>{item.label}</span><ChevronRight size={14}/></button>;
          const [label,icon,key]=definitions[item];
          return <button key={item} type="button" role="menuitem" data-command={item} data-current={active===item} onClick={()=>choose(item)}>
            <Glyph name={icon} size={18}/><span>{label}</span>{key && <kbd>{key}</kbd>}</button>;
        })}
        {group.id==="constrain" && <SketchConstraintLegend/>}
      </div>}
    </div>)}
    <div className="sketch-single sketch-dimension">{quick("dimension")}<span>Cote</span></div>
    <div className="sketch-single sketch-measure">{quick("measure")}<span>Mesurer</span></div>
  </div>;
}
