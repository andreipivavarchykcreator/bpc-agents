---
name: architecture-review
description: Review a repository's architecture, module boundaries, dependencies and design risks.
---
# Architecture review

1. Identify the entry points, manifests and module boundaries. Trace the behavior the user cares about before expanding the search.
2. Follow the dependency direction and ownership of state. Inspect the actual callers and tests before concluding how a change affects them.
3. Prioritize findings by impact and cite the relevant path and line. Mark inferences and missing verification.
4. Recommend a small, ordered change that addresses the actual failure. State how to verify it.
