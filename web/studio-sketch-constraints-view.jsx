import React from 'react';
import { sketchConstraintMarkers } from './studio-sketch-constraints.js';
import { constraintLabels } from './studio-sketch-constraint-colors.js';

export function SketchConstraintLegend() {
  return <div className="sketch-ink-legend" role="group" aria-label="État des traits">
    {Object.entries(constraintLabels).map(([state,label])=><span key={state} data-constraint-state={state}>
      <i aria-hidden="true"/>{label}</span>)}
  </div>;
}

const paths = {
  horizontal:'M-4 0h8', vertical:'M0 -4v8', parallel:'M-4 3l3 -6 M0 3l3 -6',
  perpendicular:'M-4 3h8 M0 3v-7', fix:'M-3 -1v-1a3 3 0 0 1 6 0v1 M-4 -1h8v6h-8z',
  coincident:'M1 -3a3 3 0 1 0 0 6a3 3 0 1 0 0 -6 M-4 4l3 -3',
  tangent:'M-5 -3H5 M3 0a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
};

export function SketchConstraintMarks({piece,unit,first,onRemove}) {
  const markers=sketchConstraintMarkers(piece,first);
  if (!markers.length) return null;
  const rows=new Map();
  function remove(event,rule) {
    event.preventDefault();
    event.stopPropagation();
    onRemove({...piece,sketchConstraints:piece.sketchConstraints.filter(r=>r!==rule)});
  }
  return <g pointerEvents="none" aria-label="Contraintes de la pièce">{markers.map(({xy,rule,type,label},i)=> {
    if (type==='first') return <circle key={i} cx={xy[0]} cy={xy[1]} r={8*unit} stroke="#247268" fill="none" strokeWidth={2*unit}><title>{label}</title></circle>;
    const group=xy.join(','), slot=rows.get(group) ?? 0;
    rows.set(group,slot+1);
    const description=onRemove ? 'Libérer · '+label : label;
    return <g key={i} transform={'translate('+(xy[0]+(10+16*slot)*unit)+' '+(xy[1]-12*unit)+') scale('+unit+')'}
      {...(onRemove && {role:'button',tabIndex:0,'aria-label':description,pointerEvents:'all',style:{cursor:'pointer'},
        onPointerDown:e=>e.stopPropagation(),onClick:e=>remove(e,rule),
        onKeyDown:e=>{if (e.key==='Enter'||e.key===' ') remove(e,rule);}})}>
      <title>{description}</title><rect x="-7" y="-7" width="14" height="14" rx="2" fill="#f2faf6" stroke="#769c8e" strokeWidth="1"/>
      <path d={paths[type]} stroke="#266454" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </g>;
  })}</g>;
}
