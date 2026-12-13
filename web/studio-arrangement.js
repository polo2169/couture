import { Vector3 } from "three";
import { arcRows, DEFAULT_MOUNT, rotatePanel } from "./custom-surface.js";
import { armLandmarks } from "./mannequin-pose.js";
import { legArrangement } from "./studio-leg-arrangement.js";

const faceAngles = {front: 0, back: Math.PI, left: Math.PI/2, right: -Math.PI/2};
const tau = 2 * Math.PI;

// On each cylinder, the paper grain runs along the axis and its horizontal
// centimetres travel around the circumference. The arm axes follow the same
// acromion and elbow used to fit the visible mannequin to its measurements.
export function createPanelArrangement(piece, rawMount, d, body, getLegGuides) {
  const mount = {...DEFAULT_MOUNT,...rawMount};
  const reference=mount.flatAt ? {...mount,...mount.flatAt} : mount;
  const leg = mount.zone==="leftLeg" || mount.zone==="rightLeg";
  let placement = leg ? legArrangement(piece,reference,d,body,getLegGuides) : wrappedArrangement(piece,reference,d,body);
  if(mount.flatAt) placement=flatArrangement(piece,placement,mount);
  const at=rotatePanel(placement.at,piece.seam,mount.rotation);
  if(!Number.isFinite(mount.surfaceDepth))return {...placement,at};
  const angle=faceAngles[mount.face] ?? 0;
  const offset=new Vector3(Math.sin(angle)*mount.surfaceDepth,0,Math.cos(angle)*mount.surfaceDepth);
  return {...placement,registered:true,at:p=>at(p).add(offset)};
}

// Unroll the selected panel about its material centre onto the tangent plane.
// Keep that plane fixed as the user translates the paper away from the avatar.
function flatArrangement(piece,chart,mount) {
  const xs=piece.seam.map(p=>p[0]),ys=piece.seam.map(p=>p[1]);
  const x=(Math.min(...xs)+Math.max(...xs))/2, y=(Math.min(...ys)+Math.max(...ys))/2;
  const origin=chart.at({x,y});
  const across=chart.at({x:x+.1,y}).sub(origin).normalize();
  const down=chart.at({x,y:y+.1}).sub(origin).projectOnPlane(across).normalize();
  const radial=down.clone().cross(across).normalize();
  if(radial.dot(chart.radial)<0) radial.negate();
  origin.addScaledVector(across,mount.x-mount.flatAt.x).addScaledVector(down,mount.y-mount.flatAt.y)
    .addScaledVector(radial,mount.ease-mount.flatAt.ease);
  return {across,down,radial,at:p=>origin.clone().addScaledVector(across,p.x-x).addScaledVector(down,p.y-y)};
}

