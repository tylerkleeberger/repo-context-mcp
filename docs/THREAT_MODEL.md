# Threat model

## Scope

Repo Context MCP is a local stdio server launched by an MCP host to inspect one configured repository. It is
not a remote service and does not authenticate users independently; process launch is the authorization
boundary.

## Assets

- Files outside the configured repository
- Credentials accidentally present inside repository files
- Private source and diff contents not required by a tool response
- Integrity of the repository and working tree
- Integrity of the MCP stdout protocol stream
- Host availability and bounded resource use

## Trust boundaries

```text
untrusted tool arguments
        │
        ▼ Zod schema + length limits
MCP handler
        │
        ▼ RepositoryBoundary + allowlists
local filesystem / Git
        │
        ▼ size cap + redaction + structured serialization
MCP response
```

The MCP client and repository content are not assumed trustworthy. The local user who launches the process
is trusted to choose an appropriate root.

## Abuse cases and mitigations

| Abuse case | Mitigation | Residual risk |
|---|---|---|
| `../` or absolute-path traversal | Reject absolute input; resolve and compare against canonical root | Platform filesystem behavior outside supported Node targets |
| Symlink from the repository to a private file | Re-check containment after `realpath` | A file changed between checks and read on a hostile local filesystem |
| Arbitrary file exfiltration | Only instruction names and discovered manifests are readable | Those allowlisted files can still contain sensitive prose |
| Credential leakage from allowed files | Regex redaction for common tokens, assignments, private keys, and connection URIs | Novel secret formats or credentials embedded in ordinary prose |
| Prompt injection in repository instructions | Server instructions explicitly mark repository content untrusted; server exposes no action or network tool | A permissive MCP host may still let malicious prose influence other tools |
| Shell injection through `baseRef` | Strict ref grammar; canonical Git executable resolved once from startup PATH; `spawnSync` argument arrays; `shell` is never enabled | The launcher controls startup PATH and Git itself remains a complex local parser |
| Option injection through a leading dash | Ref grammar rejects leading `-`; verification uses `--end-of-options` | None known for the exposed Git calls |
| Denial through huge files | 128 KiB file cap, 1 MiB Git buffer, 3-second Git timeout | Repositories with extremely slow filesystem metadata operations |
| Denial through huge directory trees | Discovery stops after 500 directories or 10,000 entries and ignores common generated directories | Large relevant manifests beyond the cap are omitted |
| Repository mutation | No write API; fixed read-only Git subcommands; no project command execution | External processes can mutate concurrently |
| JSON-RPC corruption | Application diagnostics write only to stderr | Dependency bugs writing to stdout |
| Network exfiltration | No HTTP client or listening transport; no telemetry | Package installation itself uses the package manager network |

## Security invariants

1. Every filesystem read passes through `RepositoryBoundary`.
2. A manifest must be rediscovered and exactly allowlisted before it is read.
3. Tool arguments never become shell source.
4. Tool responses never intentionally contain arbitrary source or diff bodies.
5. The running server performs no writes or network calls.
6. stdout is reserved for MCP protocol messages.

## Verification

Automated tests create disposable repositories and attempt traversal, absolute reads, symlink escape, secret
disclosure, invalid Git refs, and real MCP calls. Run `npm run check` before release.
