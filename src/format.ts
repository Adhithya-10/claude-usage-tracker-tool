import type { AggregatedBucket, UsageReport } from './types.js';
import { formatModelShortName } from './pricing.js';

let colorEnabled = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

export function setColorEnabled(enabled: boolean): void {
  colorEnabled = enabled;
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stripAnsi(str: string): string {
  return str.replace(ANSI_RE, '');
}

function wrap(code: string, text: string): string {
  if (!colorEnabled) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}

export const c = {
  bold: (s: string) => wrap('1', s),
  dim: (s: string) => wrap('2', s),
  cyan: (s: string) => wrap('36', s),
  green: (s: string) => wrap('32', s),
  yellow: (s: string) => wrap('33', s),
  magenta: (s: string) => wrap('35', s),
  blue: (s: string) => wrap('34', s),
  red: (s: string) => wrap('31', s),
  white: (s: string) => wrap('37', s),
  gray: (s: string) => wrap('90', s),
  orange: (s: string) => wrap('38;5;208', s),
};

export function formatTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function formatUsd(n: number): string {
  if (n === 0) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n >= 1000) {
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${n.toFixed(2)}`;
}

export function formatPercent(part: number, total: number): string {
  if (total <= 0) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function truncate(str: string, maxLen: number): string {
  const plain = stripAnsi(str);
  if (plain.length <= maxLen) return str;
  if (maxLen <= 1) return plain.slice(0, maxLen);
  return plain.slice(0, maxLen - 1) + '…';
}

function padCell(text: string, width: number, align: 'left' | 'right'): string {
  const visible = stripAnsi(text).length;
  const pad = Math.max(0, width - visible);
  return align === 'right' ? ' '.repeat(pad) + text : text + ' '.repeat(pad);
}

export interface TableColumn {
  header: string;
  align?: 'left' | 'right';
  maxWidth?: number;
}

export function renderTable(
  columns: TableColumn[],
  rows: string[][],
  footer?: string[],
): string {
  const widths = columns.map((col, idx) => {
    let maxW = stripAnsi(col.header).length;
    for (const row of rows) {
      const cell = row[idx] ?? '';
      maxW = Math.max(maxW, stripAnsi(cell).length);
    }
    if (footer && footer[idx] !== undefined) {
      maxW = Math.max(maxW, stripAnsi(footer[idx]).length);
    }
    return col.maxWidth ? Math.min(maxW, col.maxWidth) : maxW;
  });

  const border = (left: string, mid: string, right: string) =>
    c.gray(left + widths.map((w) => '─'.repeat(w + 2)).join(mid) + right);

  const formatRow = (cells: string[], isHeader = false) => {
    const inner = cells
      .map((cell, idx) => {
        const col = columns[idx];
        const w = widths[idx];
        const truncated = col.maxWidth ? truncate(cell, w) : cell;
        const padded = padCell(truncated, w, col.align ?? 'left');
        return ' ' + (isHeader ? c.bold(c.cyan(padded)) : padded) + ' ';
      })
      .join(c.gray('│'));
    return c.gray('│') + inner + c.gray('│');
  };

  const lines: string[] = [];
  lines.push(border('╭', '┬', '╮'));
  lines.push(formatRow(columns.map((col) => col.header), true));
  lines.push(border('├', '┼', '┤'));

  for (const row of rows) {
    lines.push(formatRow(row));
  }

  if (footer) {
    lines.push(border('├', '┼', '┤'));
    lines.push(formatRow(footer));
  }

  lines.push(border('╰', '┴', '╯'));
  return lines.join('\n');
}

export function renderBar(value: number, maxValue: number, width: number): string {
  if (maxValue <= 0 || value <= 0) return c.gray('░'.repeat(width));
  const filled = Math.max(1, Math.round((value / maxValue) * width));
  const empty = Math.max(0, width - filled);
  return c.orange('█'.repeat(Math.min(width, filled))) + c.gray('░'.repeat(empty));
}

export function renderHeaderBanner(report: UsageReport): string {
  const rangeStr =
    report.dateRange.start && report.dateRange.end
      ? `${report.dateRange.start} → ${report.dateRange.end} (${report.activeDays} active days)`
      : 'No usage data found';

  const lines = [
    '',
    `  ${c.bold(c.orange('◆ Claude Usage'))}  ${c.dim('Local Device Analytics')}`,
    `  ${c.dim('Range:')} ${rangeStr}  ${c.dim('·')}  ${c.dim('Logs:')} ${formatInt(report.filesScanned)} files`,
    '',
  ];
  return lines.join('\n');
}

export function renderSummaryView(report: UsageReport, topLimit = 8): string {
  const t = report.totals;
  const out: string[] = [renderHeaderBanner(report)];

  if (t.requests === 0) {
    out.push(`  ${c.yellow('No Claude Code usage entries matched your filters.')}`);
    out.push(`  ${c.dim('Scanned directories:')} ${report.scannedDirs.join(', ') || '(none found)'}\n`);
    return out.join('\n');
  }

  const cacheHitDenom = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  const cacheHitRate = formatPercent(t.cacheReadTokens, cacheHitDenom);
  const avgDailyCost = report.activeDays > 0 ? t.costUsd / report.activeDays : 0;

  // Overview KPI table
  const kpiCols: TableColumn[] = [
    { header: 'Est. API Cost', align: 'right' },
    { header: 'Total Tokens', align: 'right' },
    { header: 'Input', align: 'right' },
    { header: 'Output', align: 'right' },
    { header: 'Cache Write', align: 'right' },
    { header: 'Cache Read', align: 'right' },
    { header: 'Cache Hit', align: 'right' },
    { header: 'Requests', align: 'right' },
  ];

  const kpiRow = [
    c.bold(c.green(formatUsd(t.costUsd))),
    c.bold(formatTokens(t.totalTokens)),
    formatTokens(t.inputTokens),
    formatTokens(t.outputTokens),
    formatTokens(t.cacheWriteTokens),
    formatTokens(t.cacheReadTokens),
    c.cyan(cacheHitRate),
    formatInt(t.requests),
  ];

  out.push(renderTable(kpiCols, [kpiRow]));
  out.push(
    `  ${c.dim('Sessions:')} ${formatInt(t.sessions)}  ${c.dim('·')}  ` +
      `${c.dim('Avg / Active Day:')} ${c.green(formatUsd(avgDailyCost))}  ${c.dim('·')}  ` +
      `${c.dim('Last 5h:')} ${c.yellow(formatUsd(report.recent5h.costUsd))} (${formatTokens(report.recent5h.totalTokens)} tokens, ${formatInt(report.recent5h.requests)} reqs)`,
  );
  out.push('');

  // Recent Daily Spend Chart (last 14 active days)
  const recentDays = report.daily.slice(-14);
  const maxDayCost = Math.max(...recentDays.map((d) => d.costUsd), 0.0001);
  out.push(`  ${c.bold('Daily Activity')} ${c.dim(`(last ${recentDays.length} active days)`)}`);
  for (const day of recentDays) {
    const bar = renderBar(day.costUsd, maxDayCost, 28);
    const costStr = formatUsd(day.costUsd).padStart(9);
    const tokStr = formatTokens(day.totalTokens).padStart(8);
    const reqStr = `${formatInt(day.requests)} reqs`.padStart(10);
    out.push(`  ${c.dim(day.label)}  ${bar}  ${c.green(costStr)}  ${c.dim(tokStr)}  ${c.gray(reqStr)}`);
  }
  out.push('');

  // App Breakdown
  out.push(`  ${c.bold('By App')}`);
  out.push(renderBucketsTable(report.byApp, 'App', false, 24));
  out.push('');

  // Model Breakdown
  out.push(`  ${c.bold('By Model')}`);
  out.push(renderBucketsTable(report.byModel, 'Model', true));
  out.push('');

  // Top Projects
  const topProjects = report.byProject.slice(0, topLimit);
  out.push(
    `  ${c.bold('Top Projects')} ${c.dim(`(showing ${topProjects.length} of ${report.byProject.length})`)}`,
  );
  out.push(renderBucketsTable(topProjects, 'Project', false, 34, t.costUsd));
  out.push('');
  out.push(
    `  ${c.dim('Tip: Run')} ${c.cyan('claude-usage apps')}${c.dim(',')} ${c.cyan('claude-usage daily')}${c.dim(',')} ${c.cyan('claude-usage projects')}${c.dim(', or')} ${c.cyan('claude-usage dashboard')} ${c.dim('for interactive charts.')}`,
  );
  out.push('');

  return out.join('\n');
}

export function renderBucketsTable(
  buckets: AggregatedBucket[],
  labelHeader: string,
  isModel = false,
  maxLabelWidth = 30,
  grandTotalCost?: number,
): string {
  const totalCost = buckets.reduce((acc, b) => acc + b.costUsd, 0);
  const shareDenom = grandTotalCost !== undefined && grandTotalCost > 0 ? grandTotalCost : totalCost;
  const totalTokens = buckets.reduce((acc, b) => acc + b.totalTokens, 0);
  const totalInput = buckets.reduce((acc, b) => acc + b.inputTokens, 0);
  const totalOutput = buckets.reduce((acc, b) => acc + b.outputTokens, 0);
  const totalCacheW = buckets.reduce((acc, b) => acc + b.cacheWriteTokens, 0);
  const totalCacheR = buckets.reduce((acc, b) => acc + b.cacheReadTokens, 0);
  const totalReqs = buckets.reduce((acc, b) => acc + b.requests, 0);

  const columns: TableColumn[] = [
    { header: labelHeader, align: 'left', maxWidth: maxLabelWidth },
    { header: 'Reqs', align: 'right' },
    { header: 'Input', align: 'right' },
    { header: 'Output', align: 'right' },
    { header: 'Cache W', align: 'right' },
    { header: 'Cache R', align: 'right' },
    { header: 'Total', align: 'right' },
    { header: 'Share', align: 'right' },
    { header: 'Est. Cost', align: 'right' },
  ];

  const rows = buckets.map((b) => [
    isModel ? c.magenta(formatModelShortName(b.label)) : b.label,
    formatInt(b.requests),
    formatTokens(b.inputTokens),
    formatTokens(b.outputTokens),
    formatTokens(b.cacheWriteTokens),
    formatTokens(b.cacheReadTokens),
    c.bold(formatTokens(b.totalTokens)),
    c.dim(formatPercent(b.costUsd, shareDenom)),
    c.green(formatUsd(b.costUsd)),
  ]);

  const footer =
    buckets.length > 1
      ? [
          c.bold(grandTotalCost !== undefined && grandTotalCost > totalCost ? 'Subtotal' : 'Total'),
          c.bold(formatInt(totalReqs)),
          c.bold(formatTokens(totalInput)),
          c.bold(formatTokens(totalOutput)),
          c.bold(formatTokens(totalCacheW)),
          c.bold(formatTokens(totalCacheR)),
          c.bold(formatTokens(totalTokens)),
          c.bold(formatPercent(totalCost, shareDenom)),
          c.bold(c.green(formatUsd(totalCost))),
        ]
      : undefined;

  return renderTable(columns, rows, footer);
}

export function renderSessionsTable(buckets: AggregatedBucket[], limit = 20): string {
  const shown = buckets.slice(0, limit);
  const columns: TableColumn[] = [
    { header: 'Session', align: 'left', maxWidth: 10 },
    { header: 'App', align: 'left', maxWidth: 16 },
    { header: 'Project', align: 'left', maxWidth: 24 },
    { header: 'Last Active', align: 'left', maxWidth: 16 },
    { header: 'Reqs', align: 'right' },
    { header: 'Total Tokens', align: 'right' },
    { header: 'Models', align: 'left', maxWidth: 18 },
    { header: 'Est. Cost', align: 'right' },
  ];

  const rows = shown.map((b) => {
    const dt = b.lastActive ? b.lastActive.replace('T', ' ').slice(0, 16) : '-';
    const modelStr = b.models.map(formatModelShortName).join(', ');
    return [
      c.cyan(b.label),
      c.yellow(b.app || 'Unknown'),
      b.project || '-',
      c.dim(dt),
      formatInt(b.requests),
      c.bold(formatTokens(b.totalTokens)),
      c.magenta(modelStr),
      c.green(formatUsd(b.costUsd)),
    ];
  });

  return renderTable(columns, rows);
}

export function bucketsToCsv(buckets: AggregatedBucket[], keyHeader = 'key'): string {
  const headers = [
    keyHeader,
    'label',
    'requests',
    'sessions',
    'input_tokens',
    'output_tokens',
    'cache_write_tokens',
    'cache_read_tokens',
    'thinking_tokens',
    'total_tokens',
    'cost_usd',
    'models',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.join(',')];
  for (const b of buckets) {
    lines.push(
      [
        b.key,
        b.label,
        b.requests,
        b.sessions,
        b.inputTokens,
        b.outputTokens,
        b.cacheWriteTokens,
        b.cacheReadTokens,
        b.thinkingTokens,
        b.totalTokens,
        b.costUsd.toFixed(6),
        b.models.join(';'),
      ]
        .map(escapeCsv)
        .join(','),
    );
  }
  return lines.join('\n');
}
