import { hasFullAccess } from '../src/access.js'
import type { Role, Stage } from './models.js'
export const transitions: Record<Stage, Partial<Record<Stage, Role[]>>> = {
 'Received':{'Pending Desk Assignment':['editor','admin']}, 'Pending Desk Assignment':{'Desk Review':['editor','admin']}, 'Desk Review':{'Under Editing':['editor'],'Revision Requested':['editor'],'Rejected':['editor','admin']}, 'Under Editing':{'Revision Requested':['editor'],'Editorially Approved':['editor']}, 'Revision Requested':{'Resubmitted / Under Review':['editor','admin']}, 'Resubmitted / Under Review':{'Under Editing':['editor'],'Editorially Approved':['editor'],'Rejected':['editor','admin']}, 'Editorially Approved':{'Assigned to Layout':['editor']}, 'Assigned to Layout':{'Layout In Progress':['layout']}, 'Layout In Progress':{'Layout Submitted':['layout']}, 'Layout Submitted':{'Final Review':['editor','executive']}, 'Final Review':{'Ready for Publication':['editor','executive'],'Revision Requested':['editor','executive']}, 'Ready for Publication':{'Published / Archived':['editor','executive']}, 'Published / Archived':{}, 'Rejected':{}, 'Withdrawn':{}
}
export const canTransition=(role:Role,from:Stage,to:Stage)=> {
  const allowed = transitions[from]?.[to]
  return Boolean(allowed?.length && (hasFullAccess(role) || allowed.includes(role)))
}
