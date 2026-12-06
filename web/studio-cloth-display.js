import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Vector3 } from "three";

// Physics constrains the sampled pieces. Their flat triangle interiors can
// still clip a curved shoulder or breast between particles. Refine the display
// mesh in material space, sharing every new vertex along a common edge.
export function clothDisplay(base, collide, subdivisions) {
  const count = base.attributes.position.count;
  let indices = Array.from(base.index.array), vertexCount = count;
  const parents = [];
  // Follow the physical triangle edges across display subdivisions, so a
  // wire overlay describes the solver mesh and stays on the visible surface.
  const seen = new Set();
  let wireIndices = [];
  for (let k=0; k<indices.length; k+=3) for (let j=0; j<3; j++) {
    const a=indices[k+j], b=indices[k+(j+1)%3];
    const key=Math.min(a,b)*count+Math.max(a,b);
    if (!seen.has(key)) { seen.add(key); wireIndices.push(a,b); }
  }
  for (let pass = 0; pass < subdivisions; pass++) {
    const edges = new Map(), next = [], stride = vertexCount;
    function midpoint(a,b) {
      const key = Math.min(a,b)*stride + Math.max(a,b);
      let index = edges.get(key);
      if (index === undefined) {
        index = vertexCount++; edges.set(key,index); parents.push(a,b);
      }
      return index;
    }
    for (let i=0; i<indices.length; i+=3) {
      const a = indices[i], b = indices[i+1], c = indices[i+2];
      const ab = midpoint(a,b), bc = midpoint(b,c), ca = midpoint(c,a);
      next.push(a,ab,ca, ab,b,bc, ca,bc,c, ab,bc,ca);
    }
    const splitWire=[];
    for (let k=0; k<wireIndices.length; k+=2) {
      const a=wireIndices[k], b=wireIndices[k+1], mid=midpoint(a,b);
      splitWire.push(a,mid,mid,b);
    }
    wireIndices=splitWire;
    indices = next;
  }
  const geometry = new BufferGeometry();
  const values = new Float32Array(vertexCount*3);
  const position = new BufferAttribute(values,3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",position);
  geometry.setIndex(indices);
  const sourceUV = base.getAttribute("uv");
  if (sourceUV) {
    const uv = new Float32Array(vertexCount*2);
    uv.set(sourceUV.array);
    for (let k=0; k<parents.length; k+=2) {
      const a = parents[k]*2, b = parents[k+1]*2, dest = count*2+k;
      uv[dest] = (uv[a]+uv[b])*.5; uv[dest+1] = (uv[a+1]+uv[b+1])*.5;
    }
    geometry.setAttribute("uv", new BufferAttribute(uv,2));
  }
  const p = new Vector3(), n = new Vector3();
  const smoothNormals = new Float32Array(vertexCount*3);
  function update() {
    values.set(base.attributes.position.array);
    if (!base.getAttribute("normal")) base.computeVertexNormals();
    smoothNormals.set(base.attributes.normal.array);
    for (let k=0; k<parents.length; k+=2) {
      const a = 3*parents[k], b = 3*parents[k+1], dest = 3*(count+k/2);
      p.set((values[a]+values[b])*.5,(values[a+1]+values[b+1])*.5,(values[a+2]+values[b+2])*.5);
      collide(p).toArray(values,dest);
      n.set(smoothNormals[a]+smoothNormals[b], smoothNormals[a+1]+smoothNormals[b+1],
        smoothNormals[a+2]+smoothNormals[b+2]).normalize().toArray(smoothNormals,dest);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    // On a planar parent triangle, the new midpoints would all inherit its
    // single face normal. Keep the cloth's smooth shading across that boundary
    // while retaining some curvature from the extra skin contact points.
    const normal = geometry.getAttribute("normal");
    for (let i=0; i<vertexCount; i++) {
      n.fromBufferAttribute(normal,i); p.fromArray(smoothNormals,i*3);
      if (p.dot(n)<0) continue;
      n.lerp(p,.8).normalize(); normal.setXYZ(i,n.x,n.y,n.z);
    }
    normal.needsUpdate = true;
    geometry.computeBoundingSphere();
  }
  update();
  function interpolateScalar(baseValues, output) {
    output.set(baseValues);
    for (let k=0; k<parents.length; k+=2)
      output[count+k/2] = .5*(output[parents[k]]+output[parents[k+1]]);
  }
  return {geometry,update,wireIndices,interpolateScalar};
}
