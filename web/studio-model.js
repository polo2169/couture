import { makeProject } from "./project";
import { dimensions } from "./mannequin-measurements.js";
import { skirtSettings } from "./studio-skirt.js";
import { jacketSettings, shirtSettings } from "./studio-shirt.js";
import { teeSettings } from "./studio-tee.js";

const tenth = value => Math.round(value * 10) / 10;

export const studioTemplates = {
  tee: {name:"Tee-shirt à manches courtes",draw:teeSettings},
  shirt: {name:"Chemise à poignets",draw:shirtSettings},
  jacket: {name:"Veste zippée",draw:jacketSettings},
  top: {name:"Débardeur d’étude"},
  skirt: {name:"Jupe évasée",draw:skirtSettings},
  blank: {name:"Patron libre"},
};

export function studioProject(source, template = "top") {
  const base = template === true ? studioTemplates.blank : studioTemplates[template] ?? studioTemplates.top;
  const project = makeProject(base.name, "custom", source);
  project.settings.studio = true;
  if (base === studioTemplates.blank) return project;
  if (base.draw) {
    Object.assign(project.settings, base.draw(dimensions(project)));
    return project;
  }
  // Two full-width tank pieces in centimetres. Their edge numbers survive
  // a vertex move so that the shoulders and side seams stay attached.
  const {chest, hip, shoulder, hpsToWaistBack} = dimensions(project);
  const width = (chest + 8) / 2, hem = (Math.max(hip, chest) + 10) / 2;
  const rise = hpsToWaistBack * .49, height = hpsToWaistBack * 1.4;
  const tip = shoulder * .41, neck = shoulder * .235;
  function panel(id, name, drop) {
    const vertices = [
      [-hem/2,height], [-width/2,rise], [-tip,1.3], [-neck,0],
      [neck,0], [tip,1.3], [width/2,rise], [hem/2,height],
    ].map(point => point.map(tenth));
    return {id, name, closed: true, quantity: 1, vertices, curves: {
      1: [-tenth(tip*.87), tenth(rise*.77)],
      3: [0,tenth(drop*2)],
      5: [tenth(tip*.87), tenth(rise*.77)],
    }};
  }
  function seam(front, back) {
    return {a: {pieceId: "front", edge: front}, b: {pieceId: "back", edge: back}};
  }
  Object.assign(project.settings, {
    color: "#62867c",
    customPieces: [panel("front","Devant",neck*.77), panel("back","Dos",neck*.25)],
    customMounts: {
      front: {face:"front", level:"shoulder", x:0, y:0, ease:2},
      back: {face:"back", level:"shoulder", x:0, y:0, ease:2},
    },
    customSeams: [seam(0,6), seam(2,4), seam(4,2), seam(6,0)],
  });
  return project;
}
