import React, { useEffect, useState } from "react";

const sections = {chest: "Poitrine", waist: "Taille", hip: "Bassin", biceps: "Bras", wrist: "Poignet"};

export function useMannequinTape(scene, project, visible) {
  const [section, setSection] = useState("");
  const [circumference, setCircumference] = useState(null);
  useEffect(() => {
    const length = scene.current?.setTape(visible ? section : "");
    setCircumference(length ?? null);
  }, [scene, project, visible, section]);

  return visible && <label className="mannequin-tape">
    Ruban
    <select aria-label="Mesurer le mannequin" value={section} onChange={event => setSection(event.target.value)}>
      <option value="">Aucun</option>
      {Object.entries(sections).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
    </select>
    {circumference != null && <output aria-live="polite">
      {circumference.toLocaleString("fr-FR", {maximumFractionDigits: 1})} cm
    </output>}
  </label>;
}
