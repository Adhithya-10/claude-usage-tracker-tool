import { toLocalDateString } from './scanner.js';
import type {
  AggregatedBucket,
  RecentWindowStats,
  ScanResult,
  UsageEntry,
  UsageFilters,
  UsageReport,
} from './types.js';

interface MutableBucket {
  key: string;
  label: string;
  requests: number;
  sessionSet: Set<string>;
  modelSet: Set<string>;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd: number;
  firstActive: string;
  lastActive: string;
  project?: string;
  app?: string;
}

function createMutableBucket(
  key: string,
  label: string,
  project?: string,
  app?: string,
): MutableBucket {
  return {
    key,
    label,
    requests: 0,
    sessionSet: new Set<string>(),
    modelSet: new Set<string>(),
    inputTokens: 0,
    outputTokens: 0,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    thinkingTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    firstActive: '',
    lastActive: '',
    project,
    app,
  };
}

function addEntryToBucket(bucket: MutableBucket, entry: UsageEntry): void {
  bucket.requests += 1;
  bucket.sessionSet.add(entry.sessionId);
  bucket.modelSet.add(entry.model);
  bucket.inputTokens += entry.usage.inputTokens;
  bucket.outputTokens += entry.usage.outputTokens;
  bucket.cacheWriteTokens += entry.usage.cacheWriteTokens;
  bucket.cacheReadTokens += entry.usage.cacheReadTokens;
  bucket.thinkingTokens += entry.usage.thinkingTokens;
  bucket.totalTokens += entry.usage.totalTokens;
  bucket.costUsd += entry.costUsd;

  if (entry.timestamp) {
    if (!bucket.firstActive || entry.timestamp < bucket.firstActive) {
      bucket.firstActive = entry.timestamp;
    }
    if (!bucket.lastActive || entry.timestamp > bucket.lastActive) {
      bucket.lastActive = entry.timestamp;
    }
  }
}

function finalizeBucket(b: MutableBucket): AggregatedBucket {
  return {
    key: b.key,
    label: b.label,
    requests: b.requests,
    sessions: b.sessionSet.size,
    inputTokens: b.inputTokens,
    outputTokens: b.outputTokens,
    cacheWriteTokens: b.cacheWriteTokens,
    cacheReadTokens: b.cacheReadTokens,
    thinkingTokens: b.thinkingTokens,
    totalTokens: b.totalTokens,
    costUsd: b.costUsd,
    models: Array.from(b.modelSet).sort(),
    firstActive: b.firstActive,
    lastActive: b.lastActive,
    ...(b.project ? { project: b.project } : {}),
    ...(b.app ? { app: b.app } : {}),
  };
}

export function filterEntries(entries: UsageEntry[], filters: UsageFilters): UsageEntry[] {
  let sinceDate = filters.date || filters.since;
  const untilDate = filters.date || filters.until;

  if (!sinceDate && typeof filters.days === 'number' && filters.days > 0) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (filters.days - 1));
    sinceDate = toLocalDateString(start);
  }

  const projectNeedle = filters.project?.toLowerCase().trim();
  const modelNeedle = filters.model?.toLowerCase().trim();
  const appNeedle = filters.app?.toLowerCase().trim();

  return entries.filter((entry) => {
    if (sinceDate && entry.date !== 'unknown' && entry.date < sinceDate) return false;
    if (untilDate && entry.date !== 'unknown' && entry.date > untilDate) return false;
    if (projectNeedle) {
      const hay = `${entry.project} ${entry.projectPath}`.toLowerCase();
      if (!hay.includes(projectNeedle)) return false;
    }
    if (modelNeedle && !entry.model.toLowerCase().includes(modelNeedle)) return false;
    if (appNeedle) {
      const appHay = `${entry.app} ${entry.appLabel}`.toLowerCase();
      if (!appHay.includes(appNeedle)) return false;
    }
    return true;
  });
}

