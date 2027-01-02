from pathlib import Path
from docx import Document
from docx.shared import Inches, Pt

doc = Document()
section = doc.sections[0]
section.top_margin = section.bottom_margin = Inches(.8)
section.left_margin = section.right_margin = Inches(.9)
normal = doc.styles['Normal']
normal.font.name = 'Times New Roman'
normal.font.size = Pt(12)
normal.paragraph_format.space_after = Pt(7)
doc.add_heading('MALAYA BUSINESS INSIGHTS', 0)
doc.add_heading('End-of-Day Report 6', 1)
doc.add_paragraph('MBI Newsroom Content Management System\nDate: December 29, 2026\nPrepared by: John Matthew Z. Olano\nWork arrangement: Work from home')
doc.add_heading('Work objective', 2)
doc.add_paragraph('Improve the editorial-to-layout workflow and provide clearer tools for processing and organizing newspaper stories.')
doc.add_heading('Tasks completed', 2)
for item in [
    'Reporter suggested tags: Added backend parsing for a leading Suggested tags line in new submissions. Tags appear in the CMS while the original reporter email remains preserved.',
    'Newspaper page assignments: Added editor-inserted page markers, such as A1 and A3, and instructions for identifying a story continuation.',
    'Layout copy and export: Added controls for copying edited stories or individual page sections and downloading a Word document with page breaks between marked sections.',
    'Editorial handoff and review: Added guided actions for sending an assigned story to layout, reviewing proofs and final files, requesting changes with a note, and marking a story as published after confirmation.',
    'Workflow visibility: Changed the workflow board to a view-only progress board and added a Published / Archived section separate from incoming stories.',
    'Interface corrections: Improved the tags field and addressed the positioning of workflow confirmation dialogs.',
]: doc.add_paragraph(item, style='List Bullet')
doc.add_heading('Progress and remaining work', 2)
doc.add_paragraph('The changes were implemented in the project and the production build passed. Backend and frontend deployment and end-to-end verification with Editor, Layout artist, and Management accounts remain necessary. The Word export and confirmation dialogs should also be checked in the live environment.')
doc.add_heading('Issues and actions taken', 2)
doc.add_paragraph('A layout confirmation overlay was reported without a visible dialog. The dialog positioning was adjusted locally; confirmation on the deployed site remains pending. Original reporter email fonts and sizes are not retained by the existing plain-text ingestion process.')
doc.add_heading('Planned next workday', 2)
doc.add_paragraph('Deploy and test a complete story handoff, proof revision, final approval, publication record, and archive. Verify suggested tags with a new reporter email and inspect the downloaded Word document in Microsoft Word.')
doc.add_heading('Screenshot evidence', 2)
for label in ['Suggested reporter tags on the editor page', 'Newspaper page markers and editor instructions', 'Layout workspace and Word download', 'Guided handoff or final review', 'Published / Archived section']:
    p=doc.add_paragraph('[Insert screenshot: '+label+']')
    p.paragraph_format.space_after=Pt(18)
out=Path('output/docs/EOD-6-MBI-Newsroom-CMS-Dec-29-2026.docx')
out.parent.mkdir(parents=True,exist_ok=True)
doc.save(out)
print(out.resolve())
