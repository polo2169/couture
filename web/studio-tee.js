import { measureDrawingEdge } from "./custom-drawing-geometry.js";

const round = value => Math.round(value * 10) / 10;

// Draw the two cap halves to the measured stitching-line length of the
// bodice armhole. A change of size changes the paper as well as the avatar.
export function teeSettings(d) {
  const width = (d.chest + Math.max(9, d.chest * .12)) / 4;
  const hem = (Math.max(d.chest, d.hip * .97) + 10) / 4;
  const tip = d.shoulder * .50, neck = Math.min(d.neck * .215, tip * .70);
  const drop = Math.max(1.7, (tip-neck)*Math.tan(d.shoulderSlope*Math.PI/180));
  const axilla = Math.max(drop + width * .54, d.neckBase - d.underarmY + d.height*.021);
  const height = Math.max(axilla + d.height*.10, d.hpsToWaistBack * 1.53);
  const breakX = tip * .95, breakY = axilla * .88;
  function bodice(id, name, neckDepth) {
    return {id,name,quantity:1,closed:true,vertices:[
      [-hem,height],[-width,axilla],[-tip,drop],[-neck,0],
      [neck,0],[tip,drop],[width,axilla],[hem,height],
    ].map(p => p.map(round)), curves:{
      1:[-round(breakX),round(breakY)], 3:[0,round(2*neckDepth)], 5:[round(breakX),round(breakY)],
    }};
  }
  const front = bodice("front", "Devant", neck*.88), back = bodice("back", "Dos", neck*.31);
  const armhole = measureDrawingEdge(front,5).length;
  const halfWidth = Math.min((d.biceps + Math.max(5, d.biceps*.26))/2, armhole*.93);
  let low = 0, high = armhole;
  for (let i = 0; i < 18; i++) {
    const cap = (low+high)/2;
    const edge = {vertices:[[0,0],[halfWidth,cap]],curves:{0:[halfWidth*.68,0]}};
    if (measureDrawingEdge(edge,0).length < armhole) low=cap;
    else high=cap;
  }
  const cap = round((low+high)/2);
  const sleeveLength = Math.max(cap + d.armLength*.11, d.armLength*.395);
  function sleeve(id,name) {
    const cuff = round(halfWidth*.95), width = round(halfWidth);
    return {id,name,quantity:1,closed:true,vertices:[
      [-cuff,round(sleeveLength)],[-width,cap],[0,0],[width,cap],[cuff,round(sleeveLength)],
    ], curves:{1:[-round(width*.68),0],2:[round(width*.68),0]}};
  }
  const left = sleeve("sleeve-left","Manche gauche"), right = sleeve("sleeve-right","Manche droite");
  const join = (a,i,b,j) => ({a:{pieceId:a,edge:i},b:{pieceId:b,edge:j},reverse:true});
  const torso = face => ({zone:"torso",face,level:"shoulder",x:0,y:0,ease:2});
  const arm = (zone,face) => ({zone,face,level:"shoulder",x:0,y:0,ease:1});
  return {
    color:"#53798b", customPieces:[front,back,left,right],
    customMounts:{front:torso("front"),back:torso("back"),
      [left.id]:arm("leftArm","left"),[right.id]:arm("rightArm","right")},
    customSeams:[
      join("front",2,"back",4), join("front",4,"back",2),
      join("front",5,left.id,1), join("back",1,left.id,2),
      join("front",1,right.id,2), join("back",5,right.id,1),
      join(left.id,0,left.id,3), join(right.id,0,right.id,3),
      join("front",0,"back",6), join("front",6,"back",0),
    ],
  };
}
