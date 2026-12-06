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

export function collarBackOptions(front,frontEdges,panels,settings) {
  if(front.fold || !frontEdges.length)return [];
  const n=front.edgePaths.length;
  const shoulders=[(frontEdges[0]+n-1)%n,(frontEdges.at(-1)+1)%n];
  const connections=(settings.customSeams ?? []).flatMap(({a,b})=>
    a.pieceId===front.id && shoulders.includes(a.edge) ? [{front:a.edge,back:b}] :
    b.pieceId===front.id && shoulders.includes(b.edge) ? [{front:b.edge,back:a}] : []);
  return panels.filter(p=>p.id!==front.id && !p.fold && p.edgePaths?.length).map(panel=>{
    const matched=shoulders.map(edge=>connections.find(c=>c.front===edge && c.back.pieceId===panel.id)?.back.edge);
    const known=matched.every(Number.isInteger) && matched[0]!==matched[1];
    let edges=[necklineEdge(panel)];
    if(known){
      const count=panel.edgePaths.length;
      const between=(a,b)=>Array.from({length:(b-a-1+count)%count},(_,i)=>(a+i+1)%count);
      const paths=[between(matched[0],matched[1]),between(matched[1],matched[0])].filter(run=>run.length);
      const length=run=>run.reduce((sum,i)=>sum+panel.edgeLengths[i],0);
      if(paths.length) edges=paths.sort((a,b)=>length(a)-length(b))[0];
    }
    const mount=settings.customMounts?.[panel.id];
    const isBack=(mount?.face==="back" && (!mount.zone || mount.zone==="torso"))
      || /(?:^|[\s_-])(dos|back)(?:$|[\s_-])/i.test(panel.name+" "+panel.id);
    return {panel,edges,score:(known?4:0)+(isBack?2:0)};
  }).sort((a,b)=>b.score-a.score);
}
