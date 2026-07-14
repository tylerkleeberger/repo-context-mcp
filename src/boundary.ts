import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_MAX_FILE_BYTES = 128 * 1024;

export class RepositoryBoundary {
  readonly root: string;
  readonly maxFileBytes: number;

  constructor(root: string, maxFileBytes = DEFAULT_MAX_FILE_BYTES) {
    const canonical = fs.realpathSync(path.resolve(root));
    if (!fs.statSync(canonical).isDirectory()) {
      throw new Error('Repository root must be a directory.');
    }
    this.root = canonical;
    this.maxFileBytes = maxFileBytes;
  }

  get name(): string {
    return path.basename(this.root);
  }

  resolveExisting(relativePath: string): string {
    if (!relativePath || relativePath.includes('\0') || path.isAbsolute(relativePath)) {
      throw new Error('Path must be a non-empty repository-relative path.');
    }

    const candidate = path.resolve(this.root, relativePath);
    this.assertInside(candidate);
    const canonical = fs.realpathSync(candidate);
    this.assertInside(canonical);
    return canonical;
  }

  relative(absolutePath: string): string {
    this.assertInside(absolutePath);
    const relativePath = path.relative(this.root, absolutePath);
    return relativePath || '.';
  }

  readText(relativePath: string): { content: string; truncated: boolean; sizeBytes: number } {
    const absolutePath = this.resolveExisting(relativePath);
    const stat = fs.statSync(absolutePath);
    if (!stat.isFile()) throw new Error(`Not a file: ${relativePath}`);

    const bytesToRead = Math.min(stat.size, this.maxFileBytes);
    const descriptor = fs.openSync(absolutePath, 'r');
    try {
      const buffer = Buffer.alloc(bytesToRead);
      fs.readSync(descriptor, buffer, 0, bytesToRead, 0);
      return {
        content: buffer.toString('utf8'),
        truncated: stat.size > this.maxFileBytes,
        sizeBytes: stat.size,
      };
    } finally {
      fs.closeSync(descriptor);
    }
  }

  sanitizeContent(content: string): string {
    return content
      .replaceAll(this.root, '<REPO>')
      .replaceAll(os.homedir(), '<HOME>');
  }

  private assertInside(candidate: string): void {
    const relativePath = path.relative(this.root, candidate);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new Error('Path escapes the configured repository root.');
    }
  }
}