export function buildUsageReport(
  scan: ScanResult,
  filters: UsageFilters = {},
  nowMs: number = Date.now(),
): UsageReport {
  const entries = filterEntries(scan.entries, filters);

  const totalBucket = createMutableBucket('total', 'Total');
  const hourlyBuckets: MutableBucket[] = Array.from({ length: 24 }, (_, h) => {
    const hh = String(h).padStart(2, '0');
    return createMutableBucket(hh, `${hh}:00`);
  });
  const dailyMap = new Map<string, MutableBucket>();
  const monthlyMap = new Map<string, MutableBucket>();
  const appMap = new Map<string, MutableBucket>();
  const modelMap = new Map<string, MutableBucket>();
  const projectMap = new Map<string, MutableBucket>();
  const sessionMap = new Map<string, MutableBucket>();

  const windowHours = 5;
  const cutoffMs = nowMs - windowHours * 60 * 60 * 1000;
  const recentSessionSet = new Set<string>();
  const recent5h: RecentWindowStats = {
    windowHours,
    requests: 0,
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    totalTokens: 0,
    costUsd: 0,
  };

  for (const entry of entries) {
    addEntryToBucket(totalBucket, entry);

    // Hourly (00-23)
    if (entry.hour >= 0 && entry.hour < 24) {
      addEntryToBucket(hourlyBuckets[entry.hour], entry);
    }

    // Daily
    let dBucket = dailyMap.get(entry.date);
    if (!dBucket) {
      dBucket = createMutableBucket(entry.date, entry.date);
      dailyMap.set(entry.date, dBucket);
    }
    addEntryToBucket(dBucket, entry);

    // Monthly
    let mBucket = monthlyMap.get(entry.month);
    if (!mBucket) {
      mBucket = createMutableBucket(entry.month, entry.month);
      monthlyMap.set(entry.month, mBucket);
    }
    addEntryToBucket(mBucket, entry);

    // App
    let aBucket = appMap.get(entry.app);
    if (!aBucket) {
      aBucket = createMutableBucket(entry.app, entry.appLabel);
      appMap.set(entry.app, aBucket);
    }
    addEntryToBucket(aBucket, entry);

    // Model
    let modBucket = modelMap.get(entry.model);
    if (!modBucket) {
      modBucket = createMutableBucket(entry.model, entry.model);
      modelMap.set(entry.model, modBucket);
    }
    addEntryToBucket(modBucket, entry);

    // Project (group by projectPath so distinct folders with same basename stay separate)
    const projKey = entry.projectPath || entry.project;
    let pBucket = projectMap.get(projKey);
    if (!pBucket) {
      pBucket = createMutableBucket(projKey, entry.project, entry.projectPath);
      projectMap.set(projKey, pBucket);
    }
    addEntryToBucket(pBucket, entry);

    // Session
    let sBucket = sessionMap.get(entry.sessionId);
    if (!sBucket) {
      sBucket = createMutableBucket(
        entry.sessionId,
        entry.sessionId.slice(0, 8),
        entry.project,
        entry.appLabel,
      );
      sessionMap.set(entry.sessionId, sBucket);
    }
    addEntryToBucket(sBucket, entry);

    // Rolling 5-hour window (always computed against filtered entries within last 5h)
    if (entry.timestampMs >= cutoffMs && entry.timestampMs <= nowMs) {
      recent5h.requests += 1;
      recentSessionSet.add(entry.sessionId);
      recent5h.inputTokens += entry.usage.inputTokens;
      recent5h.outputTokens += entry.usage.outputTokens;
      recent5h.cacheWriteTokens += entry.usage.cacheWriteTokens;
      recent5h.cacheReadTokens += entry.usage.cacheReadTokens;
      recent5h.totalTokens += entry.usage.totalTokens;
      recent5h.costUsd += entry.costUsd;
    }
  }

  recent5h.sessions = recentSessionSet.size;

  const daily = Array.from(dailyMap.values())
    .map(finalizeBucket)
    .sort((a, b) => a.key.localeCompare(b.key));

  const monthly = Array.from(monthlyMap.values())
    .map(finalizeBucket)
    .sort((a, b) => a.key.localeCompare(b.key));

  const byApp = Array.from(appMap.values())
    .map(finalizeBucket)
    .sort((a, b) => b.costUsd - a.costUsd);

  const byModel = Array.from(modelMap.values())
    .map(finalizeBucket)
    .sort((a, b) => b.costUsd - a.costUsd);

  const byProject = Array.from(projectMap.values())
    .map(finalizeBucket)
    .sort((a, b) => b.costUsd - a.costUsd);

  const bySession = Array.from(sessionMap.values())
    .map(finalizeBucket)
    .sort((a, b) => b.lastActive.localeCompare(a.lastActive));

  const validDates = daily.map((d) => d.key).filter((d) => d !== 'unknown');

  return {
    generatedAt: new Date(nowMs).toISOString(),
    scannedDirs: scan.scannedDirs,
    filesScanned: scan.filesScanned,
    rawLinesWithUsage: scan.rawLinesWithUsage,
    duplicatesRemoved: scan.duplicatesRemoved,
    dateRange: {
      start: validDates.length > 0 ? validDates[0] : null,
      end: validDates.length > 0 ? validDates[validDates.length - 1] : null,
    },
    activeDays: validDates.length,
    totals: finalizeBucket(totalBucket),
    recent5h,
    hourly: hourlyBuckets.map(finalizeBucket),
    daily,
    monthly,
    byApp,
    byModel,
    byProject,
    bySession,
  };
}
