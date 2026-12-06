import React, { useEffect, useRef, useState } from "react";
import profiles from "../atelier/cloth_profiles.json";
import { NumberField } from "./panels";
import { api } from "./project";
import "./atelier-tools.css";

async function settle(project, signal) {
  let job = await api("drape", "POST", project, {signal});
  while (job.state === "pending") {
    await new Promise(resolve => setTimeout(resolve, 750));
    signal.throwIfAborted?.();
    job = await api("drape/status", "POST", project, {signal});
  }
  if (job.state !== "ready") throw new Error(job.message || "Relancez la comparaison du tombé.");
  return job.mesh;
}

export function ClothProperties({values,update}) {
  const current={...profiles[values.preset], ...values};
  return (<div className="cloth-values">
      {[["weight","Grammage",45,600,"g/m²"],["stretch","Extensibilité",0,30,"%"],["suppleness","Souplesse",1,5,"/ 5"]].map(
        ([k,label,min,max,unit]) => <NumberField key={k} label={label} min={min} max={max} unit={unit} value={current[k]}
          onChange={v => {if (v !== current[k]) update({...values,[k]:v});}}/>)}
    </div>);
}

export function ClothPhysics({p, edit, scene, disabled}) {
  const values = p.settings.clothPhysics || {preset: "cotton"};
  const current = {...profiles[values.preset], ...values};
  const [other, setOther] = useState("viscose");
  const [pair, setPair] = useState(null), [pictures, setPictures] = useState([]);
  const [status, setStatus] = useState(""), [busy, setBusy] = useState(false);
  const request = useRef(null);
  const target = other === current.preset ? (other === "viscose" ? "poplin" : "viscose") : other;
  useEffect(() => {
    setPair(null); setPictures([]); setStatus(""); setBusy(false);
    return () => request.current?.abort();
  }, [p, target]);
  function update(next) {
    edit(old => ({...old, settings: {...old.settings, clothPhysics: next}}));
  }
  async function compare() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setStatus("Calcul du tombé de la première étoffe…");
    try {
      const first = await settle(p, controller.signal);
      if (controller.signal.aborted) return;
      setStatus("Calcul du tombé de la seconde étoffe…");
      const second = await settle({...p, settings: {...p.settings, clothPhysics: {preset: target}}}, controller.signal);
      if (controller.signal.aborted || !scene.current) return;
      const meshes = [first, second];
      setPictures(scene.current.captureDrapes(meshes)); setPair(meshes); setStatus("");
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error.message);
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <details className="atelier-tool">
    <summary>Tombé du tissu</summary>
    <p>Choisissez les propriétés du tissu principal de la jupe. Les valeurs de départ sont indicatives.</p>
    <label>Matière simulée <select value={current.preset} onChange={e => update({preset:e.target.value})}>
      {Object.entries(profiles).map(([id,f]) => <option key={id} value={id}>{f.label}</option>)}
    </select></label>
    <ClothProperties values={values} update={update}/>
    <label>Comparer avec <select value={target} onChange={e=>setOther(e.target.value)}>
      {Object.entries(profiles).filter(([id])=>id !== current.preset).map(([id,f])=><option key={id} value={id}>{f.label}</option>)}
    </select></label>
    <button className="outline" type="button" disabled={busy || disabled} onClick={compare}>Comparer les tombés</button>
    {status && <p role="status">{status}</p>}
    {pictures.length > 0 && <><div className="cloth-comparison">{pictures.map((src,i)=>
      <figure key={i}><img src={src} alt={"Drapé de la jupe en "+(i ? profiles[target].label : current.label)}/>
        <figcaption>{i ? profiles[target].label : current.label} · {i ? profiles[target].weight : current.weight} g/m²</figcaption></figure>)}</div>
      <button className="outline" onClick={()=>setPictures(scene.current.captureDrapes(pair))}>Reprendre l’angle du mannequin</button></>}
  </details>;
}
