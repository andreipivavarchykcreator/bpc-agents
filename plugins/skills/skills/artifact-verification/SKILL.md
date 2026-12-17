---
name: artifact-verification
description: Verify a created or edited deliverable against the requested scope, including a diagram's connections, a page's structure, a document's contents or a file in Git.
---
# Artifact verification

For an edit, inspect the original and identify what the user wants changed and a property they rely on that should survive. Carry those criteria forward when the user continues the same task. Update them when the user changes the scope.

Open the delivered version using an appropriate reader and exercise the property that matters. For an interactive diagram, trace a representative connection from its control to the destination in the rendered diagram. For a table template, check the columns and initial row count. After adding a row, check its section and that existing rows are intact. Choose checks that fit the actual request.

For self-contained HTML, [check-html.mjs](check-html.mjs) can check the local rendered page with the project's Playwright and Chromium. Run from the project directory and pass selectors from the actual artifact. For example, use `node <skill-dir>/check-html.mjs flow.html --click "#continue" --visible "#review:target"` or `node <skill-dir>/check-html.mjs page.html --visible "#requests table" --count "#requests tbody > tr" --equals 0`. The browser runs offline. An existing Playwright installation or Chromium executable can be selected with `AGENTS3_PLAYWRIGHT` or `AGENTS3_BROWSER`. For a page requiring remote assets or asynchronous data, use the project's normal preview and wait for its ready state.

Verify the agreed path and format. For a spreadsheet finding, identify the workbook, sheet and cell or row. For requested Git delivery, check the file in the commit and report its hash. When an external write has an uncertain outcome, read back its state before retrying.

Report the observed result. If only the source structure could be checked, say which interaction or rendered property still needs verification.
