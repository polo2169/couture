// The front and back neckline sit between the two shoulder seams.
export function necklineEdge(panel) {
  const xs=panel.seam.map(p=>p[0]), ys=panel.seam.map(p=>p[1]);
  const left=Math.min(...xs), top=Math.min(...ys), w=Math.max(...xs)-left || 1, h=Math.max(...ys)-top || 1;
  const costs=panel.edgePaths.map((path,i)=>{
    if(panel.fold && i===panel.edgePaths.length-1) return Infinity;
    const [x,y]=path[0], [u,v]=path.at(-1);
    return ((y+v)/2-top)/h + Math.abs((x+u)/2-left-w/2)/w;
  });
  return costs.indexOf(Math.min(...costs));
}

function neighbours(panel,edges){
  const n=panel.edgePaths.length;
  return [(edges[0]+n-1)%n,(edges.at(-1)+1)%n];
}

function connected(panel,settings){
  return (settings.customSeams ?? []).flatMap(({a,b})=>a.pieceId===panel.id ? [{here:a.edge,peer:b}]
    : b.pieceId===panel.id ? [{here:b.edge,peer:a}] : []);
}

function betweenShoulders(panel,a,b){
  const n=panel.edgePaths.length;
  const run=(i,j)=>Array.from({length:(j-i-1+n)%n},(_,k)=>(i+k+1)%n);
  const length=edges=>edges.reduce((sum,i)=>sum+panel.edgeLengths[i],0);
  return [run(a,b),run(b,a)].filter(edges=>edges.length).sort((x,y)=>length(x)-length(y))[0];
}

function upperEdge(panel,edge){
  const ys=panel.seam.map(p=>p[1]), top=Math.min(...ys);
  const path=panel.edgePaths[edge];
  return path && Math.max(path[0][1],path.at(-1)[1]) < top+(Math.max(...ys)-top)*.24;
}

// Two different fronts sewn to the two shoulders of the same back. Unlike
// the sleeve cap or side seam, both ends of a shoulder sit high on each panel.
function splitShoulders(front,back,panels,settings){
  const shoulder=connected(back,settings).filter(({here,peer})=>{
    const piece=panels.find(p=>p.id===peer.pieceId);
    return piece && !piece.fold && upperEdge(back,here) && upperEdge(piece,peer.edge);
  });
  if(shoulder.length!==2 || shoulder[0].here===shoulder[1].here)return null;
  const home=shoulder.find(s=>s.peer.pieceId===front.id);
  const other=shoulder.find(s=>s.peer.pieceId!==front.id);
  return home && other && {home,other};
}

function neckBesideShoulder(panel,edge,settings){
  const seams=connected(panel,settings);
  const score=i=>{
    const p=panel.edgePaths[i];
    return (seams.some(s=>s.here===i) ? 1000 : 0) + Math.max(p[0][1],p.at(-1)[1]);
  };
  return neighbours(panel,[edge]).sort((a,b)=>score(a)-score(b))[0];
}

function halfNeck(panel,shoulder,mateId,settings){
  const first=neckBesideShoulder(panel,shoulder,settings);
  const count=panel.edgePaths.length, direction=(shoulder+1)%count===first ? 1 : -1;
  // A corresponding zipper gives the inner end of a segmented neckline.
  // Walk from the shoulder towards that opening without crossing a seam.
  const owner=(settings.customPieces ?? []).find(p=>(p.id===panel.id || p.id===mateId) &&
    p.finishes?.some(f=>f.type==="zipper" && f.target?.pieceId===(p.id===panel.id ? mateId : panel.id)));
  if(owner){
    const zip=owner.finishes.find(f=>f.type==="zipper" && f.target?.pieceId===(owner.id===panel.id ? mateId : panel.id));
    const tape=owner.id===panel.id ? zip : zip.target;
    const opening=tape.edges ?? [tape.edge], run=[];
    const seams=connected(panel,settings);
    for(let i=first;i!==shoulder;i=(i+direction+count)%count){
      if(opening.includes(i)){
        if(run.length)return direction>0 ? run : run.reverse();
        break;
      }
      if(seams.some(s=>s.here===i))break;
      run.push(i);
    }
  }
  const next=(first+direction+count)%count, opening=(next+direction+count)%count;
  const hasButtons=(settings.customPieces ?? []).some(p=>(p.id===panel.id || p.id===mateId) &&
    p.finishes?.some(f=>f.type==="button" && f.target?.pieceId===(p.id===panel.id ? mateId : panel.id)));
  if(hasButtons){
    // Include the short return over a button placket. Its next edge descends
    // along the opening. The zipper's two abutting edges have no overlap.
    const lip=panel.edgePaths[next], edge=panel.edgePaths[opening];
    const dx=Math.abs(lip[0][0]-lip.at(-1)[0]), dy=Math.abs(lip[0][1]-lip.at(-1)[1]);
    if(dx>2*dy && panel.edgeLengths[next]<panel.edgeLengths[first] && Math.abs(edge[0][1]-edge.at(-1)[1])>2*dx)
      return direction>0 ? [first,next] : [next,first];
  }
  return [first];
}

