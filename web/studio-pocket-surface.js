// Subdivide the display between solver particles. Contact is evaluated on
// the support at the new material coordinates, including between stitches.
export function refinePocket(points,faces,targetSpacing) {
  const paper=points.slice(), parents=[];
  let indices=faces;
  for(let pass=0;pass<3;pass++) {
    let longest=0;
    for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++)
      longest=Math.max(longest,paper[indices[i+k]].distanceToSquared(paper[indices[i+(k+1)%3]]));
    if(longest<=targetSpacing*targetSpacing)break;
    const stride=paper.length, existing=new Map(), next=[];
    function midpoint(a,b) {
      const key=Math.min(a,b)*stride+Math.max(a,b);
      if(existing.has(key))return existing.get(key);
      const index=paper.length;
      existing.set(key,index);paper.push(paper[a].clone().lerp(paper[b],.5));parents.push([a,b]);
      return index;
    }
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i],b=indices[i+1],c=indices[i+2];
      const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
      next.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);
    }
    indices=next;
  }
  return {paper,indices,parents};
}
