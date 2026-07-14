# Design

## Context provider, not agent runtime

MCP makes it easy to expose a generic shell and filesystem. That combination is already available in most
coding clients, usually with a host-level permission model. Re-implementing it here would widen authority
without adding domain meaning.

Repo Context MCP instead owns a narrower translation layer:

- repository conventions become an ordered instruction set;
- build manifests become structured quality commands;
- Git state becomes an explicit change boundary;
- path patterns become review-routing signals.

The client still reasons and requests actions. The server makes the inputs stable and inspectable.

## Why MCP instead of only a skill

A skill can tell one coding client how to orient itself. An MCP server gives any compatible client the same
validated operations and structured results. The boundary is implemented once, tested at the protocol
layer, and remains independent of a model's prompt-following quality.

This server is not an MCP gateway. It is one local stdio server that can be registered directly with a host
or cataloged behind an organization's gateway. The artifact demonstrates server authoring and a
gateway-compatible contract without pretending to implement fleet routing, authentication, or policy
centralization.

## Why path signals are deterministic

An authorization file does not prove an authorization defect. It does prove that a security review lens is
appropriate. This server reports only the latter. It avoids model calls, opaque scoring, and false precision.

## Why reads are allowlisted

Even a “read-only” arbitrary file tool can cross a repository boundary through absolute paths, traversal,
or symlinks. It can also return source the task never required. Named instruction files and discovered
manifests provide high-value context with a much smaller disclosure surface.

## Why stdio

The server is useful when the repository and MCP host share a machine. Stdio inherits the host's process
lifecycle and avoids ports, CORS, DNS rebinding, remote authentication, session storage, and deployment.
Those concerns belong in a different product with a different threat model.

## Evolution path

Potential additions must preserve the read-only boundary. Reasonable candidates include more manifest
parsers, resource templates for allowlisted instructions, and client-provided MCP roots. Arbitrary source
reads, project command execution, or remote HTTP transport require a new security review and should not be
smuggled in as convenience features.

The package includes official MCP Registry metadata, but registry publication does not change its local
trust model. The registry distributes metadata; the npm package remains the executable artifact.
