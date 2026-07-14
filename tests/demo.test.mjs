import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');

test('stdio demo negotiates and exercises the public MCP surfaces', () => {
  const result = spawnSync(process.execPath, ['scripts/demo.mjs'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(output.negotiated.tools.sort(), [
    'change_scope',
    'list_instructions',
    'quality_commands',
    'read_manifest',
    'repo_overview',
  ]);
  assert.equal(output.overview.limits.readOnly, true);
  assert.deepEqual(output.applicableInstructions, ['AGENTS.md']);
  assert.deepEqual(
    output.changeScope.riskSignals.map(({ key }) => key),
    ['security-boundary', 'data-migration'],
  );
  assert.match(output.promptPreview, /Review the policy change/);
});
