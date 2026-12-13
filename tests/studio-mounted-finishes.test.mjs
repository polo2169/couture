import assert from "node:assert/strict";
import test from "node:test";
import { BufferAttribute, BufferGeometry, Mesh, Raycaster, Vector3 } from "three";
import { finishSurface } from "../web/studio-finish-surface.js";
import { paperSampler, sampleAttribute } from "../web/studio-paper-anchor.js";
import { garmentObj } from "../web/studio-garment-obj.js";
import { bindCollarShoulders } from "../web/studio-folded-edge.js";

function panel() {
  const mesh=new BufferGeometry();
  mesh.setAttribute("position",new BufferAttribute(new Float32Array([0,0,0,12,0,0,0,-12,0,12,-12,0]),3));
  mesh.setAttribute("uv",new BufferAttribute(new Float32Array([0,0,1,0,0,-1,1,-1]),2));
  mesh.setIndex([0,2,1,1,2,3]);mesh.computeVertexNormals();
  return mesh;
}

test("chaque pan porte son ruban et un seul curseur parcourt la glissière",()=>{
  const cloth=panel(), paths=[{role:"zipper",points:[[6,0],[6,12]]},{role:"stitch",points:[[5.3,0],[5.3,12]]}];
  const trims=finishSurface(cloth,[{id:"zip",type:"zipper",paths},{id:"left:mate",type:"zipper",paths}],"left");
  assert.equal(trims.group.children.filter(o=>o.name==="Ruban de fermeture").length,2);
  const sliders=trims.group.children.filter(o=>o.name==="Curseur de fermeture");
  assert.equal(sliders.length,1);
  const [first,second]=trims.group.children.filter(o=>o.name==="Dents de la glissière");
  assert.ok(first.geometry.index.count>50 && first.geometry.attributes.position.getZ(8)>.16);
  assert.ok(Math.abs(first.geometry.attributes.position.getY(8)-second.geometry.attributes.position.getY(8))>.18);
  const original=first.material,trimming=trims.group.getObjectByName("Ruban de fermeture").material;
  trims.select(new Set(["zip"]));
  assert.notEqual(first.material,original);
  assert.notEqual(first.material,trims.group.getObjectByName("Ruban de fermeture").material);
  trims.select(null);assert.equal(trims.group.getObjectByName("Ruban de fermeture").material,trimming);
  trims.fasten([{id:"zip",zipPosition:.25}]);
  assert.ok(Math.abs(sliders[0].position.y+9)<.001);
  trims.fasten([{id:"zip",zipPosition:1}]);
  assert.ok(Math.abs(sliders[0].position.y)<.001);
  trims.dispose();cloth.dispose();
});

test("les lèvres de la boutonnière encadrent la fente cotée sur le tissu déformé",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[{type:"buttonhole",id:"hole",
    paths:[{role:"slit",points:[[5,4],[5,7]]}]}],"front");
  const hole=trims.group.getObjectByName("Boutonnière brodée");
  const positions=hole.geometry.attributes.position;
  hole.geometry.computeBoundingBox();
  const {min,max}=hole.geometry.boundingBox;
  assert.ok(max.x-min.x>.24 && Math.abs(max.y-min.y-3.11)<.001 && max.z>min.z+.05);
  const shadow=hole.material[1];
  trims.select(new Set(["hole"]));
  assert.equal(hole.material[1],shadow);
  for(let i=0;i<4;i++)cloth.attributes.position.setZ(i,4);
  trims.update();assert.ok(positions.getZ(0)>4.02);
  trims.dispose();cloth.dispose();
});

test("l’ourlet et la sous-patte restent du côté envers du support déplacé",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[
    {id:"hem",type:"hem",depth:3,returnEdge:[[0,9],[12,9]],paths:[{role:"fold",points:[[0,12],[12,12]]}]},
    {id:"a:zip",type:"fly",layer:{name:"Sous-patte repliée",cutId:"a:zip-shield",outline:[[9,1],[13,1],[13,10],[9,10]]},paths:[]},
  ]);
  const hem=trims.group.getObjectByName("Bord rentré").geometry.attributes.position;
  const shield=trims.group.getObjectByName("Sous-patte repliée").geometry.attributes.position;
  assert.ok(Math.abs(hem.getY(0)+9)<.001 && hem.getZ(0)<0);
  assert.ok(Array.from({length:shield.count},(_,i)=>shield.getX(i)).some(x=>x>12.5));
  assert.ok(trims.covers.has("a:zip-shield"));
  for(let i=0;i<4;i++)cloth.attributes.position.setZ(i,4);
  trims.update(1);
  assert.ok(Math.abs(shield.getZ(0)-3.8)<.001);
  trims.dispose();cloth.dispose();
});

