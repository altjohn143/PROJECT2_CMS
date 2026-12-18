export type Role = 'editor' | 'layout' | 'management' | 'admin'
export type Stage = 'Received' | 'Desk Review' | 'Under Editing' | 'Revision Requested' | 'Editorially Approved' | 'Assigned to Layout' | 'Layout In Progress' | 'Final Review' | 'Ready for Publication'
export type Story = { id: string; headline: string; desk: string; reporter: string; received: string; stage: Stage; priority: 'High'|'Normal'|'Low'; body: string; assignee?: string; attachments: number; comments: { author: string; text: string; time: string }[]; versions: number }
export const stages: Stage[] = ['Received','Desk Review','Under Editing','Revision Requested','Editorially Approved','Assigned to Layout','Layout In Progress','Final Review','Ready for Publication']
export const people = [
  { id: 'u1', name: 'Mara Santos', role: 'editor' as Role, initials: 'MS' },
  { id: 'u2', name: 'Luca Reyes', role: 'layout' as Role, initials: 'LR' },
  { id: 'u3', name: 'Ana Dela Cruz', role: 'management' as Role, initials: 'AD' },
  { id: 'u4', name: 'Ivo Lim', role: 'admin' as Role, initials: 'IL' },
]
export const stories: Story[] = [
  { id:'ST-1042', headline:'Port congestion eases as holiday cargo clears', desk:'Business', reporter:'Eli Navarro', received:'Today, 08:42', stage:'Desk Review', priority:'High', body:'Port operators reported a gradual easing of container backlogs on Thursday after a coordinated clearance effort. Industry groups said the next two weeks will determine whether the improvement holds.', assignee:'Mara Santos', attachments:4, comments:[{author:'Mara Santos', text:'Verify the latest container dwell-time figure with the port authority.', time:'09:18'}], versions:1 },
  { id:'ST-1041', headline:'Cebu exporters seek wider cold-chain capacity', desk:'Markets', reporter:'Rina Lopez', received:'Yesterday, 16:15', stage:'Under Editing', priority:'Normal', body:'Exporters in Cebu are asking for new cold-storage investments as higher-value food shipments grow. The group said capacity remains uneven outside major ports.', assignee:'Mara Santos', attachments:2, comments:[], versions:3 },
  { id:'ST-1039', headline:'Bank lending growth keeps steady pace in November', desk:'Finance', reporter:'Dante Cruz', received:'Yesterday, 10:31', stage:'Editorially Approved', priority:'Normal', body:'Bank lending expanded at a steady rate in November, supported by consumer and business borrowing, according to preliminary figures.', assignee:'Luca Reyes', attachments:1, comments:[{author:'Mara Santos', text:'Approved for layout after final headline check.', time:'Yesterday'}], versions:4 },
  { id:'ST-1037', headline:'Solar cooperative funds first community microgrid', desk:'Enterprise', reporter:'May Salazar', received:'Mon, 14:02', stage:'Assigned to Layout', priority:'Low', body:'A cooperative has secured financing for a solar microgrid intended to serve a remote community in Negros.', assignee:'Luca Reyes', attachments:6, comments:[], versions:2 },
  { id:'ST-1034', headline:'Manufacturing outlook improves for second quarter', desk:'Business', reporter:'Jo Ramos', received:'Mon, 09:10', stage:'Ready for Publication', priority:'Normal', body:'Manufacturers expect stronger demand in the second quarter as inventories normalize, a new sector survey shows.', attachments:3, comments:[], versions:5 },
]
export function canMove(role: Role, current: Stage, next: Stage) {
  const i = stages.indexOf(current), n = stages.indexOf(next)
  if (role === 'admin') return Math.abs(n-i) <= 1
  if (role === 'editor') return Math.abs(n-i) <= 1 && n <= stages.indexOf('Assigned to Layout')
  if (role === 'layout') return current === 'Assigned to Layout' && next === 'Layout In Progress'
  return false
}
