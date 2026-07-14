import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const projectRoot = path.resolve(import.meta.dirname, '..');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-context-demo-'));

function run(command, args) {
  const result = spawnSync(command, args, { cwd: fixture, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `${command} failed`);
}

function write(relativePath, contents) {
  const target = path.join(fixture, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

run('git', ['init', '-q', '-b', 'main']);
run('git', ['config', 'user.name', 'Demo User']);
run('git', ['config', 'user.email', 'demo@example.com']);
write('AGENTS.md', '# Repository instructions\n\nRun the project-native checks before handoff.\n');
write(
  'package.json',
  JSON.stringify(
    {
      name: 'mcp-demo-fixture',
      scripts: { lint: 'eslint .', test: 'node --test', build: 'tsc -p tsconfig.json' },
    },
    null,
    2,
  ),
);
write('src/index.ts', 'export const ready = true;\n');
run('git', ['add', 'AGENTS.md', 'package.json', 'src/index.ts']);
run('git', ['commit', '-qm', 'initial fixture']);
write('src/auth/policy.ts', 'export const canRead = (owner, actor) => owner === actor;\n');
write('prisma/migrations/001_add_policy.sql', 'ALTER TABLE policy ADD COLUMN enabled BOOLEAN;\n');

const client = new Client({ name: 'repo-context-demo', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(projectRoot, 'dist', 'index.js'), '--root', fixture],
  stderr: 'pipe',
});

try {
  await client.connect(transport);
  const tools = await client.listTools();
  const overview = await client.callTool({ name: 'repo_overview', arguments: {} });
  const instructions = await client.callTool({
    name: 'list_instructions',
    arguments: { targetPath: 'src/auth/policy.ts' },
  });
  const scope = await client.callTool({ name: 'change_scope', arguments: { baseRef: 'main' } });
  const commands = await client.callTool({ name: 'quality_commands', arguments: {} });
  const resource = await client.readResource({ uri: 'repo://overview' });
  const prompt = await client.getPrompt({
    name: 'prepare-repository-change',
    arguments: { task: 'Review the policy change', targetPath: 'src/auth/policy.ts' },
  });

  const output = {
    negotiated: {
      tools: tools.tools.map((tool) => tool.name),
      resource: resource.contents[0]?.uri,
      prompt: 'prepare-repository-change',
    },
    overview: overview.structuredContent?.overview,
    applicableInstructions: instructions.structuredContent?.instructions?.map(({ path: instructionPath }) => instructionPath),
    changeScope: scope.structuredContent,
    qualityCommands: commands.structuredContent?.commands,
    promptPreview: prompt.messages[0]?.content?.text?.split('\n').slice(0, 3).join('\n'),
  };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
} finally {
  await client.close();
  fs.rmSync(fixture, { recursive: true, force: true });
}
