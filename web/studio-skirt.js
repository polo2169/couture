const round = value => Math.round(value * 10) / 10;

// A two-panel A-line skirt. Both side seams have a hip balance point,
// which can be used to sew the upper and lower portions separately.
export function skirtSettings(d) {
  const waist = (d.waist+1.5)/4, hip = (d.hip+4)/4;
  const length = Math.max(d.hipDepth+8, d.height*.32);
  const hem = hip+(length-d.hipDepth)*.12;
  function panel(id,name,dip) {
    return {id,name,closed:true,quantity:1,vertices:[
      [-hem,length],[-hip,d.hipDepth],[-waist,3],[waist,3],[hip,d.hipDepth],[hem,length],
    ].map(p=>p.map(round)),curves:{
      1:[-round(hip-.5),round(d.hipDepth*.48)],2:[0,round(3+dip*2)],
      3:[round(hip-.5),round(d.hipDepth*.48)],
    }};
  }
  // One continuous facing closes at the wearer's right side. The two
  // lower edges meet at the other side seam and match the front and back.
  const half = round(2*waist), upper = round(2*waist-.8);
  const band = {id:"band",name:"Ceinture",closed:true,quantity:1,reinforced:true,
    vertices:[[-half,3],[-upper,0],[0,0],[upper,0],[half,3],[0,3]],
    curves:{1:[-round(upper/2),2.6],2:[round(upper/2),1.4],4:[round(half/2),4.4],5:[-round(half/2),5.6]}};
  const seam = (a,i,b,j) => ({a:{pieceId:a,edge:i},b:{pieceId:b,edge:j},reverse:true});
  const mount = face => ({zone:"torso",face,level:"waist",x:0,y:2,ease:1});
  return {color:"#865d61",customPieces:[panel("front","Devant",1.3),panel("back","Dos",.7),band],
    customMounts:{front:mount("front"),back:mount("back"),band:{...mount("left"),y:-1,ease:0}},
    customSeams:[seam("front",0,"back",4),seam("front",1,"back",3),seam("front",3,"back",1),
      seam("front",4,"back",0),seam("front",2,"band",5),seam("back",2,"band",4),seam("band",0,"band",3)]};
}
