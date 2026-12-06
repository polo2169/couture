import { Quaternion, Vector3 } from "three";

// Shape matching for a temporarily strengthened pattern piece. Find the
// rigid motion closest to its current particles, then softly resist the
// remaining deformation. There are no pins or world-space target points.
export function stiffenedPanel(values,from,to) {
  const count = (to-from)/3;
  const reference = new Float64Array(to-from);
  const center = new Vector3(), point = new Vector3(), initial = new Vector3();
  for (let i=from;i<to;i+=3) center.add(point.fromArray(values,i));
  center.divideScalar(count);
  for (let i=from;i<to;i+=3) point.fromArray(values,i).sub(center).toArray(reference,i-from);
  const covariance = [new Vector3(),new Vector3(),new Vector3()];
  const axes = [new Vector3(),new Vector3(),new Vector3()];
  const rotation = new Quaternion(), delta = new Quaternion();
  const omega = new Vector3(), spin = new Vector3();
  function constrain(positions) {
    center.set(0,0,0);
    for (let i=from;i<to;i+=3) center.add(point.fromArray(positions,i));
    center.divideScalar(count);
    for (const column of covariance) column.set(0,0,0);
    for (let i=from;i<to;i+=3) {
      point.fromArray(positions,i).sub(center);
      for (let k=0;k<3;k++) covariance[k].addScaledVector(point,reference[i-from+k]);
    }
    // Polar rotation via the angular residual, warm-started at the previous
    // substep so even a piece seen edge-on keeps a continuous orientation.
    for (let iteration=0;iteration<3;iteration++) {
      axes[0].set(1,0,0).applyQuaternion(rotation);
      axes[1].set(0,1,0).applyQuaternion(rotation);
      axes[2].set(0,0,1).applyQuaternion(rotation);
      omega.set(0,0,0);
      let trace=0;
      for (let k=0;k<3;k++) {
        trace+=axes[k].dot(covariance[k]);
        omega.add(spin.crossVectors(axes[k],covariance[k]));
      }
      omega.divideScalar(Math.abs(trace)+1e-8);
      const angle=omega.length();
      if (angle<1e-6) break;
      rotation.premultiply(delta.setFromAxisAngle(omega.divideScalar(angle),angle)).normalize();
    }
    for (let i=from;i<to;i+=3) {
      initial.fromArray(reference,i-from).applyQuaternion(rotation).add(center);
      point.fromArray(positions,i).lerp(initial,.42).toArray(positions,i);
    }
  }
  return {constrain,reset:()=>rotation.identity()};
}
