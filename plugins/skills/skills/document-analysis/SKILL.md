---
name: document-analysis
description: Extract and compare evidence from reports, PDFs, spreadsheets and presentations.
---
# Document analysis

Inspect the relevant pages, sections or sheets. Keep units, currencies, dates and the source version attached to extracted facts. Cite useful figures by page, heading or sheet and cell. Describe missing or unreadable sections and reconcile conflicting totals before drawing conclusions. If asked to compare versions, separate factual changes from renamed or moved material.

## New specification

Before quoting requirements, identify the selected file, revision number, Revision History entry, approval or signature status, and referenced attachments (R1/R2 and others). Treat signed edition, latest local draft, Jira breakdown version and published Confluence state as different artefacts until the user binds them. A newer date alone does not override a signed or agreed edition.

Read the requested revision and relevant attachments. Use Jira history, older versions and design comparisons only when the requested scope calls for them. If the user placed a document and asked to analyse it, stay inside that document and its named attachments unless they ask for history or a version diff. A clarification question should include the relevant section and exact source wording.

## Coverage and DOCX

For coverage analysis, check three kinds of evidence independently: existing UI and flow, configuration mechanism, and available contracts and actual data. Cite the applicable version of each source and describe which layer is missing or unproven. Preserve findings and assumptions in the analysis and link confirmed evidence when preparing work items.

For DOCX, use the available document extraction tool. If tracked changes, Word comments or embedded objects are not exposed by that tool, inspect the OOXML parts or state that they could not be verified. Check whether struck-through or deleted tracked text belongs to the selected scope. For PDF, verify that extracted text is readable and use the available renderer or OCR for scanned pages. Identify any pages you could not verify. Check diagrams and embedded media when the extracted text leaves a section empty.
