import React, { useState } from "react";
import { Check, History } from "lucide-react";
import { editDescription } from "./project-history";

export function StudioHistory({history,project,go}) {
  const [open,setOpen]=useState(false);
  const states=open ? [...history.past,project,...history.future.slice().reverse()] : [];
  const current=history.past.length;
  return <details className="studio-session-history" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary><History size={15}/>Historique des modifications</summary>
    {open && <div className="studio-history-list" aria-label="États de cette session">
      {states.map((state,i)=><button type="button" key={i} aria-current={i===current ? "true" : undefined}
        onClick={()=>go(i-current)} disabled={i===current}>
        <span>{i===0 ? "Début de l’historique" : editDescription(states[i-1],state)}</span>
        {i===current && <Check size={14} aria-label="État actuel"/>}
      </button>).reverse()}
    </div>}
  </details>;
}
