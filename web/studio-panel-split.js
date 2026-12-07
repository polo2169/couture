import { remapDimensionLinks } from "./studio-dimension-remap.js";
import { measureDrawingEdge } from './custom-drawing-geometry.js';
import { splitPatternEdge, newPieceId } from './studio-drafting.js';
import { remapSketchConstraints } from './studio-sketch-constraints.js';
import { arrange } from './studio-sheet-layout.js';
import { selectionBounds } from './studio-transform.js';
import { panelSplitAxis, previewPanelSplit, splitCrossings } from './studio-panel-intersections.js';
import { edgeFragments, guideSide, positionSide } from './studio-panel-details.js';
import { nativeSplitReference, paperForHalf } from './studio-panel-native.js';
import { nativeLiningSource, registerLiningAxis } from './studio-native-lining.js';

export {panelSplitAxis,previewPanelSplit};

function halfOutline(piece,first,last) {
  const indices=[first];
  while (indices.at(-1)!==last) indices.push((indices.at(-1)+1)%piece.vertices.length);
  const edges=new Map(indices.slice(0,-1).map((old,i)=>[old,i]));
  const vertices=indices.map(i=>piece.vertices[i]);
  const curves=Object.fromEntries([...edges].filter(([old])=>piece.curves?.[old]).map(([old,i])=>[i,piece.curves[old]]));
  return {indices,edges,outline:{vertices,curves,closed:true}};
}

function makeHalf(piece,half,id,side,axis,origin,paper,allowance,overlap,marks) {
  const {indices,edges,outline}=half;
  const details=edgeFragments(piece,edges,side,axis,marks);
  const next={...piece,...outline,id,name:piece.name.slice(0,51)+' · pan '+(side==='left'?'gauche':'droit'),
    sheetOrigin:[origin[0]+(side==='left'?-1:1)*(2+overlap/2),origin[1]]};
  if (overlap) {
    const extend=side==='left'?overlap/2:-overlap/2;
    const parallel=p=>[axis+extend,p[1]];
    next.vertices=[...next.vertices,parallel(next.vertices.at(-1)),parallel(next.vertices[0])];
  }
  const seam=next.vertices.flatMap((_,i)=>measureDrawingEdge(next,i).points.slice(0,-1));
  const area=seam.reduce((sum,[x,y],i)=>{const [u,v]=seam[(i+1)%seam.length];return sum+x*v-y*u;},0)/2;
  if (Math.abs(area)<.25) throw new Error('La coupe créerait un pan de moins de 0,25 cm². Éloigne l’axe du bord.');
  if (next.vertices.length>(paper?512:128)) throw new Error('Le nouveau pan dépasserait la limite de sommets de la pièce.');
  if (piece.finishes) next.finishes=details.finishes.map(f=>{
    if (!overlap || !['hem','topstitch'].includes(f.type)) return f;
    const edges=[...f.edges];
    // A turn-up or row of topstitching continues across the added placket.
    if (f.edges[0]===0) edges.unshift(next.vertices.length-1);
    if (f.edges.at(-1)===outline.vertices.length-2) edges.push(outline.vertices.length-1);
    return {...f,edges};
  });
  if (piece.notches) next.notches=piece.notches.filter(n=>edges.has(n.edge)).map(n=>({...n,edge:edges.get(n.edge)}));
  if (piece.internalLines) next.internalLines=details.lines;
  if (piece.sketchGuides) next.sketchGuides=piece.sketchGuides.filter(g=>guideSide(g,axis)===side);
  if (piece.sketchConstraints) next.sketchConstraints=remapSketchConstraints(piece.sketchConstraints,ref=>{
    if (ref.kind==='edge') return edges.has(ref.index)?[{...ref,index:edges.get(ref.index)}]:[];
    if (ref.kind==='vertex') {const index=indices.indexOf(ref.index);return index>=0?[{...ref,index}]:[];}
    return (details.refs.get(ref.index)??[]).filter(f=>ref.kind!=='internalVertex' || (ref.slot===0?f.first:f.last)).map(f=>({...ref,index:f.index}));
  });
  if (next.finishes?.length>24) throw new Error('La coupe produirait plus de 24 finitions sur un pan. Regroupe les surpiqûres avant de couper.');
  if (paper) Object.assign(next,paperForHalf(paper,next,axis,side,allowance,overlap));
  return {piece:next,internalRefs:details.refs};
}

