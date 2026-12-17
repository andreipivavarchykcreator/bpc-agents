---
name: requirements-breakdown
description: Convert a specification or approved epic text into traceable local issue drafts.
---
# Requirements breakdown

Select the project's ticket format first. For a redesign, compare the proposed work with previous implementation tasks, published flows and the full design inventory on each platform. Trace non-visual behaviour such as validation, audit, scheduled jobs and integrations separately. Map shared components to their owner and to the tasks integrating them. Keep verbatim source extracts in the supporting analysis when the target template calls for short functional acceptance criteria.

Choose the starting source from the request. For a supplied document, use that revision, its relevant attachments and the project's issue template. For a split of an existing epic, use its latest raw description or the user-approved snapshot. Use the requested scope, without opening an unrelated history, other specifications or coverage assessment by default.

1. Inventory requirement IDs, sections and decisions. Keep version and source references beside each item. Record which edition the drafts follow.
2. Group by feature or flow. Put editable implementation tasks under the feature using the workspace conventions. Use the requested epic granularity from the project profile, not a fixed one-epic template.
3. Copy approved acceptance criteria and epic fragments verbatim. Preserve bullets, qualifiers, formatting, unicode characters and relevant attributed notes. One source list item stays one output line; do not merge Outcome bullets into prose. Keep any added analysis outside the issue draft. Short status marks in tickets stay brief with a section reference; they are not a substitute for verbatim AC.
4. Check that each source requirement has a destination or is explicitly outside the requested scope. Do not park uncovered lines only in an epic body when the workspace treats the epic as a hierarchy node. Leave unresolved homeless lines in the analysis file and ask when needed.
5. Review the for-delivery text and fields against the workspace template. Write clearly named draft files in the project. Include a short mapping from requirement ID or section to draft. Report the paths. Jira submission is a separate user-confirmed action.
