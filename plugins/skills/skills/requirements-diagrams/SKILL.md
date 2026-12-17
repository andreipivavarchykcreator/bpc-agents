---
name: requirements-diagrams
description: Analyze, create, edit, repair, and verify diagrams from code, requirements, screenshots, or existing files, including PlantUML, Mermaid, and draw.io.
---
# Requirements diagrams

When a document contains both a source diagram and a working copy, identify which one the user wants changed. Preserve the reference diagram and the agreed boundary of the working copy. Verify the edited source, exported preview and surrounding text together. Check the published viewer when available, since a macro may render only in the editor.

Choose the format from the request. For edits, keep the source format by default. Use a renderer that supports the chosen format and prefer the project's existing toolchain.

- **Analyze.** Identify the diagram type and trace the relevant paths, actors, decisions, and outcomes. Tie findings to source lines or visible elements. Mark uncertain links and labels when an image is ambiguous.
- **Create.** Derive the nodes, relationships, and branches from the supplied material. Choose a diagram type that fits the material and validate that the result covers the requested flows. Keep the native source editable when the format supports it.
- **Edit or repair.** Capture the original structure before editing. Preserve labels, directions, branch conditions, order, and nesting except where the requested change requires otherwise. Confirm a reported source defect against the original. When multiple defects are present, prioritize the ones that block rendering or change meaning.
- **Verify.** Check the final source and render when the task calls for a visual result. Inspect the actual artifact for layout, readability, and requested styling. Investigate the specific remaining discrepancy and report any requirement that remains unverified. Keep temporary files outside the deliverable directory.

- **Supplied PlantUML.** Keep the requested output in PlantUML. Preserve participants, branches, nesting, messages and arrow directions unless the user asks for changes. Use the project's renderer if specified. Otherwise check `PLANTUML_JAR`, the Agents runtime's `../tools/plantuml-1.2026.10.jar` relative to `DSH_HOME`, and the local `plantuml` command in one shell call. Use Java for a JAR. Render the final source with the first available renderer and inspect the final PNG for the requested styling. If validation fails, make a targeted correction based on the error and rerender. Use the user's fallback if the renderer is unavailable. Keep temporary files outside the deliverable directory.
- **Flow from supplied screens.** Follow [flow.drawio](flow.drawio). Preserve the supplied screens and labels. Use existing images, arranging them into the requested sequence with annotated connectors. Apply only the named changes. Cite the screen version and requirement behind each change.
- **Rules from a document.** Follow [rules.drawio](rules.drawio). Show the relevant entities and relationships, with named fields, allowed values and keys where the sources support them. Write each condition as concrete field comparisons and the corresponding outcome. Preserve exact quotations with section references. Include coverage comparison when requested.

For draw.io deliverables, save a native editable .drawio file. Keep text and connectors editable. For supplied images, embed local PNG/JPEG/SVG as image cells when a self-contained file is needed. Escape XML attributes and ensure every connector's source and target resolve to existing cells. Validate the XML and inspect the canvas or report the validation available.
