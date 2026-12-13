import React from "react";
import { zipStyles, zipPulls, buttonMaterials, collarShapes, cuffStyles, hemStyles } from "./studio-finish-types.js";

const collars={
  point:["Chemise","M13 5 Q18 12 27 14 L13 26 5 14Z"],
  spread:["Italien","M13 5 Q18 12 27 14 L6 22 5 14Z"],
  round:["Arrondi","M13 5 Q18 12 27 14 C26 26 7 29 5 15Z"],
  mandarin:["Mao","M12 5 Q16 11 24 12 Q27 12 27 16 L27 20 Q15 19 10 13Z"],
  straight:["Droit","M13 5 Q18 12 27 14 L25 23 Q8 20 5 14Z"],
};
const folds={
  single:["Simple","M7 5 V22 Q7 25 10 25 H48 Q51 25 51 22 V5 M7 18 H51"],
  double:["Double","M7 5 V25 H51 V5 M7 16 H51 M7 19 H51"],
  turnup:["Revers","M10 5 V16 M48 5 V16 M6 14 H52 V25 H6Z"],
  band:["Droit","M8 3 L11 14 H47 L50 3 M11 14 V26 H47 V14 M11 17 H47"],
  buttoned:["Boutonné","M8 3 L11 14 H47 L50 3 M11 14 V26 H47 V14 M37 14 V26 M28 20 A2.7 2.7 0 1 0 33.4 20 A2.7 2.7 0 1 0 28 20"],
  rib:["Bord-côte","M8 3 Q5 10 13 14 H45 Q53 10 50 3 M13 14 L15 26 H43 L45 14 M17 14 L19 26 M21 14 L23 26 M26 14 V26 M31 14 V26 M36 14 L35 26 M41 14 L39 26"],
};
const colors={pearl:"#eee8dd",metal:"#acaeb1",horn:"#72523b",resin:"#354454"};

function Variants({f,change}) {
  const collar=f.type==="collar",hardware=f.type==="button",cuff=f.type==="cuff";
  const key=collar ? "shape" : hardware ? "buttonMaterial" : "style";
  const labels=collar ? collarShapes : hardware ? buttonMaterials : cuff ? cuffStyles : hemStyles;
  const options=collar ? Object.keys(collars) : Object.keys(labels);
  const current=f[key] ?? (collar ? "straight" : hardware ? "resin" : cuff ? "band" : "single");
  function pick(value) {
    if(value===current)return;
    if(hardware)change({buttonMaterial:value,...(Object.values(colors).includes(f.color) || !f.color ? {color:colors[value]} : {})});
    else if(collar)change({shape:value,spread:undefined});
    else if(value==="buttoned")change({style:value,buttonMaterial:f.buttonMaterial ?? "pearl",color:f.color ?? colors.pearl});
    else change({style:value});
  }
  return <div className="finish-variants" data-type={f.type} role="group" aria-label={hardware ? "Matière du bouton" : collar ? "Forme du col" : "Type de repli"}>
    {options.map(value=><button key={value} type="button" aria-label={labels[value]} title={labels[value]}
      aria-pressed={current===value} onClick={()=>pick(value)}>
      {hardware ? <span className="finish-sample" data-material={value} style={{"--sample":colors[value]}}/>
        : <svg viewBox="0 0 58 30" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round">
          {collar ? <><path d="M13 5 Q29 -1 45 5 M13 5 Q29 20 45 5 M28 15 V28 M31 15 V28" opacity=".6"/>
            <path d={collars[value][1]}/><path d={collars[value][1]} transform="translate(58) scale(-1 1)"/></>
            : <><path d={folds[value][1]}/>{!cuff && <path d="M8 21 H50" strokeDasharray="3 2"/>}</>}
        </svg>}
      {hardware ? labels[value] : (collar ? collars : folds)[value][0]}
    </button>)}
  </div>;
}

function Scale({label,value,max,min=0,suffix,change}){
  return <label className="finish-scale"><span>{label}<output>{value}{suffix}</output></span>
    <input type="range" min={min} max={max} value={value} onChange={e=>change(+e.target.value)}/></label>;
}

