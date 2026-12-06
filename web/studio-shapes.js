// The editable paper outline and the cloth mesh both use quadratic Béziers.
export function circleOutline(diameter) {
  if (!Number.isFinite(diameter) || diameter < .6 || diameter > 250)
    throw new Error("Le diamètre doit être compris entre 0,6 et 250 cm.");
  const radius = diameter / 2;
  let count = 8;
  // Quadratics tangent at each join. Bound the outward radial error at the
  // middle of each arc to 0.002 cm, including on large circular panels.
  while (radius * ((Math.cos(Math.PI/count) + 1/Math.cos(Math.PI/count))/2 - 1) > .002)
    count *= 2;
  function polar(r, angle) {
    return [Math.cos(angle), Math.sin(angle)].map(n => Math.round(r*n*1e5)/1e5);
  }
  const step = 2*Math.PI/count;
  const vertices = Array.from({length:count}, (_,i) => polar(radius, i*step));
  const curves = Object.fromEntries(vertices.map((_,i) =>
    [i, polar(radius/Math.cos(step/2), (i+.5)*step)]));
  return {vertices, curves};
}

// Interpolate the maker's third click halfway along the Bézier parameter.
// The stored control remains independently editable with the selection tool.
export function curveThrough(start, end, through) {
  return through.map((v,k) => Math.round((2*v - (start[k]+end[k])/2)*1e5)/1e5);
}

export function internalLinePath(points) {
  const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (points?.type === "circle" || points?.type === "ellipse") {
    const radii = points.type === "circle" ? [points.diameter/2,points.diameter/2] : points.radii;
    if (!validPoint(points.center) || !validPoint(radii) || radii.some(r=>r<=0)) return "";
    const [x,y] = points.center, [rx,ry] = radii;
    const angle=points.angle ?? 0, radians=angle*Math.PI/180;
    const dx=rx*Math.cos(radians), dy=rx*Math.sin(radians), arc=" a"+rx+" "+ry+" "+angle+" 1 1 ";
    return "M"+(x-dx)+" "+(y-dy)+arc+(2*dx)+" "+(2*dy)+arc+(-2*dx)+" "+(-2*dy)+" Z";
  }
  // Early versions kept arbitrary marks on unfinished imported sketches. An
  // unreadable mark stays removable from the piece menu while it has no ink.
  if (!Array.isArray(points) || ![2,3,4].includes(points.length) || !points.every(validPoint)) return "";
  if (points.length === 4) return "M"+points[0].join(" ")+" C"+points.slice(1).map(p=>p.join(" ")).join(" ");
  const [start, second, end] = points;
  return "M"+start.join(" ") + (end ? " Q"+second.join(" ")+" "+end.join(" ") : " L"+second.join(" "));
}

export function internalLineLabel(mark,index) {
  if (mark?.type === "ellipse" && Array.isArray(mark.radii) && mark.radii.length === 2 && mark.radii.every(Number.isFinite))
    return "Ellipse interne "+(index+1)+" · "+mark.radii.map(v=>(2*v).toLocaleString("fr-FR")).join(" × ")+" cm";
  if (mark?.type === "circle" && Number.isFinite(mark.diameter))
    return "Cercle interne "+(index+1)+" · Ø "+mark.diameter.toLocaleString("fr-FR")+" cm";
  return (mark?.length === 4 ? "Bézier interne " : mark?.length === 3 ? "Courbe interne " : "Ligne interne ")+(index+1);
}
