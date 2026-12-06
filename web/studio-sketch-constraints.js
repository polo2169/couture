import { referencePoints, sketchPoints, solveSketch, validSketchRules, withSolvedPoints } from './studio-sketch-constraint-solver.js';
import { applyTangencies, tangentJoint } from './studio-sketch-tangent.js';

const names = {horizontal:'Horizontalité', vertical:'Verticalité', fix:'Point fixe', coincident:'Coïncidence', parallel:'Parallélisme', perpendicular:'Perpendicularité', tangent:'Tangence'};
const incompatible = 'Cette contrainte est incompatible avec la géométrie ou les points déjà fixés.';
const axisRule = type => type === 'horizontal' || type === 'vertical';
const angularRule = type => type === 'parallel' || type === 'perpendicular';
const signature = r => r.kind+'-'+r.index+'-'+(r.slot ?? '');
const ruleKey = r => r.type+' '+r.refs.map(signature).sort().join(' ');

export function constraintHint(tool,first) {
  const type = tool?.replace('constraint-','');
  if (type === 'tangent') return first ? 'Clique le bord voisin au raccord entre la courbe et le segment.' : 'Clique un bord du contour au raccord entre une Bézier et un segment droit.';
  if (type === 'fix') return 'Clique un sommet pour le fixer ou le libérer dans la pièce.';
  if (type === 'coincident') return first ? 'Clique le deuxième point à faire coïncider avec le premier.' : 'Clique un sommet ou une extrémité de tracé interne comme point de référence.';
  if (axisRule(type)) return first ? 'Clique le deuxième sommet à aligner sur le premier.' : 'Clique un segment droit ou le premier de deux sommets à aligner.';
  return first ? 'Clique le segment à orienter par rapport au premier.' : 'Clique le segment droit de référence.';
}

export function remapSketchConstraints(constraints, mapRef) {
  if (!Array.isArray(constraints)) return [];
  const seen = new Set(), result = [];
  for (const rule of constraints) {
    if (!Array.isArray(rule?.refs) || !rule.refs.length || rule.refs.some(ref=>!ref || !Number.isInteger(ref.index))) continue;
    let branches=[[]];
    for (const ref of rule.refs) branches=branches.flatMap(branch=>mapRef(ref).map(r=>[...branch,r]));
    for (const refs of branches) {
      const next = {...rule,refs}, key = ruleKey(next);
      if (!seen.has(key)) {result.push(next); seen.add(key);}
    }
  }
  return result;
}

export function cleanSketchConstraints(piece) {
  if (!piece?.sketchConstraints) return piece;
  const kept=validSketchRules(piece);
  const cleaned=kept.length === piece.sketchConstraints.length ? piece : {...piece,sketchConstraints:kept};
  return applyTangencies(cleaned) ?? cleaned;
}

function editPoints(previous,part) {
  if (part?.kind==='edge') return [part.index,(part.index+1)%previous.vertices.length];
  if (part?.kind==='internal' && Array.isArray(previous.internalLines?.[part.index])) {
    const start=previous.vertices.length+2*part.index;
    return [start,start+1];
  }
  return referencePoints(previous,part);
}

export function constrainSketchDrag(previous, candidate, part) {
  if (!previous.sketchConstraints?.length) return candidate;
  return solveSketch(previous,candidate,editPoints(previous,part),part) ?? previous;
}

// A whole-piece transform makes a new local reference frame for its fixed
// points. An individual transformed edge must still satisfy its exact length,
// direction and any attached locks or alignment constraints.
export function constrainSketchTransform(previous, candidate, part, matrix) {
  if (!previous.sketchConstraints?.length) return candidate;
  const whole=!part?.kind || part.kind==='body';
  if (whole && matrix?.cross && Math.abs(matrix.sx)+Math.abs(matrix.sy)<1e-8)
    candidate={...candidate,sketchConstraints:candidate.sketchConstraints.map(rule=>axisRule(rule.type)
      ? {...rule,type:rule.type==='horizontal' ? 'vertical' : 'horizontal'} : rule)};
  const drivers = whole ? [] : editPoints(previous,part);
  const result=solveSketch(whole ? candidate : previous,candidate,drivers);
  const expected=sketchPoints(candidate), actual=result && sketchPoints(result);
  const indices=whole ? expected.map((_,i)=>i) : drivers;
  if (!result || indices.some(i=>expected[i] && expected[i].some((v,k)=>Math.abs(v-actual[i][k])>.0001)))
    throw new Error('Cette transformation déplacerait une contrainte d’esquisse. Libère la contrainte concernée pour continuer.');
  return result;
}

function localRef(part) {
  return {kind:part.kind,index:part.index,...(part.kind==='internalVertex' && {slot:part.slot ?? 0})};
}