test("la valeur de cassure incline le tombant autour du pied de col",()=>{
  const cloth=panel();
  const lip=foldAngle=>{
    const trims=finishSurface(cloth,[{id:"c",type:"collar",height:2,foldAngle,inside:[[1,3],[11,3]],
      paths:[{role:"neckline",points:[[1,2],[11,2]]}]}]);
    const pos=trims.group.getObjectByName("Bord du tombant").geometry.attributes.position;
    const result=[pos.getY(0),pos.getZ(0)];
    trims.dispose();return result;
  };
  assert.deepEqual(lip(0),[2,0]);
  const right=lip(90);assert.ok(Math.abs(right[0])<.001 && right[1]>2);
  const folded=lip(180);assert.ok(Math.abs(folded[0]+2)<.001 && folded[1]<.2);
  cloth.dispose();
});

test("le col sur pied suit le profil du patron et conserve deux tissus distincts",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[{
    id:"col",type:"collar",cutId:"devant:col-collar",standCutId:"devant:col-stand",
    height:2,foldAngle:90,inside:[[1,3],[11,3]],paths:[{role:"neckline",points:[[1,2],[11,2]]}],
    collarProfile:[[0,1,-.4],[.08,2,0],[.5,4,0],[.92,2,0],[1,1,.4]],
  }]);
  const rim=trims.group.getObjectByName("Bord du tombant").geometry.attributes.position;
  const xs=Array.from({length:rim.count},(_,i)=>rim.getX(i));
  assert.ok(Math.abs(xs[0]-.6)<.001 && Math.abs(xs.at(-1)-11.4)<.001);
  assert.ok(Math.abs(rim.getZ(xs.findIndex(x=>Math.abs(x-6)<.001))-4.08)<.001);
  assert.ok(xs.some(x=>Math.abs(x-1.8)<.001),"la station du bout arrondi est conservée");
  assert.ok(trims.covers.has("devant:col-stand") && trims.covers.has("devant:col-collar"));
  assert.notEqual(trims.covers.get("devant:col-stand"),trims.covers.get("devant:col-collar"));
  assert.equal(trims.group.getObjectByName("Col et tombant").geometry.groups.length,2);
  trims.dispose();cloth.dispose();
});

test("la hauteur du pied retouchée change la cassure en 3D et respecte le contact du mannequin",()=>{
  const cloth=panel(), mark={id:"col",type:"collar",height:2,foldAngle:0,
    inside:[[1,3],[11,3]],paths:[{role:"neckline",points:[[1,2],[11,2]]}],
    collarProfile:[[0,1,0,1.5],[.5,3,0,4],[1,1,0,2]]};
  const heldAway=p=>{p.z=Math.max(.35,p.z);return p;};
  const trims=finishSurface(cloth,[mark],"front",heldAway);
  const rim=trims.group.getObjectByName("Bord du tombant").geometry.attributes.position;
  const middle=Array.from({length:rim.count},(_,i)=>i).find(i=>Math.abs(rim.getX(i)-6)<.001);
  assert.ok(Math.abs(rim.getY(middle)-5)<.001 && Math.abs(rim.getY(0)-.5)<.001);
  assert.ok(rim.getZ(middle)>.34);
  trims.dispose();cloth.dispose();
});

test("les épaules du col complet se rejoignent sur le vêtement et restent séparées pendant le placement",()=>{
  const cloth=panel(), backCloth=panel(), shoulders=[[1,2],[11,2]];
  const mark=(id,collarSection,pts)=>({id,type:"collar",shoulders,collarSection,
    cutId:"devant:col-collar",standCutId:"devant:col-stand",height:2,
    collarProfile:[[0,2,0],[1,2,0]],inside:pts.map(([x,y])=>[x,y+1]),
    paths:[{role:"neckline",points:pts}]});
  const front=finishSurface(cloth,[mark("col",0,[[6,4],[11,2]]),mark("col",2,[[1,2],[6,4]])],"devant");
  const back=finishSurface(backCloth,[mark("devant:col",1,[[11,2],[6,2.5],[1,2]])],"dos");
  const sew=bindCollarShoulders(new Map([["devant",{details:front}],["dos",{details:back}]]));
  const [a,b]=front.collarJoins, rear=Object.fromEntries(back.collarJoins.map(j=>[j.key,j]));
  assert.equal(front.covers.size,2);
  back.group.position.z=8;sew();
  const p=new Vector3(), q=new Vector3();
  assert.equal(a.read(0,p).distanceTo(rear[a.key].read(0,q)),8);
  back.group.position.z=.2;sew();
  for(const join of [a,b])for(let row=0;row<join.stride;row++){
    assert.ok(join.read(row,p).distanceTo(rear[join.key].read(row,q))<.0001);
  }
  front.dispose();back.dispose();cloth.dispose();backCloth.dispose();
});

