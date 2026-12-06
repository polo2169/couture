import { measureDrawingEdge } from './custom-drawing-geometry.js';

// Clip a native cutline independently of the sewing line. Its existing variable
// seam allowances and the new allowance on the opening meet at their true intersection.
function clipPolyline(points,axis,left,closed) {
  const inside=p=>left ? p[0]<=axis : p[0]>=axis;
  const runs=[];
  let run=[];
  const input=closed ? [...points,points[0]] : points;
  if (inside(input[0])) run.push(input[0]);
  for (let i=1;i<input.length;i++) {
    const a=input[i-1],b=input[i];
    if (inside(a)!==inside(b)) {
      const p=[axis,a[1]+(b[1]-a[1])*(axis-a[0])/(b[0]-a[0])];
      if (!run.length || Math.hypot(run.at(-1)[0]-p[0],run.at(-1)[1]-p[1])>1e-8) run.push(p);
      if (inside(a)) {runs.push(run);run=[];}
    }
    if (inside(b) && (!run.length || Math.hypot(run.at(-1)[0]-b[0],run.at(-1)[1]-b[1])>1e-8)) run.push(b);
  }
  if (run.length) runs.push(run);
  if (closed && inside(points[0])) {
    if (runs.length===1) runs[0].pop();
    else runs[0]=[...runs.pop().slice(0,-1),...runs[0]];
  }
  return runs;
}

export function nativeSplitReference(source,draft) {
  if (!source.paper) return null;
  if (source.paper.fold) throw new Error('Déplie d’abord le demi-patron avec « Déplier le gabarit » pour obtenir la pièce entière.');
  const paper=source.paper;
  const fixed=!Object.keys(source.curves??{}).length && source.vertices.length===paper.vertices.length &&
    source.vertices.every((p,i)=>p.every((n,d)=>n===paper.vertices[i][d]) && (source.paperPositions?.[i]??i)===i);
  if (fixed) return paper;
  const compiled=draft?.pieces?.find(p=>p.id===source.id);
  if (!compiled) throw new Error('Actualise le patron de référence avant de le couper.');
  if (source.finishes?.some(f=>f.type==='hem')) throw new Error('Retire temporairement l’ourlet sur ce gabarit retouché avant de le couper.');
  return {...paper,points:compiled.points,marks:compiled.marks.slice(0,paper.marks.length),grain:compiled.grain};
}

export function paperForHalf(paper,panel,axis,side,allowance,overlap) {
  const left=side==='left';
  const cut=clipPolyline(paper.points,axis+(left?allowance:-allowance),left,true);
  if (cut.length!==1 || cut[0].length<3) throw new Error('La coupe traverserait plusieurs parties du gabarit de coupe. Déplace l’axe.');
  if (overlap) {
    const cutoff=axis+(left?allowance:-allowance), dx=(left?1:-1)*overlap/2;
    cut[0]=cut[0].map(p=>Math.abs(p[0]-cutoff)<1e-8?[p[0]+dx,p[1]]:p);
  }
  const marks=[];
  for (const mark of paper.marks) {
    const points=[...mark.points,...(mark.guides??[]).flatMap(g=>g.points)];
    const xs=points.map(p=>p[0]);
    if (left ? Math.min(...xs)>=axis && Math.max(...xs)>axis : Math.max(...xs)<=axis && Math.min(...xs)<axis) continue;
    if (Math.min(...xs)>=axis || Math.max(...xs)<=axis) {marks.push(mark);continue;}
    if (mark.guides || ['dart','pleat'].includes(mark.type)) throw new Error('L’axe traverse le repère « '+mark.label+' ». Déplace l’axe pour conserver son montage.');
    for (const path of clipPolyline(mark.points,axis,left,false)) if (path.length>1) marks.push({...mark,points:path});
  }
  const vertices=[],positions=[];
  for (let edge=0;edge<panel.vertices.length;edge++) {
    positions.push(vertices.length);
    vertices.push(...measureDrawingEdge(panel,edge).points.slice(0,-1));
  }
  if (vertices.length>512) throw new Error('Le nouveau gabarit dépasserait 512 sommets de référence. Simplifie son contour avant de couper.');
  const xs=vertices.map(p=>p[0]);
  const cx=(Math.min(...xs)+Math.max(...xs))/2;
  // Place the grain line inside each half, parallel to the catalogue grain.
  const ys=[];
  for (let i=0;i<vertices.length;i++) {
    const a=vertices[i],b=vertices[(i+1)%vertices.length];
    if ((a[0]>cx)!==(b[0]>cx)) ys.push(a[1]+(b[1]-a[1])*(cx-a[0])/(b[0]-a[0]));
  }
  ys.sort((a,b)=>a-b);
  let cy=ys[0],span=0;
  for (let i=1;i<ys.length;i+=2) if (ys[i]-ys[i-1]>span) {span=ys[i]-ys[i-1];cy=(ys[i]+ys[i-1])/2;}
  if (!span) throw new Error('Le nouveau pan est trop étroit pour y placer le droit-fil.');
  const [a,b]=paper.grain, dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  // The nearest boundary in each grain direction bounds the usable length.
  const ux=dx/length,uy=dy/length, hits=[];
  for(let i=0;i<vertices.length;i++) {
    const p=vertices[i],q=vertices[(i+1)%vertices.length],vx=q[0]-p[0],vy=q[1]-p[1],det=ux*vy-uy*vx;
    if(Math.abs(det)<1e-10)continue;
    const rx=p[0]-cx,ry=p[1]-cy,t=(rx*vy-ry*vx)/det,u=(rx*uy-ry*ux)/det;
    if(u>=0 && u<=1)hits.push(t);
  }
  const reach=.65*Math.min(length/2,...hits.map(Math.abs));
  const grain=[-reach,reach].map(t=>[cx+ux*t,cy+uy*t]);
  return {paper:{...paper,vertices,points:cut[0],marks,grain},paperPositions:positions};
}
