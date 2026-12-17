import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildUsageReport } from '../src/aggregator.js';
import { startDashboardServer } from '../src/dashboard.js';
import { bucketsToCsv, formatTokens, formatUsd } from '../src/format.js';
import { calculateCostUsd, getModelPricing } from '../src/pricing.js';
import { formatAppLabel, scanClaudeUsage } from '../src/scanner.js';
import type { TokenUsage } from '../src/types.js';

describe('pricing', () => {
  it('computes accurate costs for Opus 5.5, Sonnet 5.5, Haiku 5.5, and synthetic', () => {
    const usage: TokenUsage = {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 1_000_000,
      cacheWriteTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      thinkingTokens: 0,
      totalTokens: 4_000_000,
    };

    // Opus 5.5: $5 in + $25 out + $10 cache1h + $0.50 cacheRead = $40.50
    assert.equal(calculateCostUsd('claude-opus-5-5', usage), 40.5);

    // Sonnet 5.5: $3 in + $15 out + $6 cache1h + $0.30 cacheRead = $24.30
    assert.equal(calculateCostUsd('claude-sonnet-5-5', usage), 24.3);

    // Haiku 5.5: $1 in + $5 out + $2 cache1h + $0.10 cacheRead = $8.10
    assert.equal(calculateCostUsd('claude-haiku-5-5', usage), 8.1);

    // Synthetic: $0
    assert.equal(calculateCostUsd('<synthetic>', usage), 0);

    // Legacy Opus 4.1: $15/$75
    assert.equal(getModelPricing('claude-opus-4-1-20250805').inputPerMillion, 15);

    // OriginKit sdk-ts detection
    assert.deepEqual(formatAppLabel('sdk-ts', '/Users/demo/OriginKit Dev/hero-section'), {
      app: 'originkit',
      appLabel: 'OriginKit',
    });
    assert.deepEqual(formatAppLabel('sdk-ts', '/Users/demo/other-app'), {
      app: 'sdk-ts',
      appLabel: 'TypeScript SDK',
    });
  });
});