function realignMount(before,after,mount={},layerOffset=0) {
  const dx=after.x+after.width/2-(before.x+before.width/2), dy=after.y+after.height/2-(before.y+before.height/2);
  const angle=(mount.rotation??0)*Math.PI/180;
  const mx=dx*Math.cos(angle)-dy*Math.sin(angle);
  const my=after.y-before.y+dx*Math.sin(angle)+dy*Math.cos(angle)-dy;
  const shifted=m=>{
    const x=(m.x??0)+mx,y=(m.y??0)+my;
    if (Math.abs(x)>150 || Math.abs(y)>150) throw new Error('Rapproche la pièce du mannequin avant de la couper. Son nouveau placement dépasserait 150 cm.');
    return {...m,x,y,...(layerOffset && {ease:Math.min(30,(m.ease??1)+layerOffset)})};
  };
  return {...shifted(mount),...(mount.flatAt&&{flatAt:shifted(mount.flatAt)})};
}

function transferFabrics(settings,id,left,right) {
  if (!settings.pieceFabrics) return {};
  const fabrics={...settings.pieceFabrics};
  for (const [key,spec] of Object.entries(fabrics)) {
    const [material,cut]=key.split('/');
    if (cut===id) {fabrics[material+'/'+right.id]=spec;continue;}
    if (!cut?.startsWith(id+':')) continue;
    const suffix=cut.slice(id.length);
    const owns=panel=>(panel.finishes??[]).some(f=>suffix.startsWith(':'+f.id+'-'));
    if (owns(right)) fabrics[material+'/'+right.id+suffix]=spec;
    if (!owns(left)) delete fabrics[key];
  }
  return {pieceFabrics:fabrics};
}

function resetCutPlacement(settings,id) {
  const uses=key=>{const cut=key.split('/').at(-1);return cut===id || cut.startsWith(id+':');};
  const clean=plan=>({...plan,moves:Object.fromEntries(Object.entries(plan.moves??{}).filter(([key])=>!uses(key)))});
  return {...(settings.placement&&{placement:clean(settings.placement)}),
    ...(settings.materialPlacements&&{materialPlacements:Object.fromEntries(Object.entries(settings.materialPlacements).map(([k,p])=>[k,clean(p)]))}),
    ...(settings.motifMatches&&{motifMatches:Object.fromEntries(Object.entries(settings.motifMatches).map(([k,m])=>[k,{...m,
      pairs:(m.pairs??[]).filter(p=>!uses(p.reference.id)&&!uses(p.target.id))}]))})};
}

