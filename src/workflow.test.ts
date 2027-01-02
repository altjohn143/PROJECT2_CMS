import {expect,it} from "vitest";
import {stages} from "../server/models.js";
import {workflowLabels,matchingStages,production,exceptions} from "./workflow";

it("places every stored status in exactly one visible group",()=>{
  expect(production).toHaveLength(9);
  expect(exceptions).toHaveLength(4);
  expect(workflowLabels.flatMap(matchingStages).sort()).toEqual([...stages].sort());
  for(const label of workflowLabels) expect(matchingStages(label).length).toBeGreaterThan(0);
});
it("combines review and handoff states while keeping proof and final separate",()=>{
  expect(matchingStages("For Review")).toEqual(["Pending Desk Assignment","Desk Review"]);
  expect(matchingStages("Approved for Layout")).toEqual(["Editorially Approved","Assigned to Layout"]);
  expect(matchingStages("For Proof Approval")).toEqual(["Layout Submitted"]);
  expect(matchingStages("For Final Approval")).toEqual(["Final Review"]);
});