function Stitching({f,change,Field}) {
  const rows=f.rows ?? (f.type==="collar" ? 0 : 1);
  return <fieldset className="finish-stitches"><legend>Surpiqûre</legend>
    <div className="finish-neck-sides" role="group" aria-label="Rangs de surpiqûre">
      {["Sans","Simple","Double"].map((n,i)=><button type="button" key={n} aria-pressed={rows===i} onClick={()=>change({rows:i})}>{n}</button>)}
    </div>
    {rows>0 && <div className="finish-nums">
      <Field label="Point" min={1} max={10} unit="mm" value={f.stitchLength==="" ? "" : +(10*(f.stitchLength ?? .3)).toFixed(2)}
        update={n=>change({stitchLength:n==="" ? "" : n/10})}/>
      <label>Fil<select value={f.threadColor ? "custom" : "auto"} onChange={e=>change({threadColor:e.target.value==="auto" ? undefined : "#d5aa64"})}>
        <option value="auto">Assorti</option><option value="custom">Couleur</option></select></label>
      {f.threadColor && <label>Couleur du fil<input type="color" value={f.threadColor} onChange={e=>change({threadColor:e.target.value})}/></label>}
    </div>}
  </fieldset>;
}

function ZipperOptions({f,change,Field}) {
  const style=f.zipStyle ?? "metal", fly=f.type==="fly";
  const invisible=style==="invisible";
  function choose(zipStyle){
    if(zipStyle===style)return;
    const patch={zipStyle};
    if(zipStyle==="invisible")Object.assign(patch,{separable:false,rows:0,chainWidth:.3,zipPull:"slim"});
    else if(invisible)Object.assign(patch,{rows:1,chainWidth:.5,zipPull:"classic"});
    change(patch);
  }
  const mm=(key,label,min,max,initial,step=1)=><Field label={label} unit="mm" min={min} max={max} step={step}
    value={f[key]==="" ? "" : +(10*(f[key] ?? initial)).toFixed(2)} update={v=>change({[key]:v==="" ? "" : v/10})}/>;
  return <>
    <div className="finish-variants" data-type="zipper" role="group" aria-label="Type de fermeture">
      {Object.entries(zipStyles).map(([key,label])=><button type="button" key={key}
        aria-pressed={style===key} onClick={()=>choose(key)}>
        <svg viewBox="0 0 42 30" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M10 1V29 M32 1V29" opacity=".38"/>
          {key==="invisible" ? <path d="M13 1Q20 6 20 12V29 M29 1Q22 6 22 12V29 M19 5h4v8h-4z"/> :
            [0,1].map(k=><g key={k} transform={k ? "translate(42 2.8) scale(-1 1)" : undefined}>
              {Array.from({length:5},(_,i)=><path key={i} transform={"translate(0 "+(i*5.5)+")"}
                d={key==="coil" ? "M16 0Q24 0 21 2T16 5.5" : key==="metal" ? "M15 1H22V3H15Z" : "M14 0H18V1H22V3H18V4H14Z"}/>)}
            </g>)}
        </svg>{label}</button>)}
    </div>
    <div className="finish-nums">
      {mm("chainWidth","Chaîne",3,10,.5)}
      {mm("tapeWidth","Demi-ruban",7,25,1,.5)}
      <label>Tirette<select aria-label="Tirette" value={f.zipPull ?? "classic"} onChange={e=>change({zipPull:e.target.value})}>
        {Object.entries(zipPulls).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
      <label>Base<select disabled={fly || invisible || !!f.sewBelow} value={fly || invisible || f.sewBelow || f.separable===false ? "stop" : "open"}
        onChange={e=>change({separable:e.target.value==="open"})}>
        <option value="open">Séparable</option><option value="stop">Arrêt fixe</option>
      </select></label>
    </div>
    <div className="finish-nums zip-color-choices">
      {[["tapeColor","Ruban","#414956"],["teethColor","Dents","#c6b392"],["sliderColor","Curseur","#c6b392"]].map(([key,label,color])=>
        <label key={key}>{label}<input aria-label={"Couleur · "+label} type="color" value={f[key] ?? color}
          onChange={e=>change({[key]:e.target.value})}/></label>)}
    </div>
    {!fly && <Stitching f={f} change={change} Field={Field}/>}
  </>;
}

export function FinishOptions({definition:f,change,Field,number}) {
  const {type,shape}=f;
  const button=type==="button",hole=type==="buttonhole";
  if(type==="zipper" || type==="fly")return <ZipperOptions f={f} change={change} Field={Field}/>;
  if(!["collar","hem","cuff","button","buttonhole"].includes(type))return null;
  const hasSlit=hole || (button && f.target && !f.target.holeId);
  return <>
    {!hole && <Variants f={f} change={change}/>}
    {type==="collar" && <>
      <div className="finish-nums">
        <Field label="Hauteur du pied" min={1} max={12} value={f.height ?? 3} update={height=>change({height})}/>
        {["round","point","spread"].includes(shape) && <Field label="Hauteur du tombant" min={1} max={16} value={f.fallHeight ?? 5} update={fallHeight=>change({fallHeight})}/>}
      </div>
      {shape!=="mandarin" && <Scale label="Rabattement du tombant" suffix="°" value={f.foldAngle ?? 155} max={180} change={foldAngle=>change({foldAngle})}/>}
      {["point","spread"].includes(shape) && <Scale label="Écartement des pointes" suffix=" %" value={Math.round((f.spread ?? (shape==="spread" ? .68 : .32))*100)}
        max={95} change={v=>change({spread:v/100})}/>}
    </>}
    {type==="hem" && <div className="finish-nums">
      <Field label={f.style==="turnup" ? "Hauteur du revers" : "Profondeur du rentré"} min={.3} max={12} value={f.depth ?? 3} update={depth=>change({depth})}/>
      {f.style==="double" && <Field label="Premier rentré" min={.15} max={f.depth ?? 3} value={f.turnUnder ?? Math.min(1,(f.depth ?? 3)/2)} update={turnUnder=>change({turnUnder})}/>}
    </div>}
    {type==="cuff" && <>
      <Field label="Hauteur finie" min={1} max={15} value={f.height ?? 5} update={height=>change({height})}/>
      {f.style==="buttoned" && <div className="finish-nums">
        <Field label="Croisure" min={1.5} max={6} value={f.overlap ?? 3} update={overlap=>change({overlap})}/>
        <Field label="Diamètre" min={.5} max={3} value={f.diameter ?? 1.2} update={diameter=>change({diameter})}/>
        <label>Bouton<select value={f.buttonMaterial ?? "resin"} onChange={e=>{
          const buttonMaterial=e.target.value;
          change({buttonMaterial,color:colors[buttonMaterial]});
        }}>{Object.entries(buttonMaterials).map(([key,name])=><option value={key} key={key}>{name}</option>)}</select></label>
        <label>Teinte<input type="color" value={f.color ?? colors.pearl} onChange={e=>change({color:e.target.value})}/></label>
      </div>}
      {f.style==="rib" && <Scale label="Bande / bas de manche" suffix=" %" min={60} max={100} value={Math.round((f.ratio ?? .9)*100)} change={v=>change({ratio:v/100})}/>}
    </>}
    {!button && !hole && <Stitching f={f} change={change} Field={Field}/>}
    {(button || hole) && <div className="finish-nums">
      {button && <>
        {number("diameter","Diamètre",.3,6)}
        <Field label="Épaisseur" min={.6} max={Math.min(10,(f.diameter ?? 1.5)*6)} unit="mm"
          value={f.thickness==="" ? "" : +(10*(f.thickness ?? Math.min(.55,Math.max(.08,(f.diameter ?? 1.5)*.14)))).toFixed(2)}
          update={n=>change({thickness:n==="" ? "" : n/10})}/>
        <label>Perçage<select value={f.holes ?? 4} onChange={e=>change({holes:+e.target.value})}>
          <option value={2}>2 trous</option><option value={4}>4 trous</option></select></label>
        <label>Pose<select disabled={f.holes===2} value={f.holes===2 ? "parallel" : f.sewing ?? "parallel"} onChange={e=>change({sewing:e.target.value})}>
          <option value="parallel">Parallèle</option><option value="cross">En croix</option></select></label>
        <label>Bouton<input aria-label="Couleur du bouton" type="color" value={f.color ?? "#655346"} onChange={e=>change({color:e.target.value})}/></label>
        <label>Fil<input aria-label="Couleur du fil" type="color" value={f.threadColor ?? "#e4ddca"} onChange={e=>change({threadColor:e.target.value})}/></label>
      </>}
      {hasSlit && <>
        <label>Boutonnière<select value={f.slitDirection ?? "horizontal"} onChange={e=>change({slitDirection:e.target.value})}>
          <option value="vertical">Verticale</option><option value="horizontal">Horizontale</option></select></label>
        <Field label="Longueur de fente" min={.3} max={10} value={(hole ? f.length : f.holeLength) ?? +(Number(f.diameter || 1.5)+.3).toFixed(2)}
          update={v=>change({[hole?"length":"holeLength"]:v})}/>
      </>}
      {number("count","Nombre",1,16,"","1")}{f.count>1 && number("spacing","Entraxe",.5,40)}
    </div>}
  </>;
}