function splitSinglePanel(project,pieceId,options,reference) {
  const {customPieces=[]}=project.settings;
  const original=customPieces.find(p=>p.id===pieceId);
  const {layouts}=arrange(customPieces);
  const {axis=panelSplitAxis(original),origin=layouts.get(pieceId),draft}=options;
  const overlap=options.overlap??0;
  if (!Number.isFinite(overlap) || overlap<0 || (overlap>0 && overlap<.1)) throw new Error('La croisure doit être nulle ou mesurer au moins 0,1 cm.');
  const preview=previewPanelSplit(original,axis);
  if (Math.abs(axis)+overlap/2>250) throw new Error('La croisure dépasse les limites du dessin. Réduis la croisure ou déplace le patron.');
  if (customPieces.length>=24) throw new Error('La coupe dépasserait la limite de 24 pièces.');
  const compiled=draft?.pieces?.find(p=>p.id===pieceId);
  const paper=reference??nativeSplitReference(original,draft);
  const resolved=Symbol('sens de montage');
  const initialSeams=project.settings.customSeams??[];
  const match=(a,b)=>a.pieceId===b.pieceId && a.edge===b.edge;
  let working=project,piece=original;
  // Edge subdivision can fan one relation into several. Track its source so the
  // confirmation can count relations severed by the cut once per original rule.
  const ruleOrigin=Symbol('contrainte d’origine');
  if (original.sketchConstraints?.length) {
    piece={...original,sketchConstraints:original.sketchConstraints.map((rule,i)=>({...rule,[ruleOrigin]:i}))};
    working={...working,settings:{...working.settings,customPieces:customPieces.map(p=>p===original?piece:p)}};
  }
  if (options.sewingDirections?.length) {
    const customSeams=initialSeams.map(s=>{
      const measured=options.sewingDirections.find(v=>match(v.a,s.a)&&match(v.b,s.b) || match(v.a,s.b)&&match(v.b,s.a));
      return measured && s.reverse==null ? {...s,[resolved]:measured.reverse} : s;
    });
    working={...working,settings:{...working.settings,customSeams}};
  }
  // Re-evaluate the outline after each operation. A sewn edge can also split a
  // second edge of this same panel (dart), changing subsequent edge numbers.
  for (let pass=0;pass<2;pass++) {
    const hit=splitCrossings(piece,axis).find(h=>h.t>0);
    if (!hit) break;
    const atEdge=ref=>ref.pieceId===pieceId && ref.edge===hit.edge;
    const seam=working.settings.customSeams?.find(s=>atEdge(s.a)||atEdge(s.b));
    const reverse=seam?.reverse??seam?.[resolved];
    if (seam && typeof reverse!=='boolean') throw new Error('L’axe traverse une couture en sens automatique. Indique son sens dans les propriétés de couture avant de couper.');
    working=splitPatternEdge(working,pieceId,hit.edge,measureDrawingEdge(piece,hit.edge).fraction(hit.t),reverse,(piece.paper?512:128)+4);
    piece=working.settings.customPieces.find(p=>p.id===pieceId);
  }
  const hits=splitCrossings(piece,axis);
  if (hits.some(h=>h.t)) throw new Error('Le contour cousu ne peut pas être divisé sur cet axe.');
  // The cut has an exact user-defined X, including when a Bézier root was
  // found numerically. Both opening edges must share the same endpoints.
  const vertices=[...piece.vertices];
  for(const {edge} of hits) vertices[edge]=[axis,vertices[edge][1]];
  piece={...piece,vertices};
  const sides=[halfOutline(piece,hits[0].edge,hits[1].edge),halfOutline(piece,hits[1].edge,hits[0].edge)]
    .sort((a,b)=>panelSplitAxis(a.outline)-panelSplitAxis(b.outline));
  if (!(panelSplitAxis(sides[0].outline)<axis && panelSplitAxis(sides[1].outline)>axis)) throw new Error('L’axe doit traverser le contour de part en part.');
  const [lhs,rhs]=sides;
  const allowance=original.allowance??working.settings.allowance??1;
  const {piece:left,internalRefs:leftInternal}=makeHalf(piece,lhs,pieceId,'left',axis,origin,paper,allowance,overlap,compiled?.finishMarks);
  const {piece:right,internalRefs:rightInternal}=makeHalf(piece,rhs,newPieceId(),'right',axis,origin,paper,allowance,overlap,compiled?.finishMarks);
  for(const collar of piece.finishes?.filter(f=>f.type==="collar") ?? []) {
    const a=left.finishes.find(f=>f.id===collar.id), b=right.finishes.find(f=>f.id===collar.id);
    if(!a || !b)continue;
    const edges=collar.edges ?? [collar.edge];
    const changes=edges.slice(1).filter((edge,i)=>lhs.edges.has(edge)!==lhs.edges.has(edges[i]));
    if(changes.length!==1)throw new Error("Choisis un axe traversant une seule fois l’encolure du col.");
    // At a button opening each extension carries the collar to the outer
    // edge of its own placket. Zipper fronts meet at the original split.
    for(const [fragment,half,panel] of [[a,lhs,left],[b,rhs,right]]){
      if(!overlap)continue;
      if(fragment.edges[0]===0)fragment.edges.unshift(panel.vertices.length-1);
      if(fragment.edges.at(-1)===half.outline.vertices.length-2)fragment.edges.push(half.outline.vertices.length-1);
    }
    if(collar.backNeck){
      // The uncut collar starts along the last half of the source neckline.
      // Preserve its paper direction, including asymmetric edits and fabrics.
      a.otherFront={pieceId:right.id,edges:b.edges,first:rhs.edges.has(edges.at(-1))};
      right.finishes=right.finishes.filter(f=>f!==b);
    }
  }
  const keptRules=new Set();
  for(const panel of [left,right]) if (panel.sketchConstraints) {
    panel.sketchConstraints=panel.sketchConstraints.map(({[ruleOrigin]:source,...rule})=>{
      keptRules.add(source);
      return rule;
    });
  }
  const releasedConstraints=(original.sketchConstraints?.length??0)-keptRules.size;
  const edgeRef=ref=>ref.pieceId!==pieceId ? ref : lhs.edges.has(ref.edge)
    ? {...ref,edge:lhs.edges.get(ref.edge)} : {...ref,pieceId:right.id,edge:rhs.edges.get(ref.edge)};
  function redirectChain(chain,label) {
    const {edge,...reference}=chain;
    const refs=(chain.edges??[edge]).map(index=>edgeRef({pieceId,edge:index}));
    if (refs.some(ref=>ref.pieceId!==refs[0].pieceId))
      throw new Error('L’axe traverse '+label+'. Déplace l’axe ou retire la finition avant de couper.');
    return {...reference,pieceId:refs[0].pieceId,edges:refs.map(ref=>ref.edge)};
  }
  function updateFinish(f) {
    if (f.backNeck?.pieceId===pieceId) return {...f,backNeck:redirectChain(f.backNeck,'l’encolure dos reliée au col')};
    if (f.otherFront?.pieceId===pieceId) return {...f,otherFront:redirectChain(f.otherFront,'le second devant du col')};
    if (f.target?.pieceId!==pieceId) return f;
    if (f.type==='zipper') return {...f,target:redirectChain(f.target,'le second ruban du zip')};
    const onRight=f.target.holeId
      ? right.finishes?.some(g=>g.id===f.target.holeId)
      : positionSide({...f,...f.target,type:f.type==='button'?'buttonhole':f.type},axis)==='right';
    return {...f,target:{...f.target,pieceId:onRight?right.id:left.id}};
  }
  const settings=working.settings;
  const pieces=settings.customPieces.flatMap(p=>p.id===pieceId?[left,right]:[p.sheetOrigin?p:{...p,sheetOrigin:layouts.get(p.id)}]).map(p=>p.finishes?.some(f=>f.target?.pieceId===pieceId||f.backNeck?.pieceId===pieceId||f.otherFront?.pieceId===pieceId)
    ? {...p,finishes:p.finishes.map(updateFinish)} : p);
  const box=selectionBounds(original), oldMount=settings.customMounts?.[pieceId];
  const mounts={...settings.customMounts,[left.id]:realignMount(box,selectionBounds(left),oldMount),[right.id]:realignMount(box,selectionBounds(right),oldMount,overlap ? .1 : 0)};
  const dimensions=remapDimensionLinks(settings,ref=>{
    if (ref.pieceId!==pieceId) return [ref];
    if (ref.kind==="edge") {
      const dest=edgeRef({pieceId,edge:ref.index});
      return [{...ref,pieceId:dest.pieceId,index:dest.edge}];
    }
    const a=leftInternal.get(ref.index)??[],b=rightInternal.get(ref.index)??[];
    // A trace exactly on the cutting axis is drawn on both halves. Count its
    // length only once, on the half that retains the original piece id.
    const fragments=a.map(f=>({...ref,index:f.index}));
    if (a.length===1 && a[0].first && a[0].last) return fragments;
    return [...fragments,...b.map(f=>({...ref,pieceId:right.id,index:f.index}))];
  });
  const next={...working,settings:{...settings,...dimensions,...transferFabrics(settings,pieceId,left,right),...resetCutPlacement(settings,pieceId),
    customPieces:pieces,customMounts:mounts,customSeams:(settings.customSeams??[]).map(({[resolved]:direction,...s})=>({...s,a:edgeRef(s.a),b:edgeRef(s.b)}))}};
  function opening(p) {
    const edge=p.vertices.length-(overlap?2:1);
    const [top,bottom]=[p.vertices[edge],p.vertices[(edge+1)%p.vertices.length]].sort((a,b)=>a[1]-b[1]);
    return {pieceId:p.id,edge,top,bottom};
  }
  const sewingDirections=(settings.customSeams??[]).flatMap((s,i)=>{
    const reverse=s.reverse??s[resolved];
    return typeof reverse==='boolean'?[{...next.settings.customSeams[i],reverse}]:[];
  });
  return {project:next,...preview,overlap,releasedConstraints,sewingDirections,left:opening(left),right:opening(right)};
}


