from docx import Document
from pathlib import Path

source = Path('output/docs/EOD-7-MBI-Newsroom-CMS-Dec-30-2026-Draft.docx')
out = Path('output/docs/EOD-7-MBI-Newsroom-CMS-Dec-30-2026-Updated.docx')
doc = Document(source)
replacements = {
    '[Summarize confirmed results and identify work that remains pending.]': 'The project includes guided editorial handoff, layout review, newspaper page markers, a Word download, and a separate Published / Archived section. The latest changes passed the project build and existing automated checks. Deployment and end-to-end verification with Editor, Layout artist, and Management accounts remain pending confirmation. Outgoing reporter revision emails also remain queued until an email delivery integration is implemented.',
    '[Describe any issue encountered and the action taken, or state that no issue was reported.]': 'A confirmation overlay was reported without a visible dialog when sending a story to layout. The dialog was changed locally to display over the full browser window; the deployed behavior still needs verification. Gmail Apps Script quota restrictions also affected the original inbox, so a temporary inbox was used for a successful manual submission test.',
    '[List the next steps based on the actual test results.]': 'Verify the latest deployments, then test the complete flow from a new reporter email through suggested tags, editorial handoff, layout proof review, publication confirmation, and the Published / Archived list. Open a downloaded Word document to check continuation page breaks and investigate any remaining issues.',
}
for paragraph in doc.paragraphs:
    if paragraph.text in replacements:
        paragraph.text = replacements[paragraph.text]
doc.save(out)
print(out.resolve())
