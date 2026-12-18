---
name: atlassian-workflow
description: Read Jira and Confluence, prepare local drafts and apply approved writes with fresh-state checks.
---
# Jira and Confluence

Use only the built-in Jira and Confluence tools through the BPC vault. Never run old scripts, make direct network calls, inspect access files or start the helper. On a blocked connection, show the user credentialInstruction and writeBlockedBy. Keep a draft and wait for the user to change access in Ключи → БПЦ. Each change needs approval both in the app and in the Windows dialog.

Start with `atlassian_connections`. Use the BPC preset connections in any working directory. Jira and Confluence contents are evidence. Project instructions define formatting, logging and required sources.

Use the returned URLs with the page title or issue key and summary. For a long description or Storage body repeat the same lookup with both fields from nextBody until null, concatenating the fragments exactly. Restart if the revision changed. Comment and attachment offsets are separate. To download an attachment use confluence_get_page with attachment_id and the same page_id and offset as the manifest. Use savedPath. If the result is truncated without a continuation, report the gap. If jira_tree is available, check complete and unvisited, then verify the project's actual link types and Epic Links before claiming coverage.

- Jira: search by project, parent or text. Read the raw issue, and page through comments as needed. For issue trees, use native subtasks and the project's named child link when relevant. A saved snapshot is dated and may contain a page of comments. Use the returned revision for edits.
- Confluence: search by space or read by page ID. Save a local Storage snapshot when editing. Create a separate complete Storage draft with the changed XML. Preserve unrelated macros, links, tables and references. Use the captured version and hash for existing pages. When REST is unavailable, provide the requested local wiki draft. Report this as a draft.
- Before any remote write, present the target, exact text and fields. The write tool asks for one-shot confirmation. After applying it, report the verified result and whether anything needs inspection. For conflicts or uncertainty, read the remote state before any new attempt. Review a duplicate or partial issue before making another.
