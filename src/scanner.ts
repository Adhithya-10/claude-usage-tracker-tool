import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calculateCostUsd } from './pricing.js';
import type { ScanResult, TokenUsage, UsageEntry } from './types.js';

interface RawUsageObj {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens_details?: {
    thinking_tokens?: number;
  };
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  };
}

interface RawLogLine {
  timestamp?: string;
  sessionId?: string;
  cwd?: string;
  requestId?: string;
  entrypoint?: string;
  isSidechain?: boolean;
  message?: {
    id?: string;
    model?: string;
    usage?: RawUsageObj;
  };
}

const APP_LABEL_MAP: Record<string, string> = {
  cli: 'Claude Code CLI',
  'claude-desktop': 'Claude Desktop',
  'claude-vscode': 'VS Code',
  'claude-cursor': 'Cursor',
  'claude-jetbrains': 'JetBrains',
  orca: 'Orca',
  't3-code': 'T3 Code',
  'sdk-ts': 'TypeScript SDK',
  'sdk-py': 'Python SDK',
  'sdk-cli': 'SDK CLI',
  'github-action': 'GitHub Actions',
  mcp: 'MCP',
  unknown: 'Unknown',
};

export function formatAppLabel(entrypoint: string | undefined, cwd?: string): {
  app: string;
  appLabel: string;
} {
  let raw = (entrypoint ?? '').trim().toLowerCase();

  if (
    raw === 'sdk-ts' &&
    cwd &&
    /originkit|landers-|loop-build-|loop-edit-/i.test(cwd)
  ) {
    return { app: 'originkit', appLabel: 'OriginKit' };
  }

  if (!raw && cwd) {
    if (cwd.includes('/Application Support/Claude/')) {
      raw = 'claude-desktop';
    } else if (cwd.includes('/orca/workspaces/')) {
      raw = 'orca';
    } else if (/originkit/i.test(cwd)) {
      return { app: 'originkit', appLabel: 'OriginKit' };
    }
  }
  const app = raw || 'unknown';
  if (APP_LABEL_MAP[app]) {
    return { app, appLabel: APP_LABEL_MAP[app] };
  }
  const pretty = app
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return { app, appLabel: pretty || 'Unknown' };
}

export function discoverClaudeProjectDirs(customDir?: string): string[] {
  const candidates: string[] = [];

  if (customDir) {
    const resolved = path.resolve(customDir);
    const projectsSubdir = path.join(resolved, 'projects');
    if (fs.existsSync(projectsSubdir) && fs.statSync(projectsSubdir).isDirectory()) {
      candidates.push(projectsSubdir);
    } else if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      candidates.push(resolved);
    }
    return candidates;
  }

  const envDirs = process.env.CLAUDE_CONFIG_DIR;
  if (envDirs) {
    for (const part of envDirs.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const p = path.join(trimmed, 'projects');
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        candidates.push(p);
      }
    }
  }

  const home = os.homedir();
  const defaults = [
    path.join(home, '.claude', 'projects'),
    path.join(home, '.config', 'claude', 'projects'),
  ];

  for (const dir of defaults) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory() && !candidates.includes(dir)) {
      candidates.push(dir);
    }
  }

  return candidates;
}

function collectJsonlFiles(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsonlFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      out.push(fullPath);
    }
  }
}

export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function deriveProjectLabel(cwd: string | undefined, fallbackFolder: string): {
  label: string;
  projectPath: string;
} {
  const home = os.homedir();
  if (cwd && cwd.trim().length > 0) {
    const clean = cwd.replace(/\/+$/, '');
    if (clean === home) {
      return { label: '~', projectPath: clean };
    }
    const shortPath = clean.startsWith(home + path.sep)
      ? '~/' + clean.slice(home.length + 1)
      : clean;

    const parts = clean.split(path.sep).filter(Boolean);
    if (parts.length >= 2) {
      // Keep last 2 segments if the last segment is generic or short, else basename
      const last = parts[parts.length - 1];
      const prev = parts[parts.length - 2];
      // For workspaces or temp builds, show parent/leaf for clarity
      if (prev === 'workspaces' || parts.includes('workspaces')) {
        return { label: `${prev}/${last}`, projectPath: shortPath };
      }
      return { label: last, projectPath: shortPath };
    }
    return { label: parts[0] || shortPath, projectPath: shortPath };
  }

  // Fallback: decode Claude's encoded folder name like "-Users-adhi-Documents-foo"
  const trimmed = fallbackFolder.replace(/^-/, '');
  const segments = trimmed.split('-').filter(Boolean);
  const label = segments.length > 0 ? segments[segments.length - 1] : fallbackFolder;
  return { label, projectPath: fallbackFolder };
}

