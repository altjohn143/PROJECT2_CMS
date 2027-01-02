from pathlib import Path
from docx import Document
from docx.shared import Inches, Pt

doc = Document()
section = doc.sections[0]
section.top_margin = section.bottom_margin = Inches(.8)
section.left_margin = section.right_margin = Inches(.9)
doc.styles['Normal'].font.name = 'Times New Roman'
doc.styles['Normal'].font.size = Pt(12)
doc.add_heading('MALAYA BUSINESS INSIGHTS', 0)
doc.add_heading('End-of-Day Report 7 — Draft', 1)
doc.add_paragraph('MBI Newsroom Content Management System\nDate: December 30, 2026\nPrepared by: John Matthew Z. Olano\nWork arrangement: Work from home')
doc.add_heading('Work objective', 2)
doc.add_paragraph('Continue validation of the newsroom workflow and document the results of deployment and user testing.')
doc.add_heading('Tasks completed', 2)
doc.add_paragraph('[Enter the work actually completed on December 30. Remove any items that were not performed.]')
for item in ['Deployment: [Record whether the backend and frontend changes were deployed and verified.]', 'Reporter submission: [Record the result of testing suggested tags with a new email.]', 'Editorial handoff and layout: [Record the result of assigning a layout artist and reviewing a proof or final file.]', 'Word export: [Record whether the downloaded document was opened in Word and page breaks were verified.]', 'Publication and archive: [Record the result of testing publication confirmation and the Published / Archived section.]']:
    doc.add_paragraph(item, style='List Bullet')
doc.add_heading('Progress and remaining work', 2)
doc.add_paragraph('[Summarize confirmed results and identify work that remains pending.]')
doc.add_heading('Issues and actions taken', 2)
doc.add_paragraph('[Describe any issue encountered and the action taken, or state that no issue was reported.]')
doc.add_heading('Planned next workday', 2)
doc.add_paragraph('[List the next steps based on the actual test results.]')
doc.add_heading('Screenshot evidence', 2)
for item in ['Submission and suggested tags', 'Layout handoff or proof review', 'Word document page break', 'Published / Archived list']:
    p=doc.add_paragraph('[Insert screenshot if the activity was completed: '+item+']')
    p.paragraph_format.space_after=Pt(18)
out=Path('output/docs/EOD-7-MBI-Newsroom-CMS-Dec-30-2026-Draft.docx')
out.parent.mkdir(parents=True, exist_ok=True)
doc.save(out)
print(out.resolve())
