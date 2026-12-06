import { Group } from "three";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";

// Each panel is exported at the coordinates shown in the viewport. Copy only
// the surface, since its children are editor-only outlines and wire overlays.
export function garmentObj(surfaces, pieces) {
  const group=new Group(), names=new Map(pieces.map(p=>[p.id,p.name]));
  for (const [id,{mesh,details}] of surfaces) {
    const panel=mesh.clone(false);
    panel.name=(names.get(id) || id).replace(/[\r\n\t#]+/g," ").trim();
    mesh.updateWorldMatrix(true,false);
    panel.matrixAutoUpdate=false; panel.matrix.copy(mesh.matrixWorld);
    group.add(panel);
    if (details) {
      const finishes=details.group.clone(true);
      const guides=[];
      finishes.traverse(node=>{
        if(node.userData.assemblyGuide)guides.push(node);
        if(node.userData.mountedAtOrigin)node.position.set(0,0,0);
      });
      for(const guide of guides)guide.removeFromParent();
      finishes.name=panel.name+" · finitions";
      finishes.visible=true;
      panel.add(finishes);
    }
  }
  if (!group.children.length) throw new Error("Place une pièce fermée pour exporter le vêtement.");
  group.updateMatrixWorld(true);
  return "# Lisière · unité : centimètre\n"+new OBJExporter().parse(group);
}
