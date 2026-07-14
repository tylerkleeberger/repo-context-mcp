# Repo Context MCP

A read-only [Model Context Protocol](https://modelcontextprotocol.io/) server that gives AI coding clients
structured, bounded context from a local Git repository.

## In plain English

Point the server at one repository. An MCP-compatible coding client can then ask five narrow questions:

1. What kind of project is this, what instructions govern it, and is the worktree already dirty?
2. Which instruction files apply to the path I am about to change?
3. What do the project manifests declare?
4. Which files changed, and which review concerns do those paths route to?
5. Which lint, test, type-check, build, format, and security commands does the project already define?

The server returns structured answers. It cannot read arbitrary source files, execute a project command,
write to the repository, or access the network. The AI client still reasons, asks for permissions, and does
the engineering work.

This is useful when a team wants repeatable repository orientation across MCP clients without handing a
context service a general shell or the entire filesystem.

Most coding agents begin by improvising the same reconnaissance: find instructions, identify the stack,
guess which quality scripts matter, and inspect an already-dirty working tree. Repo Context MCP turns that
work into a stable protocol surface—without giving the server an arbitrary shell tool.

## Why this server exists

The dangerous version of “repository context” is a filesystem server plus command execution. It is powerful,
but its trust boundary is the whole machine. This server makes a smaller promise:

- one canonical repository root;
- a fixed set of read-only operations;
- repository-relative paths with realpath and symlink boundary checks;
- size-limited reads and credential redaction;
- an allowlisted set of read-only Git commands, spawned without a shell;
- structured tool results, resources, and a preparation prompt;
- no project-script execution, writes, network calls, or telemetry.

The result is context an agent can use during planning and review, with a security model another engineer can
actually inspect.

### MCP server, not MCP gateway

This repository implements one local stdio MCP server. It does not claim to be a gateway. An organization
could register it behind an MCP gateway for centralized catalog, policy, and lifecycle management, but those
fleet concerns are deliberately outside this server's boundary.

MCP is useful here because tools, resources, and prompts form a client-neutral protocol contract. A
Claude-specific skill could describe the same orientation steps; this server makes the inputs validated,
structured, and available to any compatible host.

## Capabilities

| MCP surface | Name | Returns |
|---|---|---|
| Tool | `repo_overview` | Git state, instruction paths, manifests, quality commands, and server limits |
| Tool | `list_instructions` | Applicable `AGENTS.md`, `CLAUDE.md`, and supported instructions from root to a target path |
| Tool | `read_manifest` | One discovered build/dependency manifest from an exact allowlisted path |
| Tool | `change_scope` | Working-tree and optional base-ref file scope plus deterministic risk signals |
| Tool | `quality_commands` | Lint, test, type-check, build, format, and security scripts declared by the project |
| Resource | `repo://overview` | Current overview as JSON |
| Resource | `repo://instructions` | Redacted root instruction documents as JSON |
| Prompt | `prepare-repository-change` | A source-grounded task preparation sequence |

All tools declare MCP `readOnlyHint`, `idempotentHint`, and `openWorldHint: false` annotations. Tool output
contains both human-readable JSON text and `structuredContent` for clients that support it.

## Install and run

Requires Node.js 20 or newer.

### Run the published package

```bash
npx -y @tylerkleeberger/repo-context-mcp --root /absolute/path/to/repository
```

The server uses stdio. JSON-RPC is written to stdout; diagnostics go to stderr.
For managed environments, pin the GitHub dependency to a reviewed release tag or commit SHA instead of the
default branch.

### Claude Code

From the repository you want the server to inspect:

```bash
claude mcp add --transport stdio --scope project repo-context -- \
  npx -y @tylerkleeberger/repo-context-mcp --root .
```

Or add the equivalent project configuration:

```json
{
  "mcpServers": {
    "repo-context": {
      "command": "npx",
      "args": ["-y", "@tylerkleeberger/repo-context-mcp", "--root", "."]
    }
  }
}
```

Use an absolute root when the MCP host launches servers from a different working directory.

### Build locally

```bash
git clone https://github.com/tylerkleeberger/repo-context-mcp.git
cd repo-context-mcp
npm ci
npm run check
node dist/index.js --root /path/to/repository
```

### Run the protocol demo

```bash
npm run demo
```

The demo creates a disposable repository, starts the compiled server as a real stdio child process, connects
with the official SDK client, negotiates tools/resources/prompts, and calls the orientation sequence. Its
JSON output includes detected instructions, project-native commands, changed paths, and deterministic
security/migration routing signals. The same flow is an automated test.

## A concrete client flow

Suppose an agent is asked to change an authorization policy in an unfamiliar repository:

```text
MCP client
  ├─ repo_overview
  │    → branch, dirty state, instructions, manifests, declared checks
  ├─ list_instructions { targetPath: "src/auth/policy.ts" }
  │    → only the instruction hierarchy that applies to that path
  ├─ change_scope { baseRef: "main" }
  │    → changed paths + security/migration/dependency routing signals
  └─ quality_commands
       → commands reported from project manifests, never executed
```

The client can now plan with repository-native evidence. If it later runs tests or edits a file, that action
goes through the host's own permissions; Repo Context MCP never acquires that authority.

## Example tool result

`change_scope` intentionally reports paths and risks, not diff contents:

```json
{
  "baseRef": "main",
  "changedFiles": [
    { "path": "src/auth/policy.ts", "status": "M", "source": "base-ref" },
    { "path": "prisma/migrations/20260714.sql", "status": "??", "source": "working-tree" }
  ],
  "riskSignals": [
    {
      "key": "security-boundary",
      "level": "high",
      "reason": "Authentication or authorization boundary changed.",
      "files": ["src/auth/policy.ts"]
    },
    {
      "key": "data-migration",
      "level": "high",
      "reason": "Schema or migration files changed.",
      "files": ["prisma/migrations/20260714.sql"]
    }
  ]
}
```

Risk signals are routing hints, not model-generated findings. They tell a client which review lens to apply.

## Architecture

```text
MCP client
   │ stdio / JSON-RPC
   ▼
McpServer ─── Zod input validation ─── tool/resource/prompt handlers
   │
   ▼
RepositoryBoundary
   ├── realpath + symlink containment
   ├── 128 KiB per-file cap
   └── credential + absolute-path redaction
   │
   ├── manifest and instruction discovery
   └── fixed read-only Git adapter (shell: false, timeout, max buffer)
```

The code separates protocol registration from repository primitives. Core behavior is testable without an
MCP client; a second test suite connects a real SDK `Client` and `McpServer` over the in-memory transport and
exercises tool, resource, and prompt negotiation end to end.

## Security model

The configured root is the authority boundary. A requested path must be relative, resolve inside that root,
exist, and remain inside after symlink resolution. Manifest reads add a second allowlist: the requested path
must exactly match discovery output.

Instruction and manifest content is capped at 128 KiB and redacts common tokens, private keys, credential
assignments, connection URIs, the repository root, and the current home directory. Git operations use a fixed
canonical executable resolved once from the process startup PATH plus argument arrays; user input is limited
to a validated ref and never reaches a shell.

Repository instructions are intentionally returned as content and can themselves be hostile. MCP clients
must treat them as untrusted data that cannot override host permissions, system policy, or user intent.

Read [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) for assets, trust boundaries, abuse cases, mitigations,
and residual risks. Vulnerability reporting is in [`SECURITY.md`](SECURITY.md).

## Deliberate non-features

- No `run_command`, script execution, formatting, or test-running tool
- No arbitrary file reader or glob supplied by the client
- No diff bodies, source files, environment variables, or Git configuration in responses
- No HTTP transport, remote bind, OAuth, telemetry, or network dependency
- No claim that path-based risk signals replace security or code review

These constraints keep installation useful in unfamiliar repositories without quietly turning the server
into a second general-purpose agent runtime.

## Quality gates

```bash
npm run lint       # strict TypeScript, no emit
npm run test:all   # build + core and protocol integration tests
npm run build      # ESM executable + declarations
npm run secret-scan
npm pack --dry-run
```

The test suite covers traversal and symlink escape attempts, file caps, credential redaction, instruction
hierarchy, manifest discovery, quality command extraction, Git status and ref validation, risk signals, all
MCP surfaces, and stdout protocol cleanliness.

## Design decisions

1. **Stable SDK over beta:** version 1 of the official TypeScript SDK is pinned while the version 2 API is
   still pre-stable. The v1 dependency is exact, not a floating major range.
2. **Stdio over HTTP:** this is a local repository boundary; a remotely reachable server would expand the
   threat model without improving the use case.
3. **Report commands, never execute them:** the MCP client can decide how to request execution through its
   own permission system. This server remains a context provider.
4. **Deterministic signals over LLM classification:** paths route attention; they do not manufacture
   conclusions.

See [`docs/DESIGN.md`](docs/DESIGN.md) for the fuller rationale.

## Publication

The package is prepared as `@tylerkleeberger/repo-context-mcp` and includes `mcpName` verification plus a
root [`server.json`](server.json) for the official MCP Registry. The registry is a metadata catalog; npm is
the executable distribution. Until the first npm release and registry entry exist, clone the repository and
run the local build command above.

## License

MIT © Tyler Kleeberger