// Preserve the length and pivot of a segment on the first application. Once
// created, an angle constraint leaves length free, as a sketch angle should.
function poseRule(piece,rule) {
  const refs=rule.refs.map(r=>referencePoints(piece,r));
  const points=sketchPoints(piece);
  const locks=new Set(validSketchRules(piece).filter(r=>r.type==='fix').flatMap(r=>referencePoints(piece,r.refs[0])));
  if (rule.type==='fix' || rule.type==='tangent') return {candidate:piece,preferred:[]};
  if (axisRule(rule.type) || rule.type==='coincident') {
    let [a,b]=refs.flat();
    if (locks.has(b) && !locks.has(a)) [a,b]=[b,a];
    const k=Number(rule.type==='horizontal');
    const target=[...points[b]];
    if (!locks.has(b)) {
      target[k]=points[a][k];
      if (rule.type==='coincident') target[1-k]=points[a][1-k];
      else if (refs.length===1 && Math.abs(target[1-k]-points[a][1-k])<.001)
        target[1-k]=points[a][1-k]+Math.hypot(...points[b].map((v,j)=>v-points[a][j]));
    }
    points[b]=target;
    return {candidate:withSolvedPoints(piece,points),preferred:[a]};
  }
  const [a,b]=refs[0];
  let [c,d]=refs[1];
  if (d===a || d===b || locks.has(d) && !locks.has(c)) [c,d]=[d,c];
  let unit=points[b].map((v,k)=>v-points[a][k]);
  const length=Math.hypot(...unit);
  const delta=points[d].map((v,k)=>v-points[c][k]);
  if (length<.001 || Math.hypot(...delta)<.001) throw new Error('Un segment de longueur nulle ne définit aucune direction.');
  unit=unit.map(v=>v/length);
  if (rule.type==='perpendicular') unit=[-unit[1],unit[0]];
  const distance=(Math.sign(delta[0]*unit[0]+delta[1]*unit[1]) || 1)*Math.hypot(...delta);
  if (d!==a && d!==b && !locks.has(d)) points[d]=points[c].map((v,k)=>v+distance*unit[k]);
  return {candidate:withSolvedPoints(piece,points),preferred:[a,b,c]};
}

export function pickSketchConstraint(tool,piece,part,first=null) {
  const type=tool?.replace('constraint-','');
  if (!Object.hasOwn(names,type) || !piece || !part) throw new Error(constraintHint(tool,first));
  if (part.id!==piece.id || first && first.id!==piece.id) throw new Error('Choisis les deux éléments dans la même pièce.');
  const ref=localRef(part), count=referencePoints(piece,ref).length;
  if (type==='tangent') {
    if (ref.kind!=='edge' || !Number.isInteger(ref.index) || ref.index<0 || ref.index>=piece.vertices.length-Number(piece.closed===false))
      throw new Error(constraintHint(tool,first));
    if (!first) return {first:{id:piece.id,...ref}};
    if (!tangentJoint(piece,{type,refs:[first,ref]})) throw new Error('Choisis une courbe et un segment droit qui partagent un seul sommet du contour.');
  }
  if (['fix','coincident'].includes(type) && count!==1 || angularRule(type) && count!==2 || axisRule(type) && (!count || first && count!==1))
    throw new Error(constraintHint(tool,first));
  if (!first && (type==='coincident' || angularRule(type) || axisRule(type) && count===1)) return {first:{id:piece.id,...ref}};
  const refs=first ? [localRef(first),ref] : [ref];
  if (first && (signature(refs[0])===signature(ref) || type!=='tangent' && !referencePoints(piece,refs[0]).length))
    throw new Error('Choisis deux éléments distincts dans la pièce.');
  if (type==='coincident' && (refs.every(r=>r.kind==='vertex') ||
    refs.every(r=>r.kind==='internalVertex' && r.index===ref.index)))
    throw new Error('Relie une extrémité de tracé interne à un autre tracé ou à un sommet du contour.');
  const rule={type,refs}, rules=validSketchRules(piece), key=ruleKey(rule);
  const index=rules.findIndex(r=>ruleKey(r)===key);
  if (index>=0) return {piece:{...piece,sketchConstraints:rules.filter((_,i)=>i!==index)},message:type==='fix' ? 'Point libéré.' : 'Contrainte supprimée · '+names[type]+'.'};
  const {candidate,preferred}=poseRule(piece,rule);
  const withRule={...candidate,sketchConstraints:[...rules,rule]};
  const result=solveSketch(piece,withRule,preferred) ?? solveSketch(piece,withRule);
  if (!result) throw new Error(incompatible);
  return {piece:result,message:type==='fix' ? 'Point fixé dans la pièce.' : 'Contrainte appliquée · '+names[type]+'.'};
}

export function sketchConstraintMarkers(piece, first) {
  if (!piece.sketchConstraints?.length && first?.id!==piece.id) return [];
  const points=sketchPoints(piece);
  const anchors = r => {
    const ids=referencePoints(piece,r);
    if (ids.length===1) return [points[ids[0]]];
    if (ids.length===2) return [points[ids[0]].map((v,k)=>(v+points[ids[1]][k])/2)];
    if (r.kind==='edge' && piece.curves?.[r.index]) {
      const a=piece.vertices[r.index], b=piece.vertices[(r.index+1)%piece.vertices.length], control=piece.curves[r.index];
      return [a.map((v,k)=>Array.isArray(control[0]) ? (v+3*control[0][k]+3*control[1][k]+b[k])/8 : (v+2*control[k]+b[k])/4)];
    }
    return [];
  };
  return [...validSketchRules(piece).flatMap(rule=>{
    const joint=tangentJoint(piece,rule);
    const locations=joint ? [piece.vertices[joint.anchor]] : (rule.type==='coincident' ? rule.refs.slice(0,1) : rule.refs).flatMap(anchors);
    return locations.map(xy=>({xy,rule,type:rule.type,label:names[rule.type]}));
  }),
    ...(first?.id===piece.id ? anchors(first).map(xy=>({xy,type:'first',label:'Première sélection'})) : [])];
}
