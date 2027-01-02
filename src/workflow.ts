import type { Stage } from "../server/models.js";

// Display groups only. Persisted states and authorization stay in the workflow policy.
export const production = [
  "Scoop Received", "For Review", "Under Editing", "Approved for Layout",
  "Layout In Progress", "For Proof Approval", "For Final Approval",
  "Ready for Publication", "Published / Archived",
] as const;
export const exceptions = ["Revision Requested", "Resubmitted", "Rejected", "Withdrawn"] as const;
export const workflowLabels = [...production, ...exceptions] as const;
export type WorkflowLabel = typeof workflowLabels[number];

export const displayStage: Record<Stage, WorkflowLabel> = {
  Received: "Scoop Received",
  "Pending Desk Assignment": "For Review",
  "Desk Review": "For Review",
  "Under Editing": "Under Editing",
  "Editorially Approved": "Approved for Layout",
  "Assigned to Layout": "Approved for Layout",
  "Layout In Progress": "Layout In Progress",
  "Layout Submitted": "For Proof Approval",
  "Final Review": "For Final Approval",
  "Ready for Publication": "Ready for Publication",
  "Published / Archived": "Published / Archived",
  "Revision Requested": "Revision Requested",
  "Resubmitted / Under Review": "Resubmitted",
  Rejected: "Rejected",
  Withdrawn: "Withdrawn",
};

export function matchingStages(label: WorkflowLabel) {
  return (Object.keys(displayStage) as Stage[]).filter(stage => displayStage[stage] === label);
}
