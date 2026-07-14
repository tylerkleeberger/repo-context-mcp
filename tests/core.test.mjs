import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { RepositoryBoundary } from '../dist/boundary.js';
import { changesAgainst, gitSnapshot } from '../dist/git.js';
import {
  detectRiskSignals,
  discoverManifests,
  discoverQualityCommands,
  instructionPaths,
} from '../dist/project.js';
import { redactText } from '../dist/redact.js';

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'repo-context-mcp-'));
}

function run(cwd, command, args) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function gitRepository() {
  const root = temporaryDirectory();
  run(root, 'git', ['init', '-q', '-b', 'main']);
  run(root, 'git', ['config', 'user.name', 'Test User']);
  run(root, 'git', ['config', 'user.email', 'test@example.com']);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { lint: 'eslint .', test: 'node --test', build: 'tsc' } }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}');
  run(root, 'git', ['add', 'package.json', 'package-lock.json']);
  run(root, 'git', ['commit', '-qm', 'initial']);
  return root;
}

test('repository boundary rejects traversal and symlink escapes', () => {
  const root = temporaryDirectory();
  const outside = temporaryDirectory();
  fs.writeFileSync(path.join(root, 'inside.txt'), 'safe');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape.txt'));
  const boundary = new RepositoryBoundary(root);

  assert.equal(boundary.readText('inside.txt').content, 'safe');
  assert.throws(() => boundary.resolveExisting('../outside.txt'), /escapes/);
  assert.throws(() => boundary.resolveExisting('escape.txt'), /escapes/);
  assert.throws(() => boundary.resolveExisting(path.join(root, 'inside.txt')), /repository-relative/);
});

test('file reads enforce byte limits', () => {
  const root = temporaryDirectory();
  fs.writeFileSync(path.join(root, 'large.txt'), 'abcdefghij');
  const result = new RepositoryBoundary(root, 4).readText('large.txt');
  assert.equal(result.content, 'abcd');
  assert.equal(result.truncated, true);
  assert.equal(result.sizeBytes, 10);
});

test('redaction removes common credentials and connection strings', () => {
  const input = [
    `${['api', 'key'].join('_')}="super-secret-value"`,
    `${'postgresql'}://${'user'}:${'password'}@db.example.com/app`,
    `${'ghp'}_${'abcdefghijklmnopqrstuvwxyz123456'}`,
  ].join('\n');
  const output = redactText(input);
  assert.doesNotMatch(output, /super-secret-value|password@|ghp_/);
  assert.match(output, /REDACTED/);
});

test('instructions follow the directory hierarchy', () => {
  const root = temporaryDirectory();
  fs.mkdirSync(path.join(root, 'apps', 'web'), { recursive: true });
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'root');
  fs.writeFileSync(path.join(root, 'apps', 'CLAUDE.md'), 'apps');
  fs.writeFileSync(path.join(root, 'apps', 'web', 'index.ts'), 'export {};');
  const boundary = new RepositoryBoundary(root);
  assert.deepEqual(instructionPaths(boundary, 'apps/web/index.ts'), ['AGENTS.md', 'apps/CLAUDE.md']);
});

test('manifest discovery reports project-native quality commands', () => {
  const root = gitRepository();
  const boundary = new RepositoryBoundary(root);
  assert.deepEqual(discoverManifests(boundary).map((entry) => entry.path), ['package.json']);
  assert.deepEqual(
    discoverQualityCommands(boundary).map((entry) => entry.command),
    ['npm run lint', 'npm run test', 'npm run build'],
  );
});

test('Git scope reports working changes and rejects option-like refs', () => {
  const root = gitRepository();
  fs.mkdirSync(path.join(root, 'auth'));
  fs.writeFileSync(path.join(root, 'auth', 'policy.ts'), 'export const changed = true;');
  const snapshot = gitSnapshot(root);
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.branch, 'main');
  assert.equal(snapshot.dirty, true);
  assert.deepEqual(changesAgainst(root).map((entry) => entry.path), ['auth/policy.ts']);
  assert.throws(() => changesAgainst(root, '--help'), /Invalid baseRef/);
});

test('risk signals are deterministic and path-grounded', () => {
  const signals = detectRiskSignals(['src/auth/policy.ts', 'prisma/migrations/001.sql', 'package-lock.json']);
  assert.deepEqual(signals.map((signal) => signal.key), ['security-boundary', 'data-migration', 'dependency-surface']);
});
