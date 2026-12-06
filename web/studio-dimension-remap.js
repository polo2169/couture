// A subdivided driving edge becomes a sum. A driven edge cut into several
// traces no longer has a single degree of freedom to which a length can apply.
export function remapDimensionLinks(settings,map) {
  if (!settings.dimensionLinks?.length) return {};
  const dimensionLinks=settings.dimensionLinks.flatMap(link=>{
    const targets=map(link.target),sources=link.sources.map(map);
    if (targets.length!==1 || sources.some(parts=>!parts.length)) return [];
    return [{...link,target:targets[0],sources:sources.flat()}];
  });
  return {dimensionLinks};
}