test("les pointes du col restent sur l'endroit quand les pattes se replient au premier bouton",()=>{
  const surfaces=new Map(), tips=[];
  const sections=[[[6,7],[1,2]],[[1,2],[6,1],[11,2]],[[11,2],[6,7]]];
  for(const [section,points] of sections.entries()) {
    const cloth=panel(), back=section===1;
    const {position,normal}=cloth.attributes;
    for(let i=0;i<position.count;i++) {
      position.setZ(i,-position.getY(i)*.8);
      normal.setXYZ(i,0,0,-1);
    }
    const mark={id:"col",type:"collar",cutId:"col-collar",collarSection:section,splitFront:!back,
      shoulders:[points[0],points.at(-1)],height:2.6,foldAngle:145,collarProfile:[[0,5,0],[1,5,0]],
      inside:points.map(([x,y])=>[x,y+1]),paths:[{role:"neckline",points}]};
    const details=finishSurface(cloth,[mark],String(section));
    surfaces.set(section,{details,cloth});
    if(!back)tips.push([section,details.group.getObjectByName("Col et tombant").geometry]);
  }
  const sew=bindCollarShoulders(surfaces);
  for(const {details} of surfaces.values())details.update();
  sew();
  for(const [section,mesh] of tips) {
    const {position}=mesh.attributes, first=section===0 ? 0 : position.count-10;
    assert.ok(Math.abs(position.getZ(first)-5.6)<.001,"Le pied reste cousu à la croisure.");
    assert.ok(position.getZ(first+9)>position.getZ(first)+.5,"Le tombant se rabat sur le devant.");
  }
  for(const {details,cloth} of surfaces.values()){details.dispose();cloth.dispose();}
});

test("les côtés et le fond de la poche suivent leurs points de couture pendant que la bouche reste libre",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[{id:"p",type:"pocket",depth:1.5,
    paths:[{role:"outline",points:[[2,1],[10,1],[10,10],[2,10],[2,1]]}]}]);
  const mouth=trims.group.getObjectByName("Entrée libre").geometry.attributes.position;
  const stitches=trims.group.getObjectByName("Couture des côtés et du fond").geometry.attributes.position;
  const middle=Math.floor(mouth.count/2), before=mouth.getY(middle);
  // Drawing down the host must carry each stitch by exactly the same distance.
  const pinned=stitches.getY(0);
  for(let i=0;i<4;i++)cloth.attributes.position.setY(i,cloth.attributes.position.getY(i)-2);
  trims.update(1);
  assert.ok(Math.abs(stitches.getY(0)-(pinned-2))<.001);
  assert.ok(Math.abs(mouth.getY(middle)-(before-2))>.001);
  for(let frame=0;frame<55;frame++)trims.update(1);
  assert.ok(mouth.getZ(middle)>.15);
  assert.ok(Number.isFinite(mouth.getY(middle)));
  trims.dispose();cloth.dispose();
});

test("la vue éclatée montre les correspondances sans modifier le montage de la poche",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[{id:"p",type:"pocket",paths:[
    {role:"outline",points:[[2,1],[10,1],[10,9],[6,11],[2,9],[2,1]]}
  ]}]);
  const pocket=trims.group.getObjectByName("Poche plaquée");
  const surfaces=new Map([["devant",{mesh:new Mesh(cloth),details:trims}]]);
  const obj=()=>garmentObj(surfaces,[{id:"devant",name:"Devant"}]);
  const beforeObj=obj();
  const sewn=pocket.getObjectByName("Couture des côtés et du fond").geometry.attributes.position;
  const before=Array.from(pocket.geometry.attributes.position.array);
  trims.explode("p");
  const links=pocket.getObjectByName("Correspondances de montage de la poche");
  const xyz=links.geometry.attributes.position;
  assert.ok(links.visible && pocket.position.z>5 && pocket.position.x>5);
  assert.equal(xyz.count,4*sewn.count-2);
  assert.equal(obj(),beforeObj);
  const footprint=new Vector3().fromBufferAttribute(xyz,0).add(pocket.position);
  assert.ok(Math.abs(footprint.x-10)<.001 && Math.abs(footprint.y+1)<.001 && footprint.z<.1);
  for(let i=0;i<4;i++)cloth.attributes.position.setZ(i,3);
  trims.update(0);
  assert.ok(Math.abs(xyz.getZ(0)+pocket.position.z-3.09)<.001);
  trims.explode(null);
  assert.ok(!links.visible && pocket.position.lengthSq()===0);
  for(let i=0;i<4;i++)cloth.attributes.position.setZ(i,0);
  trims.update(0);
  assert.deepEqual(Array.from(pocket.geometry.attributes.position.array),before);
  trims.dispose();cloth.dispose();
});