function wrappedArrangement(piece,mount,d,body) {
  const direction = faceAngles[mount.face] ?? 0;
  const xs = piece.seam.map(p => p[0]), ys = piece.seam.map(p => p[1]);
  const center = (Math.min(...xs)+Math.max(...xs))/2, top = Math.min(...ys);
  const height = Math.max(...ys)-top;
  const limb = mount.zone === "leftArm" || mount.zone === "rightArm";
  let origin, radius, down, elbowDistance, forearmBend, side = new Vector3(1,0,0), forward = new Vector3(0,0,1);
  if (limb) {
    const {shoulder,elbow,wrist} = armLandmarks(d);
    const sign = mount.zone === "leftArm" ? 1 : -1;
    shoulder.x *= sign; elbow.x *= sign; wrist.x *= sign;
    down = elbow.clone().sub(shoulder).normalize();
    elbowDistance = shoulder.distanceTo(elbow)-d.biceps*.03;
    forearmBend = wrist.sub(elbow).normalize().sub(down);
    side = down.clone().cross(forward).negate().normalize();
    forward = side.clone().cross(down).negate().normalize();
    radius = d.biceps/tau + 2.3;
    origin = shoulder.addScaledVector(down,d.biceps*.03);
  } else {
    down = new Vector3(0,-1,0);
    const levels = {shoulder:body.neckBase+d.height*.03, chest:body.sections.find(r=>r.key==="chest").y,
      waist:0, hip:-d.hipDepth};
    origin = new Vector3(0,levels[mount.level] ?? levels.shoulder,0);
    const circumference = mount.level === "hip" ? d.hip : mount.level === "waist" ? d.waist : d.chest;
    radius = circumference/tau + 1.25;
  }
  const radial = side.clone().multiplyScalar(Math.sin(direction)).addScaledVector(forward,Math.cos(direction));
  const across = side.clone().multiplyScalar(Math.cos(direction)).addScaledVector(forward,-Math.sin(direction));
  const pelvic = !limb && (mount.level === "waist" || mount.level === "hip");
  const around = pelvic ? arcRows(body) : null;
  // A constant biceps radius only wraps half of a narrow wrist. The
  // underarm seam would then close across the forearm instead of behind it.
  const longSleeve=limb && height>d.armLength*.55;
  const hem=longSleeve ? xs.filter((_,i)=>ys[i]>=top+height-1) : [];
  const width=hem.length>1 ? Math.max(...hem)-Math.min(...hem) : 0;
  // Leave a narrow gap between both edges for sewing. A flared cuff
  // should not be wrapped twice around the wrist.
  const wristRadius=longSleeve ? Math.max(d.wrist/tau+.7,(width || d.wrist+7)/(tau*.9)) : radius;
  const forearm=longSleeve ? forearmBend.clone().add(down) : null;
  const forearmSide=longSleeve ? forward.clone().cross(forearm).normalize() : null;
  const forearmFront=longSleeve ? forearm.clone().cross(forearmSide).normalize() : null;
  function at(p) {
    if (pelvic) {
      // An arrangement surface around the hips opens into a cone below the
      // seat. Walk by measured horizontal arc length, including at the band.
      const y = origin.y-(p.y-top+mount.y), sampleY = Math.max(-d.hipDepth,y);
      const offset = .72 + Math.max(0,-d.hipDepth-y)*.07;
      const angle = around(direction,sampleY,Math.min(offset,mount.ease),p.x-center+mount.x);
      return body.coords(angle,sampleY,offset).setY(y).addScaledVector(radial,mount.ease);
    }
    const depth=p.y-top+mount.y;
    const taper=longSleeve ? Math.min(1,Math.max(0,(depth/d.armLength-.29)/.62)) : 0;
    const localRadius=radius+(wristRadius-radius)*taper;
    const angle=direction+(p.x-center+mount.x)/localRadius;
    // Set the inward arc below the arm root before sewing. This keeps the
    // underarm edges in the space between trunk and arm. The tilt fades
    // towards the hem so a sleeve starts square to the upper-arm axis.
    const blend = 1 - Math.min(1,Math.max(0,((p.y-top)/(longSleeve ? d.armLength*.43 : height)-.50)*2));
    const scooped = limb ? d.biceps*.18*blend*(1-Math.sin(angle)*Math.sign(origin.x)) : 0;
    const length=p.y-top+mount.y+scooped;
    const bend=longSleeve ? Math.min(1,Math.max(0,(length-elbowDistance+4)/8)) : 0;
    const xAxis=bend ? side.clone().lerp(forearmSide,bend).normalize() : side;
    const zAxis=bend ? forward.clone().lerp(forearmFront,bend).normalize() : forward;
    const position=origin.clone().addScaledVector(down,length)
      .addScaledVector(xAxis,localRadius*Math.sin(angle)).addScaledVector(zAxis,localRadius*Math.cos(angle))
      .addScaledVector(radial,mount.ease);
    // Continue along the fitted forearm after the elbow when placing a cuff
    // or a long sleeve. The wrist lies forward of the upper-arm cylinder.
    if(limb && length>elbowDistance)position.addScaledVector(forearmBend,length-elbowDistance);
    return position;
  }
  return {at,limb,pelvic,radial,across,down};
}

// The viewport and the solver must use the same contact pose when a piece is dropped.
export function arrangedVertices(points, indices, placement, ease, d, collide) {
  const values = points.map(p=>placement.at(p));
  if (!collide) return values;
  if (placement.pelvic && !placement.registered) {
    for (const v of values) {
      if (v.y < -d.hipDepth) continue;
      const inward = new Vector3(-v.x,0,-v.z).normalize();
      const probe = new Vector3(), projected = new Vector3();
      for (let distance = 0; distance <= d.waist*.095; distance += .35) {
        probe.copy(v).addScaledVector(inward,distance);
        projected.copy(probe);
        const hit = collide(projected) ?? projected;
        if (hit.distanceToSquared(probe) < 1e-6) continue;
        v.copy(hit).addScaledVector(inward,-ease);
        break;
      }
    }
  } else if (placement.limb || placement.registered) {
    for (const v of values) {
      const hit = collide(v);
      if (hit && hit!==v) v.copy(hit);
    }
  } else {
    // Lift an unsewn panel as one sheet until its vertices and triangle centres clear the skin.
    const sites = values.slice(), sample = new Vector3(), probe = new Vector3();
    for (let i=0;i<indices.length;i+=3) {
      sites.push(values[indices[i]].clone().add(values[indices[i+1]]).add(values[indices[i+2]]).multiplyScalar(1/3));
    }
    let clearance = 0;
    while (clearance < d.height*.4 && sites.some(v=>{
      sample.copy(v).addScaledVector(placement.radial,clearance);
      probe.copy(sample);
      return (collide(probe) ?? probe).distanceToSquared(sample)>.0001;
    })) clearance+=.5;
    if (clearance) for (const v of values) v.addScaledVector(placement.radial,clearance);
  }
  return values;
}
