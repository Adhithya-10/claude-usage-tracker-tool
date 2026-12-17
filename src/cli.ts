#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { buildUsageReport } from './aggregator.js';
import { startDashboardServer } from './dashboard.js';
import {
  bucketsToCsv,
  c,
  renderBucketsTable,
  renderHeaderBanner,
  renderSessionsTable,
  renderSummaryView,
  setColorEnabled,
} from './format.js';
import { scanClaudeUsage } from './scanner.js';
import type { UsageFilters } from './types.js';

const HELP_TEXT = `
${c.bold(c.orange('claude-usage'))} — Inspect Claude Code token usage & estimated API cost on your device

${c.bold('USAGE')}
  claude-usage [command] [options]

${c.bold('COMMANDS')}
  summary     Overview KPIs, 14-day chart, apps, models & projects ${c.dim('(default)')}
  apps        Breakdown by app / client (Orca, T3 Code, Desktop, CLI, SDK…)
  daily       Day-by-day token & cost breakdown
  monthly     Month-by-month token & cost breakdown
  models      Breakdown by Claude model
  projects    Breakdown by project directory
  sessions    Recent Claude Code sessions
  dashboard   Launch interactive local web dashboard

${c.bold('OPTIONS')}
  -d, --days <n>        Only include the last N days (e.g. --days 7)
  --date <YYYY-MM-DD>   Only include usage on a specific date
  --since <YYYY-MM-DD>  Include usage on or after date
  --until <YYYY-MM-DD>  Include usage on or before date
  -a, --app <name>      Filter by app / client name (e.g. orca, t3-code, desktop)
  -p, --project <name>  Filter by project name or path substring
  -m, --model <name>    Filter by model name substring (e.g. opus, sonnet)
  -l, --limit <n>       Max rows for projects/sessions tables (default: 20)
  --dir <path>          Custom Claude config/projects directory
  --json                Output full structured JSON
  --csv                 Output CSV for the selected view
  --port <n>            Port for dashboard server (default: 3456)
  --no-open             Do not automatically open browser for dashboard
  --no-color            Disable ANSI terminal colors
  -h, --help            Show this help message

${c.bold('EXAMPLES')}
  claude-usage
  claude-usage apps
  claude-usage daily --days 7 --app orca
  claude-usage projects --limit 15
  claude-usage models --since 2026-12-01 --json
  claude-usage dashboard --port 3456
`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      days: { type: 'string', short: 'd' },
      date: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      app: { type: 'string', short: 'a' },
      project: { type: 'string', short: 'p' },
      model: { type: 'string', short: 'm' },
      limit: { type: 'string', short: 'l' },
      dir: { type: 'string' },
      port: { type: 'string' },
      json: { type: 'boolean', default: false },
      csv: { type: 'boolean', default: false },
      'no-open': { type: 'boolean', default: false },
      'no-color': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values['no-color']) {
    setColorEnabled(false);
  }

  if (values.help) {
    process.stdout.write(HELP_TEXT + '\n');
    return;
  }

  const command = (positionals[0] || 'summary').toLowerCase();
  const validCommands = new Set([
    'summary',
    'apps',
    'daily',
    'monthly',
    'models',
    'projects',
    'sessions',
    'dashboard',
  ]);

  if (!validCommands.has(command)) {
    process.stderr.write(`${c.red('Error:')} Unknown command "${command}". Run with --help for usage.\n`);
    process.exitCode = 1;
    return;
  }

  const daysNum = values.days ? Number(values.days) : undefined;
  if (values.days && (!Number.isFinite(daysNum) || (daysNum as number) <= 0)) {
    process.stderr.write(`${c.red('Error:')} --days must be a positive number.\n`);
    process.exitCode = 1;
    return;
  }

  const limitNum = values.limit ? Math.max(1, Number(values.limit) || 20) : 20;

  const filters: UsageFilters = {
    days: daysNum,
    date: values.date,
    since: values.since,
    until: values.until,
    app: values.app,
    project: values.project,
    model: values.model,
    claudeDir: values.dir,
  };

  if (command === 'dashboard') {
    const port = values.port ? Number(values.port) : 3456;
    const { server, url } = await startDashboardServer({
      port,
      openBrowser: !values['no-open'],
      claudeDir: values.dir,
      initialFilters: filters,
    });
    process.stdout.write(
      `\n  ${c.bold(c.orange('◆ Claude Usage Dashboard'))}\n` +
        `  ${c.dim('Local server:')} ${c.cyan(url)}\n` +
        `  ${c.dim('Press Ctrl+C to stop.')}\n\n`,
    );

    const shutdown = () => {
      server.close(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  const scan = scanClaudeUsage(values.dir);
  const report = buildUsageReport(scan, filters);

  if (values.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }

  if (values.csv) {
    switch (command) {
      case 'apps':
        process.stdout.write(bucketsToCsv(report.byApp, 'app') + '\n');
        return;
      case 'daily':
        process.stdout.write(bucketsToCsv(report.daily, 'date') + '\n');
        return;
      case 'monthly':
        process.stdout.write(bucketsToCsv(report.monthly, 'month') + '\n');
        return;
      case 'models':
        process.stdout.write(bucketsToCsv(report.byModel, 'model') + '\n');
        return;
      case 'projects':
        process.stdout.write(bucketsToCsv(report.byProject, 'project_path') + '\n');
        return;
      case 'sessions':
        process.stdout.write(bucketsToCsv(report.bySession.slice(0, limitNum), 'session_id') + '\n');
        return;
      default:
        process.stdout.write(bucketsToCsv(report.daily, 'date') + '\n');
        return;
    }
  }

  switch (command) {
    case 'summary':
      process.stdout.write(renderSummaryView(report, Math.min(limitNum, 8)));
      break;
    case 'apps':
      process.stdout.write(renderHeaderBanner(report));
      process.stdout.write(renderBucketsTable(report.byApp, 'App', false, 26) + '\n\n');
      break;
    case 'daily':
      process.stdout.write(renderHeaderBanner(report));
      process.stdout.write(renderBucketsTable(report.daily, 'Date') + '\n\n');
      break;
    case 'monthly':
      process.stdout.write(renderHeaderBanner(report));
      process.stdout.write(renderBucketsTable(report.monthly, 'Month') + '\n\n');
      break;
    case 'models':
      process.stdout.write(renderHeaderBanner(report));
      process.stdout.write(renderBucketsTable(report.byModel, 'Model', true) + '\n\n');
      break;
    case 'projects':
      process.stdout.write(renderHeaderBanner(report));
      process.stdout.write(
        renderBucketsTable(
          report.byProject.slice(0, limitNum),
          'Project',
          false,
          38,
          report.totals.costUsd,
        ) + '\n\n',
      );
      break;
    case 'sessions':
      process.stdout.write(renderHeaderBanner(report));
      process.stdout.write(renderSessionsTable(report.bySession, limitNum) + '\n\n');
      break;
  }
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