test("les rangées conservent leurs couleurs et perçages individuels après la sélection",()=>{
  const cloth=panel(), trims=finishSurface(cloth,[
    {id:"bleu",type:"button",color:"#4386c8",holes:2,center:[5,5],axis:[5,5.25],diameter:2},
    {id:"ancien",type:"button",center:[9,7],diameter:1.5},
  ]);
  const [blue,brown]=trims.group.children;
  const boreAt=(button,x,z)=>{
    const cap=button.children[0];
    cap.updateWorldMatrix(true,false);
    const top=cap.localToWorld(new Vector3(x,1,z));
    const ray=new Raycaster(top,cap.localToWorld(new Vector3(x,0,z)).sub(top).normalize());
    return ray.intersectObject(cap).length===0;
  };
  for(const z of [-.135,.135])for(const x of [-.135,.135])assert.ok(boreAt(brown,x,z));
  assert.ok(boreAt(blue,-.135,0) && boreAt(blue,.135,0));
  assert.ok(!boreAt(blue,0,0) && !boreAt(brown,.135,0));
  assert.equal(blue.children[0].material.color.getHexString(),"4386c8");
  assert.equal(brown.children[0].material.color.getHexString(),"655346");
  const world=blue.children[0].localToWorld(new Vector3(-.135,0,0));
  assert.ok(Math.abs(world.x-5)<1e-4 && world.y>-5);
  const disk=blue.children[0].material, strand=blue.getObjectByName("Fil du bouton"), thread=strand.material;
  trims.select(new Set(["bleu"]));
  assert.notEqual(blue.children[0].material,disk);
  assert.equal(blue.children[0].material.color.getHexString(),"4386c8");
  assert.equal(strand.material,thread);
  trims.select(new Set());
  assert.equal(blue.children[0].material,disk);
  trims.dispose();cloth.dispose();
});

test("seuls les boutons fermés passent sur la patte de boutonnières quand les deux pans se rejoignent",()=>{
  const under=panel(),over=panel(),points=[[4,4],[4,8]];
  const row=finishSurface(under,[{id:"row",type:"button",centers:points,diameter:2}],"under");
  const holes=finishSurface(over,[],"over");
  const [first,second]=row.group.children,base=first.position.z;
  for(let i=0;i<4;i++)over.attributes.position.setZ(i,.4);
  row.bindButtonholes({id:"row",targetPoints:points,buttonStates:[true,false]},holes);
  row.updateButtons();
  assert.ok(Math.abs(first.position.z-base-.4)<1e-5 && second.position.z===base);
  row.fasten([{id:"row",buttonStates:[false,true]}]);row.updateButtons();
  assert.ok(first.position.z===base && Math.abs(second.position.z-base-.4)<1e-5);
  for(let i=0;i<4;i++)over.attributes.position.setZ(i,8);
  row.updateButtons();assert.equal(second.position.z,base);
  row.dispose();holes.dispose();under.dispose();over.dispose();
});

test("la poche épouse la courbure du support entre les particules de couture",()=>{
  const cloth=new BufferGeometry(), xyz=[], uv=[], faces=[];
  for(let y=0;y<5;y++)for(let x=0;x<5;x++){
    xyz.push(3*x,-3*y,x===2 && y===2 ? 1.3 : 0);uv.push(x/4,-y/4);
    if(x && y){const i=5*y+x;faces.push(i-6,i-1,i,i-6,i,i-5);}
  }
  cloth.setAttribute("position",new BufferAttribute(Float32Array.from(xyz),3));
  cloth.setAttribute("uv",new BufferAttribute(Float32Array.from(uv),2));
  cloth.setIndex(faces);cloth.computeVertexNormals();
  const trims=finishSurface(cloth,[{id:"p",type:"pocket",paths:[
    {role:"outline",points:[[1,2],[11,2],[11,11],[1,11],[1,2]]}
  ]}]);
  const pocket=trims.group.getObjectByName("Poche plaquée").geometry;
  const center=sampleAttribute(pocket.attributes.position,paperSampler(pocket)([5,4]),new Vector3());
  assert.ok(center.z>1.3,`La poitrine traverse la poche à ${center.z} cm.`);
  trims.dispose();cloth.dispose();
});

