import test from "node:test";
import assert from "node:assert/strict";
import { editDescription, stepHistory } from "../web/project-history.js";

test("returning to an earlier edit and restoring a later one preserve intermediate states in order",()=>{
  const history={past:[0,1,2],future:[5,4],key:"drag"};
  assert.equal(stepHistory(history,3,-2),1);
  assert.deepEqual(history,{past:[0],future:[5,4,3,2],key:""});
  assert.equal(stepHistory(history,1,3),4);
  assert.deepEqual(history.past,[0,1,2,3]);
  assert.equal(stepHistory(history,4,15),5);
  assert.deepEqual(history.future,[]);
});

test("project history names an added or removed piece even when its seams change too",()=>{
  const piece={id:"p",name:"Parement",vertices:[]};
  const empty={settings:{customPieces:[],customSeams:[]}};
  const project={settings:{customPieces:[piece],customSeams:[{a:{pieceId:"p",edge:0},b:{pieceId:"p",edge:2}}]}};
  assert.equal(editDescription(empty,project),"Ajout · Parement");
  assert.equal(editDescription(project,empty),"Suppression · Parement");
  const renamed={settings:{...project.settings,customPieces:[{...piece,name:"Col"}]}};
  assert.equal(editDescription(project,renamed),"Renommage · Col");
});
