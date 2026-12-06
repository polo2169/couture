import { Vector3 } from "three";
import { clamp, ellipse, TAU } from "./garment-scene-geometry.js";

// Joint centres in centimetres, on the positive-X side, with the waist at
// y = 0. The arm is measured along the two segments, including the slight
// abduction and forward bend at the elbow.
export function armLandmarks(d) {
  const length = d.armLength;
  const upper = clamp(d.shoulderToElbow ?? length * .56, .5, length - .5);
  const lower = length - upper;
  const neckToWaist = d.neckBase ?? d.hpsToWaistBack ?? d.top * .9;
  const shoulderX = d.shoulder / 2;
  const neckX = d.neck * 1.18 / TAU;
  const drop = Math.max(0, shoulderX - neckX) * Math.tan((d.shoulderSlope ?? 13) * Math.PI / 180);
  const shoulder = new Vector3(shoulderX, neckToWaist - drop, -.5);
  const [waistX] = ellipse(d.waist, 1.4);
  const [hipX] = ellipse(d.hip, 1.48);
  // Give broad waists and hips room while keeping the arms near the sides.
  const biceps = d.biceps ?? d.chest * .30;
  const wristGirth = d.wrist ?? d.neck * .45;
  const elbowDx = clamp(waistX + biceps / TAU * .8 - shoulderX, upper * .24, upper * .68);
  const wristDx = clamp(hipX + wristGirth / TAU * 1.4 - shoulderX - elbowDx, lower * .24, lower * .68);
  function extend(joint, distance, dx, dz) {
    const down = Math.sqrt(distance * distance - dx * dx - dz * dz);
    return new Vector3(joint.x + dx, joint.y - down, joint.z + dz);
  }
  const elbow = extend(shoulder, upper, elbowDx, -upper * .07);
  const wrist = extend(elbow, lower, wristDx, lower * .23);
  return {shoulder, elbow, wrist};
}
