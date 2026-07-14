import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ChangedFile, GitSnapshot } from './types.js';

const REF_PATTERN = /^(?!-)(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const GIT_TIMEOUT_MS = 3_000;
const MAX_BUFFER_BYTES = 1024 * 1024;

function resolveGitBinary(): string {
  const executableNames = process.platform === 'win32' ? ['git.exe', 'git.cmd', 'git.bat', 'git'] : ['git'];
  for (const directory of (process.env['PATH'] ?? '').split(path.delimiter)) {
    if (!directory) continue;
    for (const executable of executableNames) {
      const candidate = path.join(directory, executable);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        if (fs.statSync(candidate).isFile()) return fs.realpathSync(candidate);
      } catch {
        // Continue until a canonical executable is found.
      }
    }
  }
  throw new Error('Git executable not found on process startup PATH.');
}

const GIT_BINARY = resolveGitBinary();

function runGit(root: string, args: string[]): string {
  const result = spawnSync(GIT_BINARY, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER_BYTES,
    timeout: GIT_TIMEOUT_MS,
    windowsHide: true,
  });

  if (result.error) throw new Error(`Git failed: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = result.stderr.trim().split('\n')[0] || `exit ${result.status ?? 'unknown'}`;
    throw new Error(`Git failed: ${detail}`);
  }
  return result.stdout;
}

function parseStatus(output: string): ChangedFile[] {
  const records = output.split('\0').filter(Boolean);
  const files: ChangedFile[] = [];

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record || record.length < 4) continue;
    const status = record.slice(0, 2);
    const filePath = record.slice(3);
    files.push({ path: filePath, status, source: 'working-tree' });
    if (status.includes('R') || status.includes('C')) index += 1;
  }
  return files;
}

function parseNameStatus(output: string): ChangedFile[] {
  const records = output.split('\0').filter(Boolean);
  const files: ChangedFile[] = [];

  for (let index = 0; index < records.length; ) {
    const status = records[index++];
    const firstPath = records[index++];
    if (!status || !firstPath) break;
    if (status.startsWith('R') || status.startsWith('C')) {
      const destination = records[index++];
      if (destination) files.push({ path: destination, status, source: 'base-ref' });
    } else {
      files.push({ path: firstPath, status, source: 'base-ref' });
    }
  }
  return files;
}

export function gitSnapshot(root: string): GitSnapshot {
  try {
    runGit(root, ['rev-parse', '--is-inside-work-tree']);
    const branch = runGit(root, ['branch', '--show-current']).trim() || null;
    const changedFiles = parseStatus(runGit(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
    return { available: true, branch, dirty: changedFiles.length > 0, changedFiles };
  } catch {
    return { available: false, branch: null, dirty: false, changedFiles: [] };
  }
}

export function changesAgainst(root: string, baseRef?: string): ChangedFile[] {
  const workingTree = gitSnapshot(root);
  if (!workingTree.available) throw new Error('Configured root is not a Git repository.');
  if (!baseRef) return workingTree.changedFiles;
  if (!REF_PATTERN.test(baseRef)) throw new Error('Invalid baseRef. Use a branch, tag, or commit name without option syntax.');

  runGit(root, ['rev-parse', '--verify', '--end-of-options', `${baseRef}^{commit}`]);
  const committed = parseNameStatus(runGit(root, ['diff', '--name-status', '-z', '--find-renames', `${baseRef}...HEAD`]));
  const seen = new Set<string>();
  return [...committed, ...workingTree.changedFiles].filter((entry) => {
    const key = `${entry.source}:${entry.status}:${entry.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
