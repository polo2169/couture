import { MathUtils } from "three";

const { clamp, lerp, smoothstep } = MathUtils;

// Register the clavicle and deltoid together between the side neck and the
// acromion. Independent horizontal slices flatten the shoulder cap and pull
// the two sides of the axillary fold apart as the arm length changes.
function fitGirdle(position, rest, source, d, acromion, height, neckBase) {
  const { levels, joints } = source;
  const neck = source.torso.find(row => row.key === "neck");
  const bust = source.torso.find(row => row.key === "upperBust");
  const shoulderX = joints.shoulder[0], neckX = neck.rx;
  const neckScale = d.neck / neck.circumference;
  const armScale = d.biceps / source.arms.at(-1).circumference;
  const targetNeckX = neckX * neckScale;

  for (let i = 0; i < rest.length; i += 3) {
    const x = Math.abs(rest[i]), y = rest[i+1], z = rest[i+2];
    const lateral = smoothstep(x, neckX * .20, neckX * 1.05);
    const upper = 1 - smoothstep(y, levels.neck, levels.neck + .64 * neckX);
    const lower = smoothstep(y, bust.y, lerp(bust.y, height, .78));
    const weight = .85 * lateral * upper * lower;
    if (!weight) continue;

    const along = clamp((x-neckX) / (shoulderX-neckX), 0, 1);
    const scale = lerp(neckScale, armScale, along);
    const fittedX = x < neckX ? x * neckScale
      : lerp(targetNeckX, acromion.x, along) + Math.max(0, x-shoulderX) * armScale;
    const sourceY = lerp(levels.neckBase, height, along);
    const targetY = lerp(neckBase, acromion.y, along);
    // The upper trapezius is behind the measured shoulder seam. Its volume
    // rises towards the nape while the front clavicle follows the seam slope.
    const posterior = 1 - smoothstep(z, bust.cz - 2, bust.cz + 3.5);
    const nape = (1 - smoothstep(x, neckX, shoulderX)) * posterior * armScale * shoulderX * .065;
    position[i] = lerp(position[i], Math.sign(rest[i]) * fittedX, weight);
    position[i+1] = lerp(position[i+1], targetY + (y-sourceY)*scale + nape, weight);
    // At the outer end of the clavicle the deltoid and upper arm share a
    // joint centre. Using the centre of the rib cage here pulls the shoulder
    // backwards and leaves a pit in front of the armhole.
    const sourceZ = lerp(neck.cz, joints.shoulder[2], along);
    position[i+2] = lerp(position[i+2], (z-sourceZ)*scale + lerp(-.48, acromion.z, along), weight);
  }
}

// Relax the displacement on the connected skin, keeping some of the source
// curvature. The two sides of the armpit are close in space but only become
// neighbors at the fold, so no averaging takes place across the open gap.
function relaxFold(geometry, rest, source, scale) {
  const pos = geometry.attributes.position, indices = geometry.index.array;
  const { levels, joints } = source;
  const shoulderX = joints.shoulder[0], biceps = source.arms.at(-1), elbow = source.arms[1];
  const bust = source.torso.find(row => row.key === "chest");
  const vertices = new Map();
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(rest[3*i]), y = rest[3*i+1], z = rest[3*i+2];
    const cap = smoothstep(x, shoulderX*.48, shoulderX*.80)
      * smoothstep(y, elbow.y, biceps.y) * (1-smoothstep(y, levels.shoulder, levels.neckBase));
    // At the front of the armhole the pectoral fold flows into the upper
    // arm. Keep this extra smoothing lateral to the apex of the bust.
    const front = smoothstep(z, bust.cz - bust.rz*.4, bust.cz + bust.rz*.6);
    const fold = front * smoothstep(x, shoulderX*.56, shoulderX*.83)
      * smoothstep(y, levels.waist, levels.underBust) * (1-smoothstep(y, levels.underarm, levels.shoulder));
    const weight = Math.max(cap, fold);
    if (weight > 0) vertices.set(i, {offset: 3*i, weight, fold, neighbors: new Set()});
  }
  for (let j = 0; j < indices.length; j += 3) {
    for (let k = 0; k < 3; k++) {
      const row = vertices.get(indices[j+k]);
      if (row) {
        row.neighbors.add(indices[j+(k+1)%3]);
        row.neighbors.add(indices[j+(k+2)%3]);
      }
    }
  }
  const rows = [...vertices.values()];
  for (const row of rows) {
    const i = row.offset;
    let total = 0;
    row.edges = [...row.neighbors].map(index => {
      const j = index * 3;
      const weight = 1 / Math.max(.01, Math.hypot(rest[i]-rest[j], rest[i+1]-rest[j+1], rest[i+2]-rest[j+2]));
      total += weight;
      return {offset: j, weight};
    });
    row.curvature = [0,0,0];
    for (const edge of row.edges) {
      edge.weight /= total;
      for (let k = 0; k < 3; k++)
        row.curvature[k] += scale * edge.weight * (rest[i+k] - rest[edge.offset+k]);
    }
  }
  const next = new Float32Array(rows.length * 3);
  const position = pos.array;
  for (let pass = 0; pass < 18; pass++) {
    for (let r = 0; r < rows.length; r++) {
      const {offset, weight, fold, edges, curvature} = rows[r];
      for (let k = 0; k < 3; k++) {
        let average = curvature[k] * lerp(.50, .22, fold);
        for (const edge of edges) average += edge.weight * position[edge.offset+k];
        next[3*r+k] = lerp(position[offset+k], average, (pass < 9 ? weight : fold)*.84);
      }
    }
    for (let r = 0; r < rows.length; r++) {
      const offset = rows[r].offset;
      for (let k = 0; k < 3; k++) position[offset+k] = next[3*r+k];
    }
  }
}

// Capture this correction once. Adding it during each tape calibration lets
// the torso and biceps respond independently without repeatedly smoothing them.
export function shoulderDisplacement(geometry, rest, source, d, acromion, height, neckBase) {
  const position = geometry.attributes.position.array;
  const delta = position.slice();
  fitGirdle(position, rest, source, d, acromion, height, neckBase);
  relaxFold(geometry, rest, source, d.height / (source.levels.crown - source.levels.floor));
  for (let i = 0; i < delta.length; i++) delta[i] = position[i] - delta[i];
  return delta;
}
