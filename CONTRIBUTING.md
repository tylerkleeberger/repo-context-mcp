# Contributing

Focused issues and pull requests are welcome.

Before proposing a new tool, explain why its output is repository context rather than general agent
authority. Changes that add writes, arbitrary source reads, project command execution, network access, or a
listening transport require an explicit threat-model revision.

Run:

```bash
npm ci
npm run check
npm pack --dry-run
```

Add a regression test for every boundary or redaction change. Use conventional commits and never include
credentials, private paths, customer identifiers, or proprietary repository fixtures.
