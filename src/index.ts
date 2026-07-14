#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createRepoContextServer } from './server.js';

interface CliOptions {
  root: string;
  help: boolean;
}

function parseArguments(arguments_: string[]): CliOptions {
  let root = process.env['REPO_ROOT'] ?? process.cwd();
  let help = false;

  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === '--help' || argument === '-h') {
      help = true;
      continue;
    }
    if (argument === '--root') {
      const value = arguments_[index + 1];
      if (!value) throw new Error('--root requires a directory path.');
      root = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${argument ?? ''}`);
  }
  return { root, help };
}

function usage(): string {
  return [
    'repo-context-mcp [--root <repository>]',
    '',
    'Read-only MCP server for structured local repository context.',
    'REPO_ROOT may be used instead of --root.',
  ].join('\n');
}

async function main(): Promise<void> {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    process.stderr.write(`${usage()}\n`);
    return;
  }

  const server = createRepoContextServer(options.root);
  const transport = new StdioServerTransport();
  process.stderr.write(`repo-context-mcp: serving ${options.root} over stdio (read-only)\n`);
  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unexpected startup failure.';
  process.stderr.write(`repo-context-mcp: ${message}\n`);
  process.exitCode = 1;
});
