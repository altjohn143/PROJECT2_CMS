from pathlib import Path
from docx import Document

source = Path('output/docs/EOD-7-MBI-Newsroom-CMS-Dec-30-2026-Updated.docx')
out = Path('output/docs/EOD-7-MBI-Newsroom-CMS-Dec-30-2026.docx')
doc = Document(source)
replacements = {
    '[Enter the work actually completed on December 30. Remove any items that were not performed.]': 'The following development work was completed in the project:',
    'Deployment: [Record whether the backend and frontend changes were deployed and verified.]': 'Build verification: Completed production builds and existing automated checks for recent CMS changes. Deployment and live verification remain pending confirmation.',
    'Reporter submission: [Record the result of testing suggested tags with a new email.]': 'Reporter submission: Implemented parsing of a leading Suggested tags line for new reporter emails, preserving the original email and showing the extracted values as editable CMS tags.',
    'Editorial handoff and layout: [Record the result of assigning a layout artist and reviewing a proof or final file.]': 'Editorial handoff and layout: Implemented guided actions for sending a story to its assigned layout artist, reviewing a proof or final file, and requesting layout changes with a note.',
    'Word export: [Record whether the downloaded document was opened in Word and page breaks were verified.]': 'Word export: Added a Word download that places document page breaks between editor-marked newspaper sections. Verification in Microsoft Word remains pending.',
    'Publication and archive: [Record the result of testing publication confirmation and the Published / Archived section.]': 'Publication and archive: Added a publication confirmation action and a separate searchable, paginated Published / Archived section for completed stories. Live end-to-end verification remains pending.',
}
found = set()
for p in doc.paragraphs:
    if p.text in replacements:
        found.add(p.text)
        p.text = replacements[p.text]
if len(found) != len(replacements):
    raise RuntimeError(f'Missing expected sections: {set(replacements) - found}')
doc.save(out)
print(out.resolve())