function parseTokenUsage(raw: RawUsageObj): TokenUsage {
  const inputTokens = Math.max(0, Number(raw.input_tokens) || 0);
  const outputTokens = Math.max(0, Number(raw.output_tokens) || 0);
  const cacheWriteTokens = Math.max(0, Number(raw.cache_creation_input_tokens) || 0);
  const cacheReadTokens = Math.max(0, Number(raw.cache_read_input_tokens) || 0);
  const cacheWrite5mTokens = Math.max(
    0,
    Number(raw.cache_creation?.ephemeral_5m_input_tokens) || 0,
  );
  const cacheWrite1hTokens = Math.max(
    0,
    Number(raw.cache_creation?.ephemeral_1h_input_tokens) || 0,
  );
  const thinkingTokens = Math.max(
    0,
    Number(raw.output_tokens_details?.thinking_tokens) || 0,
  );
  const totalTokens = inputTokens + outputTokens + cacheWriteTokens + cacheReadTokens;

  return {
    inputTokens,
    outputTokens,
    cacheWrite5mTokens,
    cacheWrite1hTokens,
    cacheWriteTokens,
    cacheReadTokens,
    thinkingTokens,
    totalTokens,
  };
}

export function scanClaudeUsage(customDir?: string): ScanResult {
  const scannedDirs = discoverClaudeProjectDirs(customDir);
  const files: string[] = [];

  for (const dir of scannedDirs) {
    collectJsonlFiles(dir, files);
  }

  const deduped = new Map<string, UsageEntry>();
  let rawLinesWithUsage = 0;
  let duplicatesRemoved = 0;
  let anonymousSeq = 0;

  for (const filePath of files) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    // Derive fallback project folder name relative to projects root
    const relDir = path.basename(path.dirname(filePath));
    const sessionFromFile = path.basename(filePath, '.jsonl');
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !line.includes('"usage"')) continue;

      let parsed: RawLogLine;
      try {
        parsed = JSON.parse(line) as RawLogLine;
      } catch {
        continue;
      }

      const msg = parsed.message;
      if (!msg || typeof msg !== 'object' || !msg.usage || typeof msg.usage !== 'object') {
        continue;
      }

      const model = typeof msg.model === 'string' ? msg.model : 'unknown';
      if (model === '<synthetic>' || model === 'synthetic') {
        continue;
      }

      const usage = parseTokenUsage(msg.usage);
      if (usage.totalTokens === 0) {
        continue;
      }

      rawLinesWithUsage++;

      const tsStr = parsed.timestamp;
      const dateObj = tsStr ? new Date(tsStr) : new Date(0);
      const timestampMs = Number.isNaN(dateObj.getTime()) ? 0 : dateObj.getTime();
      const localDate = timestampMs > 0 ? toLocalDateString(dateObj) : 'unknown';
      const localMonth = localDate !== 'unknown' ? localDate.slice(0, 7) : 'unknown';
      const localHour = timestampMs > 0 ? dateObj.getHours() : -1;

      const msgId = msg.id || '';
      const reqId = parsed.requestId || '';
      const key = msgId || reqId ? `${msgId}:${reqId}` : `anon:${++anonymousSeq}`;

      const { label: project, projectPath } = deriveProjectLabel(parsed.cwd, relDir);
      const { app, appLabel } = formatAppLabel(parsed.entrypoint, parsed.cwd);
      const sessionId = parsed.sessionId || sessionFromFile;
      const costUsd = calculateCostUsd(model, usage);

      const entry: UsageEntry = {
        key,
        timestamp: tsStr || '',
        timestampMs,
        date: localDate,
        month: localMonth,
        hour: localHour,
        model,
        app,
        appLabel,
        project,
        projectPath,
        sessionId,
        isSidechain: Boolean(parsed.isSidechain),
        usage,
        costUsd,
      };

      const existing = deduped.get(key);
      if (existing) {
        duplicatesRemoved++;
        // Keep the entry with the highest outputTokens (or totalTokens) in case of streaming chunks
        if (
          entry.usage.outputTokens > existing.usage.outputTokens ||
          (entry.usage.outputTokens === existing.usage.outputTokens &&
            entry.usage.totalTokens > existing.usage.totalTokens)
        ) {
          deduped.set(key, entry);
        }
      } else {
        deduped.set(key, entry);
      }
    }
  }

  const entries = Array.from(deduped.values()).sort((a, b) => a.timestampMs - b.timestampMs);

  return {
    entries,
    scannedDirs,
    filesScanned: files.length,
    rawLinesWithUsage,
    duplicatesRemoved,
  };
}
