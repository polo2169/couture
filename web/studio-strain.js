// Largest principal extension of each simulated triangle relative to its flat
// paper triangle. Rigid transforms, rotations of the grain and folds along
// triangle edges preserve the result. Negative extension is shown as zero.
export function paperStretch(geometry, paperCmPerUV = 12) {
  const {uv, position} = geometry.attributes;
  const index = geometry.index.array;
  const rest = new Float64Array(index.length / 3 * 4);
  const weights = new Float64Array(uv.count);
  const extension = new Float32Array(uv.count);
  for (let k = 0; k < index.length; k += 3) {
    const a = index[k], b = index[k+1], c = index[k+2];
    const ux = (uv.getX(b)-uv.getX(a))*paperCmPerUV, uy = (uv.getY(b)-uv.getY(a))*paperCmPerUV;
    const vx = (uv.getX(c)-uv.getX(a))*paperCmPerUV, vy = (uv.getY(c)-uv.getY(a))*paperCmPerUV;
    const area = Math.abs(ux*vy-uy*vx);
    if (area < 1e-8) continue;
    const dest = k/3*4;
    rest[dest] = (vx*vx+vy*vy)/(area*area);
    rest[dest+1] = (ux*vx+uy*vy)/(area*area);
    rest[dest+2] = (ux*ux+uy*uy)/(area*area);
    rest[dest+3] = area;
    weights[a] += area; weights[b] += area; weights[c] += area;
  }
  function update() {
    extension.fill(0);
    for (let k = 0; k < index.length; k += 3) {
      const start = k/3*4, area = rest[start+3];
      if (!area) continue;
      const a = index[k], b = index[k+1], c = index[k+2];
      const ux = position.getX(b)-position.getX(a), uy = position.getY(b)-position.getY(a), uz = position.getZ(b)-position.getZ(a);
      const vx = position.getX(c)-position.getX(a), vy = position.getY(c)-position.getY(a), vz = position.getZ(c)-position.getZ(a);
      const uu = ux*ux + uy*uy + uz*uz, vv = vx*vx + vy*vy + vz*vz, uv = ux*vx + uy*vy + uz*vz;
      // Eigenvalues of the deformed Gram matrix relative to the paper metric
      // are the squares of its principal stretch ratios.
      const trace = rest[start]*uu - 2*rest[start+1]*uv + rest[start+2]*vv;
      const det = Math.max(0, (uu*vv-uv*uv)/(area*area));
      const largest = (trace + Math.sqrt(Math.max(0, trace*trace-4*det)))/2;
      const weighted = Math.max(0, Math.sqrt(largest)-1)*area;
      extension[a] += weighted; extension[b] += weighted; extension[c] += weighted;
    }
    for (let i=0; i<extension.length; i++) if (weights[i]) extension[i] /= weights[i];
    return extension;
  }
  return {update};
}

export const strainStops = [
  [0, "#467eab"], [.05, "#59aca0"], [.10, "#e1c45a"], [.20, "#c8523b"],
];