export function splitStudioPanel(project,pieceId,options={}) {
  const pieces=project.settings.customPieces??[],shell=pieces.find(p=>p.id===pieceId);
  if (nativeLiningSource(shell,pieces)) throw new Error('Pour couper ensemble la pièce et sa doublure, sélectionne la pièce extérieure.');
  const linings=pieces.filter(p=>nativeLiningSource(p,pieces)===pieceId);
  const main=splitSinglePanel(project,pieceId,options);
  if (!linings.length) return main;
  let working=main.project,releasedConstraints=main.releasedConstraints,sewingDirections=main.sewingDirections;
  const attached=new Map(),reports=[];
  for (const lining of linings) {
    const {axis,flipped}=registerLiningAxis(shell,lining,main.axis);
    const host=side=>main[flipped?({left:'right',right:'left'})[side]:side].pieceId;
    const box=selectionBounds(lining);
    // A front facing may cover the whole opening. Its narrower lining then
    // stays in one piece, attached only to the half that actually contains it.
    if (axis<=box.x+1e-7 || axis>=box.x+box.width-1e-7) {
      attached.set(lining.id,host(axis<=box.x+1e-7?'right':'left'));
      reports.push({pieceId:lining.id,axis,split:false});
      continue;
    }
    let split;
    try {
      // The placket belongs to the outer cloth. The lining has its own existing
      // facing outline and keeps an ordinary sewing allowance at the opening.
      split=splitSinglePanel(working,lining.id,{...options,axis,overlap:0,origin:undefined,sewingDirections},nativeSplitReference(lining,options.draft));
    } catch (error) {throw new Error('« '+lining.name+' » : '+error.message);}
    working=split.project;
    sewingDirections=split.sewingDirections;
    releasedConstraints+=split.releasedConstraints;
    attached.set(split.left.pieceId,host('left'));
    attached.set(split.right.pieceId,host('right'));
    reports.push({pieceId:lining.id,axis,split:true,left:split.left,right:split.right});
  }
  const settings=working.settings;
  const customPieces=settings.customPieces.map(p=>attached.has(p.id)?{...p,nativeLiningFor:attached.get(p.id)}:p);
  return {...main,project:{...working,settings:{...settings,customPieces}},linings:reports,releasedConstraints,sewingDirections};
}
