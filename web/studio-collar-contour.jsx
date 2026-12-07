import React, { useRef, useState } from "react";

const rounded = value => Math.round(value * 100) / 100;
const pointNames = ["Extrémité gauche", "Quart gauche", "Milieu", "Quart droit", "Extrémité droite"];

// Offsets in the local tangent/normal frame survive a change of neckline length.
function moveControl(paper, edits, index, dx, dy) {
  const {role,controls} = paper, [nx,ny] = controls[index].normal;
  const offsets = (edits?.[role] ?? controls.map(()=>[0,0])).slice();
  const [along,across] = offsets[index];
  const tangent = role === "stand" ? 0 : dx*ny-dy*nx;
  const normal = dx*nx+dy*ny;
  offsets[index] = [rounded(along+tangent),rounded(across+normal)];
  return {edits:{...edits,[role]:offsets}, tangent, normal, delta:[tangent*ny+normal*nx,-tangent*nx+normal*ny]};
}

function previewEdge(cut,move) {
  const {controls,stations}=cut.collarPaper;
  const at=cut.seam.slice(-stations.length).reverse();
  const points=[];
  for(let i=1;i<at.length;i++){
    const steps=Math.max(1,Math.ceil(32*(stations[i]-stations[i-1])));
    for(let k=i===1 ? 0 : 1;k<=steps;k++){
      const ratio=k/steps, t=stations[i-1]+ratio*(stations[i]-stations[i-1]);
      const scale=t*(controls.length-1), j=Math.min(Math.floor(scale),controls.length-2);
      const angle=Math.atan2(...controls[j].normal), next=Math.atan2(...controls[j+1].normal);
      const theta=angle+(next-angle)*(scale-j), nx=Math.sin(theta), ny=Math.cos(theta);
      const w=Math.max(0,1-Math.abs(scale-move.index)), weight=w*w*(3-2*w);
      const x=at[i-1][0]+ratio*(at[i][0]-at[i-1][0]), y=at[i-1][1]+ratio*(at[i][1]-at[i-1][1]);
      points.push([x+(move.tangent*ny+move.normal*nx)*weight,y+(-move.tangent*nx+move.normal*ny)*weight]);
    }
  }
  return points.map(p=>p.join(",")).join(" ");
}

export function CollarContourControls({cut,finish,unit,onChange}) {
  const drag = useRef(null), [preview,setPreview] = useState(null);
  const paper = cut.collarPaper;
  if (!paper || !onChange) return null;
  function offset(event) {
    const active=drag.current;
    if (!active || active.pointer!==event.pointerId) return null;
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(active.inverse);
    return moveControl(paper,finish.contourEdits,active.index,p.x-active.start.x,p.y-active.start.y);
  }
  function release(event,apply) {
    if(drag.current?.pointer!==event.pointerId)return;
    const value=offset(event);
    drag.current=null;
    setPreview(null);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    event.stopPropagation();
    if(apply && Math.hypot(...value.delta)>.015)onChange(value.edits);
  }
  return <g className="studio-collar-controls">
    {preview && <polyline className="studio-collar-preview" points={previewEdge(cut,preview)} pointerEvents="none"/>}
    {paper.controls.map(({point:[x,y]},index)=>{
      const label=cut.name.split(" · ")[0]+" · "+pointNames[index];
      const delta=preview?.index===index ? preview.delta : [0,0];
      return <g key={index} transform={`translate(${x+delta[0]} ${y+delta[1]})`}
        role="button" aria-label={label} tabIndex={0} style={{touchAction:"none"}}
        onKeyDown={event=>{
          const direction={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
          if(!direction)return;
          event.preventDefault();event.stopPropagation();
          const step=event.shiftKey ? 1 : .1;
          onChange(moveControl(paper,finish.contourEdits,index,...direction.map(n=>n*step)).edits);
        }}
        onPointerDown={event=>{
          if(event.button!==0 || !event.isPrimary)return;
          event.stopPropagation();event.preventDefault();
          const inverse=event.currentTarget.parentNode.getScreenCTM().inverse();
          drag.current={index,inverse,pointer:event.pointerId,start:new DOMPoint(event.clientX,event.clientY).matrixTransform(inverse)};
          event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event=>{
          const change=offset(event);
          if(change){event.stopPropagation();setPreview({index,...change});}
        }}
        onPointerUp={event=>release(event,true)} onPointerCancel={event=>release(event,false)}
        onLostPointerCapture={()=>{drag.current=null;setPreview(null);}}
        onDoubleClick={e=>e.stopPropagation()}>
        <title>{label+" · Déplacer ou utiliser les flèches"}</title>
        <circle r={7*unit} fill="transparent"/>
        <circle className="studio-collar-node" r={3.6*unit}/>
      </g>;
    })}
  </g>;
}