test("le poignet et ses rangs de piqûre suivent le bord de manche sans rester dans la pose initiale",()=>{
  for(const style of ["band","buttoned","rib"]){
    const cloth=panel(), buttoned=style==="buttoned";
    const mark={id:"c",type:"cuff",height:4,style,ratio:style==="rib" ? .88 : 1,cutId:"m:c-cuff",
      inside:[[12,10],[0,10]],paths:[{role:"mount",points:[[12,12],[0,12]]}],
      stitchOffsets:[.25,.65],stitchLength:.3,threadColor:"#aa2200",
      ...(buttoned && {overlap:3,slit:[[12.725,2],[14.275,2]],
        cuffStitches:[.25,.65].map(x=>[[x,x],[15-x,x],[15-x,4-x],[x,4-x],[x,x]]),
        button:{diameter:1.25,sewing:"cross",buttonMaterial:"pearl"}})};
    const trims=finishSurface(cloth,[mark],"m");
    const band=trims.group.children[0];
    assert.ok(trims.covers.has("m:c-cuff"));
    const pos=band.geometry.attributes.position;
    assert.ok(pos.array.every(Number.isFinite));
    assert.equal(pos.getY(8),-16);
    const stitches=band.children.filter(o=>o.name==="Points de surpiqûre");
    assert.equal(stitches.length,2);
    assert.equal(stitches[0].material.color.getHexString(),"aa2200");
    const row=stitches[0].geometry.attributes.position, y=row.getY(0);
    const button=band.getObjectByName("Bouton à 4 trous");
    const slot=band.getObjectByName("Boutonnière brodée")?.geometry.attributes.position;
    if(buttoned){
      assert.ok(slot && slot.array.every(Number.isFinite));
      assert.ok(Math.abs(slot.getY(0)+14)<.2);
      assert.ok(button.material.iridescence>0);
      assert.ok(Math.abs(button.parent.position.y+14)<.001);
    }
    for(let i=0;i<4;i++)cloth.attributes.position.setY(i,cloth.attributes.position.getY(i)+2);
    trims.update();
    assert.equal(pos.getY(8),-14);
    assert.ok(Math.abs(row.getY(0)-y-2)<1e-5);
    if(buttoned){
      assert.ok(Math.abs(button.parent.position.y+12)<.001);
      assert.ok(Math.abs(slot.getY(0)+12)<.2);
    }
    trims.dispose();cloth.dispose();
  }
});

test("le revers reste sur l’endroit et le double rentré passe derrière le tissu",()=>{
  const cloth=panel();
  for(const style of ["turnup","double"]){
    const mark={id:"h",type:"hem",style,depth:3,turnUnder:1,rows:1,stitchLength:.3,
      returnEdge:[[0,9],[12,9]],paths:[{role:"fold",points:[[0,12],[12,12]]},{role:"stitch",points:[[0,9.45],[12,9.45]]}]};
    const details=finishSurface(cloth,[mark]);
    const lip=details.group.getObjectByName("Bord rentré").geometry.attributes.position;
    assert.equal(lip.getZ(0)>0,style==="turnup");
    assert.ok(details.group.getObjectByName("Points de surpiqûre").geometry.attributes.position.array.every(Number.isFinite));
    details.dispose();
  }
  cloth.dispose();
});

test("la nacre, le métal et la pose du fil restent indépendants à teinte et perçage identiques",()=>{
  const cloth=panel(),common={type:"button",holes:4,color:"#eaeaea",diameter:1.5};
  const trims=finishSurface(cloth,[
    {...common,id:"p",center:[3,3],sewing:"cross",thickness:.25,buttonMaterial:"pearl",threadColor:"#4c778c"},
    {...common,id:"m",center:[6,6],sewing:"parallel",thickness:.15,buttonMaterial:"metal"},
  ]);
  const [pearl,metal]=trims.group.children;
  assert.ok(pearl.children[0].material.map && metal.children[0].material.metalness>.5);
  assert.equal(pearl.children[0].material.metalness,0);
  assert.ok(pearl.scale.y>metal.scale.y);
  assert.notEqual(pearl.children[1].geometry,metal.children[1].geometry);
  assert.equal(pearl.children[1].material.color.getHexString(),"4c778c");
  trims.dispose();cloth.dispose();
});