export function frontNecklineEdges(front,panels,settings){
  const all=[front,...panels];
  // When both shoulders go to the same back the entire free chain
  // between them belongs to the neckline, even on a segmented V neck.
  const shoulders=connected(front,settings).filter(({here,peer})=>{
    const mate=panels.find(p=>p.id===peer.pieceId);
    return mate && upperEdge(front,here) && upperEdge(mate,peer.edge);
  });
  if(shoulders.length===2 && shoulders[0].peer.pieceId===shoulders[1].peer.pieceId){
    const run=betweenShoulders(front,...shoulders.map(s=>s.here));
    if(run?.length && !(front.fold && run.includes(front.edgePaths.length-1)))return run;
  }
  for(const back of panels){
    if(back.fold)continue;
    const split=splitShoulders(front,back,all,settings);
    if(split)return halfNeck(front,split.home.peer.edge,split.other.peer.pieceId,settings);
  }
  return [necklineEdge(front)];
}

export function otherFrontOptions(front,frontEdges,back,backEdges,panels,settings){
  if(!back || !backEdges?.length)return [];
  const frontShoulders=neighbours(front,frontEdges), backShoulders=neighbours(back,backEdges);
  const halves=connected(back,settings).filter(s=>backShoulders.includes(s.here));
  const home=halves.find(s=>s.peer.pieceId===front.id && frontShoulders.includes(s.peer.edge));
  const mate=home && halves.find(s=>s.here!==home.here && s.peer.pieceId!==front.id)?.peer;
  return panels.filter(p=>p.id!==front.id && p.id!==back.id && !p.fold && p.edgePaths?.length).map(panel=>{
    const sewn=mate?.pieceId===panel.id;
    return {panel,edges:sewn ? halfNeck(panel,mate.edge,front.id,settings) : [necklineEdge(panel)],score:sewn ? 1 : 0};
  }).sort((a,b)=>b.score-a.score);
}

export function collarBackOptions(front,frontEdges,panels,settings) {
  if(front.fold || !frontEdges.length)return [];
  const shoulders=neighbours(front,frontEdges), connections=connected(front,settings);
  return panels.filter(p=>p.id!==front.id && !p.fold && p.edgePaths?.length).map(panel=>{
    const matched=shoulders.map(edge=>connections.find(c=>c.here===edge && c.peer.pieceId===panel.id)?.peer.edge);
    const known=matched.every(Number.isInteger) && matched[0]!==matched[1];
    const split=!known && splitShoulders(front,panel,[front,...panels],settings);
    const sewnSplit=split && shoulders.includes(split.home.peer.edge);
    const edges=(known ? betweenShoulders(panel,...matched) : sewnSplit && betweenShoulders(panel,split.home.here,split.other.here)) || [necklineEdge(panel)];
    const mount=settings.customMounts?.[panel.id];
    const isBack=(mount?.face==="back" && (!mount.zone || mount.zone==="torso"))
      || /(?:^|[\s_-])(dos|back)(?:$|[\s_-])/i.test(panel.name+" "+panel.id);
    return {panel,edges,score:(known || sewnSplit ? 4 : 0)+(isBack?2:0)};
  }).sort((a,b)=>b.score-a.score);
}
