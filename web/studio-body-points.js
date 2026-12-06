import { MathUtils, Vector3 } from "three";
import { mannequinLegLevels } from "./mannequin-measurements.js";
import { armLandmarks } from "./mannequin-pose.js";

const tau = Math.PI * 2;
const faceLabel = {front:"devant", back:"dos", left:"profil gauche", right:"profil droit"};

// Rows are horizontal intersections of the fitted skin, in centimetres. Their
// historical left/right keys refer to the sign of X, opposite anatomical left.
export function arrangementPoints(charts, d, body) {
  const points = [];
  function row(id, name, height, zone, chart, angles) {
    const y = Math.round(height), section = charts.get(chart)?.get(y);
    if (!section) return;
    for (const [degrees, face, suffix] of angles) {
      const angle = degrees*Math.PI/180;
      const index = MathUtils.euclideanModulo(Math.round(degrees/360*section.skin.length), section.skin.length);
      const radius = section.skin[index];
      if (!(radius > 0)) continue;
      const normal = new Vector3(Math.sin(angle), 0, Math.cos(angle));
      const position = new Vector3(section.x,y,section.z).addScaledVector(normal,radius);
      points.push({id:id+"-"+degrees, label:[name,suffix,faceLabel[face]].filter(Boolean).join(" · "), face, zone, position, normal});
    }
  }
  const {crotch,knee,ankle} = mannequinLegLevels(d);
  const {shoulder,elbow,wrist} = armLandmarks(d);
  const bust = body.sections.find(r=>r.key==="chest").y;
  const torsoAngles = [[-35,"front","à droite"],[0,"front"],[35,"front","à gauche"],
    [90,"left"],[145,"back","à gauche"],[180,"back"],[215,"back","à droite"],[270,"right"]];
  for (const [key,label,height] of [
    ["upper","Haut du buste",MathUtils.lerp(bust,body.neckBase,.65)],["bust","Poitrine",bust],
    ["ribs","Cage thoracique",bust/2],["waist","Taille",0],["hips","Bassin",-d.hipDepth],
  ]) row(key,label,height,"torso","trunk",torsoAngles);
  for (const left of [true,false]) {
    const side = left ? "left" : "right", chart = left ? "right" : "left";
    const angles = [[0,"front"],[left ? 90 : 270,side],[180,"back"]];
    const adjective = left ? "gauche" : "droit";
    for (const [key,name,height] of [
      ["arm","Bras",MathUtils.lerp(shoulder.y,elbow.y,.34)],["elbow","Coude",elbow.y],
      ["forearm","Avant-bras",MathUtils.lerp(elbow.y,wrist.y,.53)],["wrist","Poignet",wrist.y],
    ]) row(side+key,name+" "+adjective,height,side+"Arm",chart+"Arm",angles);
    for (const [key,name,height] of [
      ["thigh",left ? "Cuisse gauche" : "Cuisse droite",MathUtils.lerp(crotch,knee,.28)],
      ["knee","Genou "+adjective,knee],["calf","Mollet "+adjective,MathUtils.lerp(knee,ankle,.5)],
      ["ankle",left ? "Cheville gauche" : "Cheville droite",ankle],
    ]) row(side+key,name,height,side+"Leg",chart+"Leg",angles);
  }
  return points;
}

// Check occlusion against the same skin sections while the camera orbits.
// Fabric is deliberately transparent to placement targets.
export function pointFacesCamera(point, towardCamera, charts, fork, bounds) {
  if (point.normal.dot(towardCamera)<.14) return false;
  const probe = point.position.clone();
  const step = towardCamera.clone().multiplyScalar(1.7);
  for (probe.add(step); bounds.containsPoint(probe); probe.add(step)) {
    const y = Math.round(probe.y), side = probe.x<0 ? "left" : "right";
    for (const key of [side+"Arm",probe.y<fork ? side+"Leg" : "trunk"]) {
      const row = charts.get(key)?.get(y);
      if (!row) continue;
      const dx=probe.x-row.x, dz=probe.z-row.z;
      const angle=Math.atan2(dx,dz)/tau;
      const i=MathUtils.euclideanModulo(Math.round(angle*row.skin.length),row.skin.length);
      if (Math.hypot(dx,dz)+.7 < row.skin[i]) return false;
    }
  }
  return true;
}
