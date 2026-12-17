export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface UsageEntry {
  key: string;
  timestamp: string;
  timestampMs: number;
  date: string; // Local YYYY-MM-DD
  month: string; // Local YYYY-MM
  hour: number; // Local 0-23, or -1 if unknown
  model: string;
  app: string;
  appLabel: string;
  project: string;
  projectPath: string;
  sessionId: string;
  isSidechain: boolean;
  usage: TokenUsage;
  costUsd: number;
}

export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
  cacheWrite5mPerMillion: number;
  cacheWrite1hPerMillion: number;
  cacheReadPerMillion: number;
}

export interface AggregatedBucket {
  key: string;
  label: string;
  requests: number;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  models: string[];
  firstActive: string;
  lastActive: string;
  project?: string;
  app?: string;
}

export interface UsageFilters {
  date?: string; // Specific local YYYY-MM-DD
  since?: string; // YYYY-MM-DD
  until?: string; // YYYY-MM-DD
  days?: number;
  project?: string;
  model?: string;
  app?: string;
  claudeDir?: string;
}

export interface ScanResult {
  entries: UsageEntry[];
  scannedDirs: string[];
  filesScanned: number;
  rawLinesWithUsage: number;
  duplicatesRemoved: number;
}

export interface RecentWindowStats {
  windowHours: number;
  requests: number;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  costUsd: number;
}

export interface UsageReport {
  generatedAt: string;
  scannedDirs: string[];
  filesScanned: number;
  rawLinesWithUsage: number;
  duplicatesRemoved: number;
  dateRange: { start: string | null; end: string | null };
  activeDays: number;
  totals: AggregatedBucket;
  recent5h: RecentWindowStats;
  hourly: AggregatedBucket[];
  daily: AggregatedBucket[];
  monthly: AggregatedBucket[];
  byApp: AggregatedBucket[];
  byModel: AggregatedBucket[];
  byProject: AggregatedBucket[];
  bySession: AggregatedBucket[];
}
