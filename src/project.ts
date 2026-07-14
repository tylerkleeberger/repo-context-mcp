import fs from 'node:fs';
import path from 'node:path';
import type { ManifestSummary, QualityCommand, RiskSignal } from './types.js';
import { RepositoryBoundary } from './boundary.js';

const MANIFESTS: ReadonlyArray<[string, string]> = [
  ['package.json', 'node'],
  ['pyproject.toml', 'python'],
  ['Cargo.toml', 'rust'],
  ['go.mod', 'go'],
  ['pom.xml', 'java-maven'],
  ['build.gradle', 'java-gradle'],
  ['build.gradle.kts', 'java-gradle'],
  ['Gemfile', 'ruby'],
  ['composer.json', 'php'],
  ['Makefile', 'make'],
];

const INSTRUCTION_NAMES = ['AGENTS.md', 'CLAUDE.md'] as const;
const IGNORED_DIRECTORIES = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.turbo']);
const MAX_DISCOVERY_DIRECTORIES = 500;
const MAX_DISCOVERY_ENTRIES = 10_000;

export function instructionPaths(boundary: RepositoryBoundary, targetPath = '.'): string[] {
  const target = boundary.resolveExisting(targetPath);
  const stat = fs.statSync(target);
  const targetDirectory = stat.isDirectory() ? target : path.dirname(target);
  const relativeDirectory = path.relative(boundary.root, targetDirectory);
  const segments = relativeDirectory ? relativeDirectory.split(path.sep) : [];
  const directories = [boundary.root];
  let current = boundary.root;

  for (const segment of segments) {
    current = path.join(current, segment);
    directories.push(current);
  }

  const results: string[] = [];
  for (const directory of directories) {
    for (const name of INSTRUCTION_NAMES) {
      const candidate = path.join(directory, name);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        results.push(boundary.relative(fs.realpathSync(candidate)));
      }
    }
  }

  const copilot = path.join(boundary.root, '.github', 'copilot-instructions.md');
  if (fs.existsSync(copilot) && fs.statSync(copilot).isFile()) results.push(boundary.relative(fs.realpathSync(copilot)));
  return [...new Set(results)];
}

export function discoverManifests(boundary: RepositoryBoundary, maxDepth = 3): ManifestSummary[] {
  const results: ManifestSummary[] = [];
  let visitedDirectories = 0;
  let inspectedEntries = 0;

  function visit(directory: string, depth: number): void {
    if (depth > maxDepth || results.length >= 50 || visitedDirectories >= MAX_DISCOVERY_DIRECTORIES) return;
    visitedDirectories += 1;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      inspectedEntries += 1;
      if (inspectedEntries > MAX_DISCOVERY_ENTRIES) return;
      if (entry.isSymbolicLink()) continue;
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) visit(absolutePath, depth + 1);
        continue;
      }
      const manifest = MANIFESTS.find(([name]) => name === entry.name);
      if (!manifest) continue;
      results.push({
        path: boundary.relative(absolutePath),
        kind: manifest[1],
        sizeBytes: fs.statSync(absolutePath).size,
      });
    }
  }

  visit(boundary.root, 0);
  return results.sort((left, right) => left.path.localeCompare(right.path));
}

function packageManager(boundary: RepositoryBoundary, manifestPath: string): string {
  let directory = path.dirname(boundary.resolveExisting(manifestPath));
  while (true) {
    if (fs.existsSync(path.join(directory, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(directory, 'yarn.lock'))) return 'yarn';
    if (fs.existsSync(path.join(directory, 'bun.lock')) || fs.existsSync(path.join(directory, 'bun.lockb'))) return 'bun';
    if (fs.existsSync(path.join(directory, 'package-lock.json'))) return 'npm';
    if (directory === boundary.root) break;
    directory = path.dirname(directory);
  }
  return 'npm';
}

function concernForScript(name: string): QualityCommand['concern'] {
  if (/lint|check:style/i.test(name)) return 'lint';
  if (/test|spec|e2e/i.test(name)) return 'test';
  if (/type.?check|check:types/i.test(name)) return 'typecheck';
  if (/build|compile/i.test(name)) return 'build';
  if (/format|prettier/i.test(name)) return 'format';
  if (/audit|security|secret/i.test(name)) return 'security';
  return 'other';
}

export function discoverQualityCommands(boundary: RepositoryBoundary): QualityCommand[] {
  const commands: QualityCommand[] = [];
  for (const manifest of discoverManifests(boundary)) {
    if (path.basename(manifest.path) === 'package.json') {
      try {
        const parsed = JSON.parse(boundary.readText(manifest.path).content) as { scripts?: Record<string, unknown> };
        const manager = packageManager(boundary, manifest.path);
        for (const [name, value] of Object.entries(parsed.scripts ?? {})) {
          if (typeof value !== 'string') continue;
          const concern = concernForScript(name);
          if (concern === 'other') continue;
          commands.push({ concern, command: `${manager} run ${name}`, source: `${manifest.path}#scripts.${name}` });
        }
      } catch {
        continue;
      }
    }

    if (manifest.kind === 'python') {
      const content = boundary.readText(manifest.path).content;
      if (/\[tool\.ruff/i.test(content)) commands.push({ concern: 'lint', command: 'ruff check .', source: manifest.path });
      if (/\[tool\.pytest/i.test(content)) commands.push({ concern: 'test', command: 'pytest', source: manifest.path });
      if (/\[tool\.mypy/i.test(content)) commands.push({ concern: 'typecheck', command: 'mypy .', source: manifest.path });
      if (/\[tool\.pyright/i.test(content)) commands.push({ concern: 'typecheck', command: 'pyright', source: manifest.path });
    }
    if (manifest.kind === 'go') commands.push({ concern: 'test', command: 'go test ./...', source: manifest.path });
    if (manifest.kind === 'rust') {
      commands.push({ concern: 'test', command: 'cargo test', source: manifest.path });
      commands.push({ concern: 'lint', command: 'cargo clippy --all-targets --all-features', source: manifest.path });
      commands.push({ concern: 'format', command: 'cargo fmt --check', source: manifest.path });
    }
  }

  const seen = new Set<string>();
  return commands.filter((command) => {
    if (seen.has(command.command)) return false;
    seen.add(command.command);
    return true;
  });
}

export function detectRiskSignals(paths: string[]): RiskSignal[] {
  const definitions: ReadonlyArray<[string, RiskSignal['level'], RegExp, string]> = [
    ['security-boundary', 'high', /(^|\/)(auth|security|permissions?|polic(?:y|ies))([/.]|$)/i, 'Authentication or authorization boundary changed.'],
    ['data-migration', 'high', /(^|\/)(migrations?|schema|prisma)([/.]|$)|\.sql$/i, 'Schema or migration files changed.'],
    ['secrets-config', 'high', /(^|\/)(\.env|secrets?|credentials?)([/.]|$)/i, 'Credential-adjacent configuration changed.'],
    ['dependency-surface', 'medium', /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|go\.sum|requirements.*\.txt)$/i, 'Dependency lock state changed.'],
    ['delivery-config', 'medium', /(^|\/)(\.github\/workflows|Dockerfile|docker-compose|terraform|infra)([/.]|$)/i, 'Build, deployment, or infrastructure configuration changed.'],
    ['public-contract', 'medium', /(^|\/)(openapi|api|proto|contracts?)([/.]|$)/i, 'A public or cross-service contract may have changed.'],
  ];

  return definitions.flatMap(([key, level, pattern, reason]) => {
    const files = paths.filter((filePath) => pattern.test(filePath));
    return files.length > 0 ? [{ key, level, reason, files }] : [];
  });
}
