import { isDrawingClosed, mapCurveControl, mapSketchExtras } from "./custom-drawing-geometry.js";
import { copySketch, pasteSketch } from "./studio-clipboard-model.js";
import { transformFinishes } from "./studio-finish-edit.js";
import { appendMarks } from "./studio-sketch-modify-offset.js";
import { selectionTrace } from "./studio-trace-tools.js";
import { selectionBounds } from "./studio-transform.js";

const centerOf=box=>[box.x+box.width/2,box.y+box.height/2];
const round=n=>Math.round(n*1e5)/1e5;
const normalizedAngle=a=>((a+540)%360+360)%360-180;
const validPoint=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite);

function rotation(center,angle) {
  const radians=angle*Math.PI/180, c=Math.cos(radians), s=Math.sin(radians);
  return ([x,y])=>[round(center[0]+c*(x-center[0])-s*(y-center[1])),round(center[1]+s*(x-center[0])+c*(y-center[1]))];
}

function patternStations(operation,opts,available,anchor) {
  if (operation==="rectangular-pattern") {
    const {columns,rows,dx,dy}=opts;
    if (![columns,rows].every(n=>Number.isSafeInteger(n) && n>=1) || columns*rows<2)
      throw new Error("Indique un nombre entier de colonnes et de lignes, avec au moins deux occurrences.");
    if (columns*rows-1>available) throw new Error("Le nombre d’occurrences dépasse la capacité du dessin.");
    if (![dx,dy].every(Number.isFinite) || columns>1 && !dx || rows>1 && !dy)
      throw new Error("Indique un espacement non nul dans chaque direction répétée.");
    return Array.from({length:columns*rows-1},(_,i)=>({angle:0,
      delta:[((i+1)%columns)*dx,Math.floor((i+1)/columns)*dy]}));
  }
  const {count,angle,center,rotate=true}=opts;
  if (!Number.isSafeInteger(count) || count<2 || count-1>available)
    throw new Error("Choisis un nombre d’occurrences entre 2 et "+(available+1)+".");
  if (!validPoint(center) || !Number.isFinite(angle) || angle===0 || Math.abs(angle)>360)
    throw new Error("Saisis le centre et un angle non nul compris entre −360° et 360°.");
  if (!rotate && Math.hypot(anchor[0]-center[0],anchor[1]-center[1])<.00001)
    throw new Error("Éloigne le centre de rotation de la sélection pour espacer les copies.");
  const step=angle/(Math.abs(angle)===360 ? count : count-1);
  return Array.from({length:count-1},(_,i)=>{
    const turn=(i+1)*step, pivot=rotation(center,turn)(anchor);
    return {angle:rotate ? turn : 0,delta:pivot.map((v,k)=>v-anchor[k])};
  });
}

function mapMark(mark,map,turn) {
  if (Array.isArray(mark)) return mark.map(map);
  return {...mark,center:map(mark.center),...(mark.type==="ellipse" && turn && {angle:normalizedAngle((mark.angle ?? 0)+turn)})};
}

function rotatePiece(source,center,angle) {
  if (!angle) return source;
  if (source.paper?.fold && Math.abs(angle%180)>.00001)
    throw new Error("Le bord au pli doit rester vertical. Désactive la rotation des copies pour ce réseau.");
  const map=rotation(center,angle), list=points=>points.map(map);
  const next={...source,...mapSketchExtras(source,map),vertices:list(source.vertices)};
  if (source.curves) next.curves=Object.fromEntries(Object.entries(source.curves).map(([i,c])=>[i,mapCurveControl(c,map)]));
  if (source.internalLines) next.internalLines=source.internalLines.map(m=>mapMark(m,map,angle));
  if (source.finishes) next.finishes=transformFinishes(source.finishes,map).map(f=>
    f.target?.pieceId===source.id ? {...f,target:transformFinishes([f.target],map)[0]} : f);
  if (source.paper) {
    const paper=source.paper;
    next.paper={...paper,vertices:list(paper.vertices),points:list(paper.points),grain:list(paper.grain),
      marks:paper.marks.map(m=>({...m,points:list(m.points),...(m.guides && {guides:m.guides.map(g=>({...g,points:list(g.points)}))})}))};
  }
  function rotateRules(rules) {
    return rules.map(rule=>{
      if(!["horizontal","vertical"].includes(rule.type))return rule;
      if(Math.abs(angle/90-Math.round(angle/90))>1e-7)
        throw new Error("La rotation changerait une contrainte horizontale ou verticale. Désactive la rotation des copies ou choisis un multiple de 90°.");
      return Math.round(angle/90)%2 ? {...rule,type:rule.type==="horizontal" ? "vertical" : "horizontal"} : rule;
    });
  }
  if(source.sketchConstraints)next.sketchConstraints=rotateRules(source.sketchConstraints);
  if(source.sketchRelations)next.sketchRelations=rotateRules(source.sketchRelations);
  if(next.sketchStrokes)next.sketchStrokes=next.sketchStrokes.map(s=>s.sketchConstraints ? {...s,sketchConstraints:rotateRules(s.sketchConstraints)} : s);
  return next;
}

export function repeatSketch(project,piece,part,operation,options,layouts,fabricOf) {
  const trace=part.kind==="body" ? null : selectionTrace(piece,part);
  if (part.kind!=="body" && !trace) throw new Error("Sélectionne la pièce, le bord ou le tracé à répéter.");
  const internal=trace && (part.kind==="internal" || isDrawingClosed(piece));
  const available=internal ? 96-(piece.internalLines?.length ?? 0)-(piece.notches?.length ?? 0)
    : 24-project.settings.customPieces.length;
  const bounds=selectionBounds(piece,part);
  if (!bounds) throw new Error("Sélectionne un contour ou un tracé comportant des points.");
  const center=centerOf(bounds), stations=patternStations(operation,options ?? {},available,center);
  if (internal) return appendMarks(project,piece,stations.map(({angle,delta})=>{
    const rotate=rotation(center,angle);
    return mapMark(trace,p=>rotate(p).map((v,k)=>round(v+delta[k])),angle);
  }));
  const origin=layouts?.get(piece.id) ?? piece.sheetOrigin ?? [0,0];
  const src=trace ? {id:piece.id,name:"Tracé",closed:false,vertices:[trace[0],trace.at(-1)],
    ...(piece.sketchRole && {sketchRole:piece.sketchRole}),
    ...(trace.length>2 && {curves:{0:trace.length===3 ? trace[1] : trace.slice(1,-1)}})} : piece;
  const data=trace ? {kind:"pieces",items:[{piece:src,origin}],seams:[]}
    : copySketch(project,{id:piece.id,kind:"body"},null,layouts,fabricOf);
  let next=project;
  const ids=[];
  for (const {angle,delta} of stations) {
    const rotated=rotatePiece(src,center,angle);
    const payload={...data,items:[{...data.items[0],piece:{...data.items[0].piece,...rotated}}]};
    const boxCenter=centerOf(selectionBounds(rotated));
    const at=boxCenter.map((v,k)=>v+origin[k]+delta[k]);
    const result=pasteSketch(next,payload,null,layouts,at,fabricOf);
    next=result.project;
    ids.push(...result.pieceIds);
  }
  const pieceId=ids.at(-1);
  return {project:next,pieceId,selection:{id:pieceId,kind:"body"},pieceIds:ids};
}
