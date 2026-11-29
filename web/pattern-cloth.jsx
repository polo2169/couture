import React, { useId } from "react";
import { selectedFabric, tileUrl } from "./fabrics";
import { pieceFabricKey, pieceFabricProject } from "./fabric-zones";

export function useCutSwatches(project, cuts) {
  const prefix = "fabric-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const swatches = new Map();
  function swatchId(pieceId, material) {
    const key = pieceFabricKey(project, pieceId, material);
    return prefix + "-" + key.replace(/[^a-zA-Z0-9_-]/g, c => "." + c.charCodeAt(0));
  }
  if (project) {
    for (const { pieceId, material } of cuts) {
      const id = swatchId(pieceId, material);
      if (swatches.has(id)) continue;
      const cloth = pieceFabricProject(project, pieceId, material);
      const { widthCm, angle } = selectedFabric(cloth);
      const url = tileUrl(cloth);
      swatches.set(id,
        <pattern key={id} id={id} patternUnits="userSpaceOnUse" width={widthCm} height={widthCm}
          patternTransform={"rotate(" + angle + ")"}>
          <rect width={widthCm} height={widthCm} fill="#fff" />
          {url ? <image href={url} width={widthCm} height={widthCm} opacity=".65" /> :
            <rect width={widthCm} height={widthCm} fill={cloth.settings.color || "#b6a694"} opacity=".58" />}
        </pattern>);
    }
  }
  return {
    definitions: <defs>{[...swatches.values()]}</defs>,
    fill: (pieceId, material) => project ? "url(#" + swatchId(pieceId, material) + ")" : "#ead9c3",
  };
}
