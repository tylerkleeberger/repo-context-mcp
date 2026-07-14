import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createRepoContextServer } from '../dist/server.js';

function fixtureRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-context-protocol-'));
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: root });
  const credentialName = ['api', 'key'].join('_');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), `# Instructions\nNever publish ${credentialName}="actual-secret-value".\n`);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', scripts: { test: 'node --test', lint: 'eslint .' } }));
  return root;
}

test('MCP client can list and call tools, resources, and prompts', async () => {
  const root = fixtureRepository();
  const server = createRepoContextServer(root);
  const client = new Client({ name: 'repo-context-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  try {
    const tools = await client.listTools();
    assert.deepEqual(
      tools.tools.map((tool) => tool.name).sort(),
      ['change_scope', 'list_instructions', 'quality_commands', 'read_manifest', 'repo_overview'],
    );
    assert.ok(tools.tools.every((tool) => tool.annotations?.readOnlyHint === true));

    const overview = await client.callTool({ name: 'repo_overview', arguments: {} });
    assert.equal(overview.isError, undefined);
    assert.equal(overview.structuredContent.overview.name, path.basename(root));
    assert.equal(overview.structuredContent.overview.limits.readOnly, true);

    const instructionResult = await client.callTool({ name: 'list_instructions', arguments: { targetPath: '.' } });
    const serialized = JSON.stringify(instructionResult.structuredContent);
    assert.match(serialized, /AGENTS\.md/);
    assert.doesNotMatch(serialized, /actual-secret-value/);

    const rejected = await client.callTool({ name: 'list_instructions', arguments: { targetPath: '../' } });
    assert.equal(rejected.isError, true);

    const resource = await client.readResource({ uri: 'repo://overview' });
    assert.equal(resource.contents[0].mimeType, 'application/json');

    const prompt = await client.getPrompt({
      name: 'prepare-repository-change',
      arguments: { task: 'Add a safe endpoint', targetPath: '.' },
    });
    assert.match(prompt.messages[0].content.text, /repo_overview/);
  } finally {
    await client.close();
    await server.close();
  }
});

test('CLI help writes only to stderr so stdout remains protocol-safe', () => {
  const result = spawnSync(process.execPath, ['dist/index.js', '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /repo-context-mcp/);
});
