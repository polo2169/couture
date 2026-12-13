import React from "react";
import { buttonFastened, zipperPosition } from "./studio-closure-state.js";

export function ClosureControls({finish, label, change}) {
  const count=Math.max(0,Math.min(16,Math.floor(finish.count ?? 1)));
  const percent=Math.round(100*zipperPosition(finish));
  return <fieldset className="studio-closure"><legend>{label}</legend>
    {finish.type!=="button" ? <><label className="studio-zip-control">Fermeture de la glissière
      <input type="range" min="0" max="100" step="1" value={percent}
        aria-valuetext={percent+" % fermée"} onChange={event=>change({zipPosition:Number(event.target.value)/100})}/>
      <output>{percent} %</output></label>
      <div className="finish-neck-sides">{["Ouvrir","À moitié","Fermer"].map((title,i)=><button key={title} type="button" aria-pressed={percent===50*i} onClick={()=>change({zipPosition:i/2})}>{title}</button>)}</div></> :
      Array.from({length:count},(_,i)=><label className="studio-button-pair" key={i}>
        <input type="checkbox" checked={buttonFastened(finish,i)} onChange={event=>{
          const buttonStates=Array.from({length:count},(_,j)=>j===i ? event.target.checked : buttonFastened(finish,j));
          change({buttonStates});
        }}/>Bouton {i+1}</label>)}
  </fieldset>;
}
