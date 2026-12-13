import { teeSettings } from "./studio-tee.js";
import { createPanelOpening } from "./studio-panel-opening.js";

// Split the sewn front with the same command as the pattern editor. The two
// edges of the opening, the collar mounts and the fasteners stay editable.
export function shirtSettings(d) {
  const settings=teeSettings(d);
  settings.color="#b4cdd6";
  const [front,back,...sleeves]=settings.customPieces;
  // A buttoned neckline sits higher than the T-shirt scoop.
  front.curves[3][1]=Math.round(d.neck*.265*10)/10;
  for(const body of [front,back]){
    body.finishes=[{type:"hem",id:"bas",edge:7,depth:2,style:"double",turnUnder:1,rows:1}];
  }
  front.finishes.push({id:"col",type:"collar",shape:"point",edge:3,height:2.7,
    fallHeight:5.6,foldAngle:154,rows:1,backNeck:{pieceId:"back",edges:[3]}});
  for(const sleeve of sleeves){
    settings.customMounts[sleeve.id].ease=.25;
    const height=5, halfWidth=Math.round((d.wrist+7)*5)/10;
    const length=Math.round((d.armLength-height)*10)/10;
    sleeve.vertices[0]=[-halfWidth,length];
    sleeve.vertices[4]=[halfWidth,length];
    sleeve.finishes=[{id:"poignet",type:"cuff",style:"buttoned",buttonMaterial:"pearl",color:"#eee8dd",height,edge:4,rows:1}];
  }
  const {project,left,right}=createPanelOpening({settings},"front",{mode:"buttons",axis:0,count:6,diameter:1.3,overlap:3});
  for(const piece of project.settings.customPieces){
    for(const f of piece.finishes ?? []){
      if(f.type==="button")Object.assign(f,{buttonMaterial:"pearl",color:"#eee8dd",holes:4,sewing:"cross",threadColor:"#a0b4bd"});
      if(f.type==="buttonhole")f.slitDirection="vertical";
      // Leave room for the collar leaf and hem below the button row.
      if(f.type==="button" || f.type==="buttonhole"){
        f.position[1]+=1;
        f.spacing-=.8;
      }
    }
    const opening=[left,right].find(ref=>ref.pieceId===piece.id);
    if(opening){
      const row={type:"topstitch",edge:opening.edge,spacing:.3,rows:1,color:"#8298a1"};
      piece.finishes.push({...row,id:"patte",name:"Piqûre de patte",offset:.25});
      if(opening===right)piece.finishes.push({...row,id:"interieur",name:"Intérieur de patte",offset:2.75});
    }
  }
  return project.settings;
}