describe('scanner & aggregator', () => {
  it('scans nested JSONL files, deduplicates streaming chunks keeping max output, and aggregates properly', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-usage-test-'));
    try {
      const projDir = path.join(tmpRoot, 'projects', '-Users-demo-my-app');
      const subDir = path.join(projDir, 'sess-1', 'subagents');
      fs.mkdirSync(subDir, { recursive: true });

      const lines = [
        // Streaming chunk 1 (partial output_tokens = 10)
        JSON.stringify({
          timestamp: '2026-12-16T10:00:00.000Z',
          sessionId: 'sess-1',
          cwd: '/Users/demo/my-app',
          entrypoint: 'orca',
          requestId: 'req_1',
          message: {
            id: 'msg_1',
            model: 'claude-sonnet-5-5',
            usage: {
              input_tokens: 100,
              output_tokens: 10,
              cache_creation_input_tokens: 500,
              cache_read_input_tokens: 1000,
              cache_creation: { ephemeral_5m_input_tokens: 500, ephemeral_1h_input_tokens: 0 },
            },
          },
        }),
        // Streaming chunk 2 (final output_tokens = 250 — should win dedup)
        JSON.stringify({
          timestamp: '2026-12-16T10:00:02.000Z',
          sessionId: 'sess-1',
          cwd: '/Users/demo/my-app',
          entrypoint: 'orca',
          requestId: 'req_1',
          message: {
            id: 'msg_1',
            model: 'claude-sonnet-5-5',
            usage: {
              input_tokens: 100,
              output_tokens: 250,
              cache_creation_input_tokens: 500,
              cache_read_input_tokens: 1000,
              cache_creation: { ephemeral_5m_input_tokens: 500, ephemeral_1h_input_tokens: 0 },
            },
          },
        }),
        // Synthetic entry (should be skipped)
        JSON.stringify({
          timestamp: '2026-12-16T10:01:00.000Z',
          sessionId: 'sess-1',
          cwd: '/Users/demo/my-app',
          requestId: 'req_syn',
          message: {
            id: 'msg_syn',
            model: '<synthetic>',
            usage: { input_tokens: 50, output_tokens: 50 },
          },
        }),
      ];

      fs.writeFileSync(path.join(projDir, 'sess-1.jsonl'), lines.join('\n') + '\n');

      // Nested subagent log on a second day
      const subLine = JSON.stringify({
        timestamp: '2026-12-17T08:00:00.000Z',
        sessionId: 'sess-1',
        cwd: '/Users/demo/my-app',
        entrypoint: 't3-code',
        requestId: 'req_2',
        isSidechain: true,
        message: {
          id: 'msg_2',
          model: 'claude-opus-5-5',
          usage: {
            input_tokens: 200,
            output_tokens: 400,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 2000,
          },
        },
      });
      fs.writeFileSync(path.join(subDir, 'agent-a1.jsonl'), subLine + '\n');

      const scan = scanClaudeUsage(tmpRoot);
      assert.equal(scan.filesScanned, 2);
      assert.equal(scan.entries.length, 2);
      assert.equal(scan.duplicatesRemoved, 1);

      const report = buildUsageReport(scan, {}, new Date('2026-12-17T09:00:00.000Z').getTime());
      assert.equal(report.totals.requests, 2);
      assert.equal(report.totals.outputTokens, 650); // 250 + 400
      assert.equal(report.totals.inputTokens, 300);
      assert.equal(report.byApp.length, 2);
      assert.deepEqual(
        report.byApp.map((a) => a.label).sort(),
        ['Orca', 'T3 Code'],
      );
      assert.equal(report.byModel.length, 2);
      assert.equal(report.byProject.length, 1);
      assert.equal(report.recent5h.requests, 1); // only req_2 is within 5h of 09:00Z

      // Filter by specific date and verify 24-hour buckets
      const specificDate = scan.entries[0].date;
      const dateReport = buildUsageReport(scan, { date: specificDate });
      assert.equal(dateReport.hourly.length, 24);
      assert.equal(dateReport.totals.requests, 1);
      const expectedHour = scan.entries[0].hour;
      assert.equal(dateReport.hourly[expectedHour].requests, 1);
      assert.equal(dateReport.hourly[expectedHour].outputTokens, 250);

      // Filter by app
      const orcaOnly = buildUsageReport(scan, { app: 'orca' });
      assert.equal(orcaOnly.totals.requests, 1);
      assert.equal(orcaOnly.totals.outputTokens, 250);

      // Filter by model
      const opusOnly = buildUsageReport(scan, { model: 'opus' });
      assert.equal(opusOnly.totals.requests, 1);
      assert.equal(opusOnly.totals.outputTokens, 400);

      // CSV export
      const csv = bucketsToCsv(report.byModel, 'model');
      assert.ok(csv.includes('claude-opus-5-5'));
      assert.ok(csv.includes('claude-sonnet-5-5'));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('formatters & dashboard server', () => {
  it('formats tokens and currency cleanly', () => {
    assert.equal(formatTokens(950), '950');
    assert.equal(formatTokens(12_500), '12.5K');
    assert.equal(formatTokens(3_450_000), '3.45M');
    assert.equal(formatTokens(1_250_000_000), '1.25B');
    assert.equal(formatUsd(0), '$0.00');
    assert.equal(formatUsd(0.0042), '$0.0042');
    assert.equal(formatUsd(1234.5), '$1,234.50');
  });

  it('serves dashboard HTML and /api/usage JSON', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-usage-dash-'));
    const { server, url } = await startDashboardServer({
      port: 0,
      openBrowser: false,
      claudeDir: tmpRoot,
    });
    try {
      const htmlRes = await fetch(url);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('Claude Usage'));

      const apiRes = await fetch(`${url}/api/usage`);
      assert.equal(apiRes.status, 200);
      const data = (await apiRes.json()) as { totals: { requests: number } };
      assert.equal(data.totals.requests, 0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
