import { curveAt, curveControls, edgeOf, isDrawingClosed } from './custom-drawing-geometry.js';
import { selectionBounds } from './studio-transform.js';

const epsilon = 1e-8;

// The derivative of a Bézier has its successive control differences as coefficients.
// Its zeros partition the actual curve into monotone intervals, even on a looping cubic.
function polynomialRoots(values) {
  const at=t=>{
    let row=values;
    while (row.length>1) row=row.slice(1).map((next,i)=>(1-t)*row[i]+t*next);
    return row[0];
  };
  if (values.every(x=>Math.abs(x)<epsilon)) return [];
  if (values.length===2) {
    const diff=values[1]-values[0];
    const t=-values[0]/diff;
    return t>0 && t<1 ? [t] : [];
  }
  const extrema=polynomialRoots(values.slice(1).map((v,i)=>v-values[i]));
  const stations=[0,...extrema,1], roots=[];
  for (const t of extrema) if (Math.abs(at(t))<epsilon) roots.push(t);
  for (let i=1;i<stations.length;i++) {
    let lo=stations[i-1], hi=stations[i];
    const start=at(lo), end=at(hi);
    if (Math.abs(start)<epsilon || Math.abs(end)<epsilon || (start<0)===(end<0)) continue;
    for (let j=0;j<52;j++) {
      const middle=(lo+hi)/2;
      if ((at(middle)<0)===(start<0)) lo=middle; else hi=middle;
    }
    roots.push((lo+hi)/2);
  }
  return roots.sort((a,b)=>a-b);
}

export function intersectionsOnBezier(points,axis) {
  return polynomialRoots(points.map(p=>p[0]-axis));
}

export function panelSplitAxis(piece) {
  const box=piece && selectionBounds(piece,{kind:'body'});
  return box ? box.x+box.width/2 : 0;
}

export function splitCrossings(piece,axis) {
  if (!piece || !isDrawingClosed(piece) || piece.sketchEditing || piece.sketchRole)
    throw new Error('Valide le contour fermé de la pièce avant de la couper.');
  if (!Number.isFinite(axis)) throw new Error('Indique l’abscisse de coupe en centimètres.');
  const hits=[];
  piece.vertices.forEach((start,edge)=>{
    const [,control,end]=edgeOf(piece,edge);
    const points=[start,...curveControls(control),end];
    if (points.every(p=>Math.abs(p[0]-axis)<epsilon)) throw new Error('L’axe suit un bord du patron. Décale-le pour traverser la pièce.');
    if (Math.abs(start[0]-axis)<epsilon) hits.push({edge,t:0,point:[axis,start[1]]});
    for (const t of intersectionsOnBezier(points,axis)) {
      if (t<epsilon || t>1-epsilon) continue;
      const point=curveAt(start,control,end,t);
      if (Math.hypot(point[0]-start[0],point[1]-start[1])<epsilon || Math.hypot(point[0]-end[0],point[1]-end[1])<epsilon) continue;
      hits.push({edge,t,point:[axis,point[1]]});
    }
  });
  if (hits.length!==2) throw new Error(hits.length>2 ? 'L’axe rencontre plusieurs portions du contour. Déplace-le pour obtenir exactement deux pans.' : 'L’axe doit traverser l’intérieur du patron en deux points distincts.');
  const minEdge=piece.paper ? .000001 : .05;
  if (Math.abs(hits[0].point[1]-hits[1].point[1])<minEdge) throw new Error('Les extrémités de l’ouverture sont trop proches. Décale l’axe.');
  for (const {edge,t,point} of hits) if (t) {
    const [a,,b]=edgeOf(piece,edge);
    if ([a,b].some(p=>Math.hypot(point[0]-p[0],point[1]-p[1])<minEdge)) throw new Error('La coupe créerait un bord trop court. Place l’axe sur le sommet ou éloigne-le légèrement.');
  }
  return hits;
}

export function previewPanelSplit(piece,axis=panelSplitAxis(piece)) {
  const [a,b]=splitCrossings(piece,axis).sort((a,b)=>a.point[1]-b.point[1]);
  const box=selectionBounds(piece,{kind:'body'});
  if (axis<=box.x+epsilon || axis>=box.x+box.width-epsilon) throw new Error('Place l’axe à l’intérieur de la pièce.');
  return {axis,top:a.point,bottom:b.point};
}
