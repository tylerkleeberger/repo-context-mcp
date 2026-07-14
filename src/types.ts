export interface InstructionDocument {
  path: string;
  content: string;
  truncated: boolean;
}

export interface ManifestSummary {
  path: string;
  kind: string;
  sizeBytes: number;
}

export interface QualityCommand {
  concern: 'lint' | 'test' | 'typecheck' | 'build' | 'format' | 'security' | 'other';
  command: string;
  source: string;
}

export interface ChangedFile {
  path: string;
  status: string;
  source: 'working-tree' | 'base-ref';
}

export interface RiskSignal {
  key: string;
  level: 'high' | 'medium' | 'low';
  reason: string;
  files: string[];
}

export interface GitSnapshot {
  available: boolean;
  branch: string | null;
  dirty: boolean;
  changedFiles: ChangedFile[];
}

export interface RepositoryOverview {
  name: string;
  git: Pick<GitSnapshot, 'available' | 'branch' | 'dirty'>;
  instructionFiles: string[];
  manifests: ManifestSummary[];
  qualityCommands: QualityCommand[];
  limits: {
    readOnly: true;
    maxFileBytes: number;
    networkAccess: false;
  };
}
