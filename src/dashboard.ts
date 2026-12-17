import http from 'node:http';
import { execFile } from 'node:child_process';
import { buildUsageReport } from './aggregator.js';
import { scanClaudeUsage } from './scanner.js';
import type { UsageFilters } from './types.js';

export interface DashboardOptions {
  port: number;
  host?: string;
  openBrowser?: boolean;
  claudeDir?: string;
  initialFilters?: UsageFilters;
}

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Claude Usage — Local Device Analytics</title>
<style>
  :root {
    --bg: #0e0e11;
    --surface: #16161b;
    --surface-2: #1d1d24;
    --border: #2a2a35;
    --text: #f3f3f6;
    --muted: #9898a6;
    --accent: #e07a5f;
    --accent-soft: rgba(224, 122, 95, 0.16);
    --green: #4ade80;
    --cyan: #38bdf8;
    --purple: #a78bfa;
    --amber: #fbbf24;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    -webkit-font-smoothing: antialiased;
    line-height: 1.5;
  }
  .wrap {
    max-width: 1240px;
    margin: 0 auto;
    padding: 28px 24px 60px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 24px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-dot {
    width: 14px;
    height: 14px;
    border-radius: 4px;
    background: var(--accent);
    transform: rotate(45deg);
    box-shadow: 0 0 18px rgba(224, 122, 95, 0.5);
  }
  h1 {
    font-size: 20px;
    margin: 0;
    letter-spacing: -0.02em;
  }
  .subtitle {
    font-size: 13px;
    color: var(--muted);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .pill-group {
    display: inline-flex;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 3px;
    gap: 2px;
  }
  button.pill {
    background: transparent;
    border: none;
    color: var(--muted);
    padding: 6px 11px;
    border-radius: 6px;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.12s ease;
  }
  button.pill:hover { color: var(--text); }
  button.pill.active {
    background: var(--accent-soft);
    color: var(--accent);
  }
  select, input.search, input.date-input {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text);
    border-radius: 8px;
    padding: 7px 11px;
    font-size: 12.5px;
    outline: none;
    color-scheme: dark;
  }
  select:focus, input.search:focus, input.date-input:focus { border-color: var(--accent); }
  .date-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  button.date-btn {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--muted);
    border-radius: 8px;
    padding: 7px 11px;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.12s ease;
  }
  button.date-btn:hover { color: var(--text); border-color: var(--accent); }
  button.date-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
  input.date-input {
    padding: 5.5px 10px;
    font-family: var(--mono);
  }
  input.date-input.hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  button.back-btn {
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    border-radius: 6px;
    padding: 4px 9px;
    font-size: 11.5px;
    cursor: pointer;
    margin-left: 8px;
  }
  button.back-btn:hover { color: var(--text); border-color: var(--accent); }
  button.refresh {
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--text);
    border-radius: 8px;
    padding: 7px 12px;
    font-size: 12.5px;
    cursor: pointer;
  }
  button.refresh:hover { border-color: var(--accent); color: var(--accent); }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 14px;
    margin-bottom: 22px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 18px 20px;
  }
  .kpi-label {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    margin-bottom: 6px;
  }
  .kpi-value {
    font-family: var(--mono);
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .kpi-value.green { color: var(--green); }
  .kpi-value.accent { color: var(--accent); }
  .kpi-value.cyan { color: var(--cyan); }
  .kpi-sub {
    font-size: 12px;
    color: var(--muted);
    margin-top: 6px;
    font-family: var(--mono);
  }

  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    margin-bottom: 18px;
  }
  @media (max-width: 920px) {
    .grid-2 { grid-template-columns: 1fr; }
  }
  .tag-app {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 11.5px;
    font-family: var(--mono);
    background: var(--surface-2);
    color: var(--amber);
    border: 1px solid var(--border);
  }
  .bar-item {
    cursor: pointer;
    padding: 6px 8px;
    margin: -6px -8px;
    border-radius: 8px;
    transition: background 0.12s ease;
  }
  .bar-item:hover { background: rgba(255, 255, 255, 0.03); }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
    gap: 10px;
  }
  .card-title {
    font-size: 14.5px;
    font-weight: 600;
    margin: 0;
  }
  .chart-box {
    width: 100%;
    height: 250px;
    position: relative;
  }
  .tooltip {
    position: absolute;
    pointer-events: none;
    background: #101014;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px 11px;
    font-size: 12px;
    font-family: var(--mono);
    color: var(--text);
    box-shadow: 0 8px 24px rgba(0,0,0,0.45);
    display: none;
    z-index: 10;
    white-space: nowrap;
  }

  .bar-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .bar-row-head {
    display: flex;
    justify-content: space-between;
    font-size: 12.5px;
    margin-bottom: 5px;
  }
  .bar-track {
    height: 8px;
    border-radius: 99px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar-fill {
    height: 100%;
    border-radius: 99px;
    background: var(--accent);
    transition: width 0.25s ease;
  }
  .mono { font-family: var(--mono); }
  .muted { color: var(--muted); }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    text-align: left;
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    padding: 9px 10px;
    border-bottom: 1px solid var(--border);
    font-weight: 600;
  }
  th.num, td.num { text-align: right; font-family: var(--mono); }
  td {
    padding: 10px;
    border-bottom: 1px solid rgba(42, 42, 53, 0.55);
  }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: rgba(255, 255, 255, 0.02); }
  .table-wrap { overflow-x: auto; }
  .tag {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 11.5px;
    font-family: var(--mono);
    background: var(--surface-2);
    color: var(--purple);
    border: 1px solid var(--border);
  }
  .empty {
    text-align: center;
    padding: 36px 16px;
    color: var(--muted);
  }
  footer {
    margin-top: 28px;
    font-size: 12px;
    color: var(--muted);
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <div class="brand-dot"></div>
      <div>
        <h1>Claude Usage</h1>
        <div class="subtitle" id="meta-line">Loading local Claude Code logs…</div>
      </div>
    </div>
    <div class="controls">
      <div class="pill-group" id="range-pills">
        <button class="pill active" data-days="">All</button>
        <button class="pill" data-days="30">30d</button>
        <button class="pill" data-days="14">14d</button>
        <button class="pill" data-days="7">7d</button>
        <button class="pill" data-days="1">Today</button>
      </div>
      <div class="date-wrap">
        <button class="date-btn" id="date-btn" title="Select a specific date for hourly usage">📅 Date</button>
        <input class="date-input hidden" id="date-picker" type="date" aria-label="Specific date" />
      </div>
      <select id="app-filter"><option value="">All Apps</option></select>
      <select id="model-filter"><option value="">All Models</option></select>
      <input class="search" id="project-filter" type="search" placeholder="Filter project…" />
      <button class="refresh" id="refresh-btn">↻ Refresh</button>
    </div>
  </header>

  <section class="kpi-grid">
    <div class="card">
      <div class="kpi-label">Estimated API Cost</div>
      <div class="kpi-value green" id="kpi-cost">$0.00</div>
      <div class="kpi-sub" id="kpi-cost-sub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Total Tokens</div>
      <div class="kpi-value" id="kpi-tokens">0</div>
      <div class="kpi-sub" id="kpi-tokens-sub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Cache Hit Rate</div>
      <div class="kpi-value cyan" id="kpi-cache">0.0%</div>
      <div class="kpi-sub" id="kpi-cache-sub">—</div>
    </div>
    <div class="card">
      <div class="kpi-label">Last 5 Hours (Rolling)</div>
      <div class="kpi-value accent" id="kpi-5h">$0.00</div>
      <div class="kpi-sub" id="kpi-5h-sub">—</div>
    </div>
  </section>

  <section class="card" style="margin-bottom: 18px;">
    <div class="card-head">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <h2 class="card-title" id="chart-title">Daily Usage</h2>
        <button class="back-btn" id="back-to-daily" style="display:none">← Daily view</button>
      </div>
      <div class="pill-group" id="metric-pills">
        <button class="pill active" data-metric="costUsd">Cost ($)</button>
        <button class="pill" data-metric="totalTokens">Tokens</button>
        <button class="pill" data-metric="requests">Requests</button>
      </div>
    </div>
    <div class="chart-box" id="daily-chart">
      <div class="tooltip" id="chart-tooltip"></div>
    </div>
  </section>

  <section class="grid-2">
    <div class="card">
      <div class="card-head">
        <h2 class="card-title">By App</h2>
        <span class="muted mono" style="font-size:12px" id="app-count"></span>
      </div>
      <div class="bar-list" id="app-bars"></div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 class="card-title">By Model</h2>
        <span class="muted mono" style="font-size:12px" id="model-count"></span>
      </div>
      <div class="bar-list" id="model-bars"></div>
    </div>
  </section>

  <section class="card" style="margin-bottom: 18px;">
    <div class="card-head">
      <h2 class="card-title">Projects Breakdown</h2>
      <span class="muted mono" style="font-size:12px" id="project-count"></span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Project</th>
            <th class="num">Sessions</th>
            <th class="num">Requests</th>
            <th class="num">Input</th>
            <th class="num">Output</th>
            <th class="num">Cache Write</th>
            <th class="num">Cache Read</th>
            <th class="num">Total</th>
            <th class="num">Est. Cost</th>
          </tr>
        </thead>
        <tbody id="projects-body"></tbody>
      </table>
    </div>
  </section>

  <section class="card">
    <div class="card-head">
      <h2 class="card-title">Recent Sessions</h2>
      <span class="muted mono" style="font-size:12px" id="session-count"></span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Session</th>
            <th>App</th>
            <th>Project</th>
            <th>Models</th>
            <th>Last Active</th>
            <th class="num">Requests</th>
            <th class="num">Tokens</th>
            <th class="num">Est. Cost</th>
          </tr>
        </thead>
        <tbody id="sessions-body"></tbody>
      </table>
    </div>
  </section>

  <footer>
    <span id="footer-dirs"></span>
    <span id="footer-updated"></span>
  </footer>
</div>

<script>
const state = {
  days: '',
  date: '',
  app: '',
  model: '',
  project: '',
  metric: 'costUsd',
  report: null,
  allApps: [],
  allModels: [],
};

const fmtUsd = (n) => {
  if (!n) return '$0.00';
  if (n < 0.01) return '$' + n.toFixed(4);
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const fmtTok = (n) => {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n || 0));
};
const fmtInt = (n) => Math.round(n || 0).toLocaleString('en-US');
const shortModel = (m) => m.replace(/^claude-/, '').replace(/-\\d{8}$/, '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch]));

async function loadData() {
  const params = new URLSearchParams();
  if (state.date) {
    params.set('date', state.date);
  } else if (state.days) {
    params.set('days', state.days);
  }
  if (state.app) params.set('app', state.app);
  if (state.model) params.set('model', state.model);
  if (state.project.trim()) params.set('project', state.project.trim());

  const res = await fetch('/api/usage?' + params.toString());
  const data = await res.json();
  state.report = data;

  if (state.allApps.length === 0 && data.byApp.length > 0) {
    state.allApps = data.byApp.map((a) => ({ key: a.key, label: a.label }));
    const sel = document.getElementById('app-filter');
    for (const a of state.allApps) {
      const opt = document.createElement('option');
      opt.value = a.key;
      opt.textContent = a.label;
      sel.appendChild(opt);
    }
  }

  if (state.allModels.length === 0 && data.byModel.length > 0) {
    state.allModels = data.byModel.map((m) => m.key);
    const sel = document.getElementById('model-filter');
    for (const m of state.allModels) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = shortModel(m);
      sel.appendChild(opt);
    }
  }

  render();
}

function render() {
  const r = state.report;
  if (!r) return;
  const t = r.totals;

  const rangeStr = r.dateRange.start
    ? r.dateRange.start + ' → ' + r.dateRange.end + ' (' + r.activeDays + ' active days)'
    : 'No matching usage data';
  document.getElementById('meta-line').textContent =
    rangeStr + ' · ' + fmtInt(r.filesScanned) + ' log files · ' + fmtInt(t.requests) + ' requests';

  const avgDay = r.activeDays > 0 ? t.costUsd / r.activeDays : 0;
  document.getElementById('kpi-cost').textContent = fmtUsd(t.costUsd);
  document.getElementById('kpi-cost-sub').textContent = fmtUsd(avgDay) + ' / active day · ' + fmtInt(t.sessions) + ' sessions';

  document.getElementById('kpi-tokens').textContent = fmtTok(t.totalTokens);
  document.getElementById('kpi-tokens-sub').textContent =
    'In ' + fmtTok(t.inputTokens) + ' · Out ' + fmtTok(t.outputTokens);

  const cacheDenom = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  const cachePct = cacheDenom > 0 ? ((t.cacheReadTokens / cacheDenom) * 100).toFixed(1) : '0.0';
  document.getElementById('kpi-cache').textContent = cachePct + '%';
  document.getElementById('kpi-cache-sub').textContent =
    'Read ' + fmtTok(t.cacheReadTokens) + ' · Write ' + fmtTok(t.cacheWriteTokens);

  document.getElementById('kpi-5h').textContent = fmtUsd(r.recent5h.costUsd);
  document.getElementById('kpi-5h-sub').textContent =
    fmtTok(r.recent5h.totalTokens) + ' tokens · ' + fmtInt(r.recent5h.requests) + ' reqs';

  if (state.date) {
    document.getElementById('chart-title').textContent = 'Hourly Usage — ' + state.date;
    document.getElementById('back-to-daily').style.display = 'inline-block';
    renderTimeChart(r.hourly, true);
  } else {
    document.getElementById('chart-title').textContent = 'Daily Usage';
    document.getElementById('back-to-daily').style.display = 'none';
    renderTimeChart(r.daily, false);
  }
  renderAppBars(r.byApp, t.costUsd);
  renderModelBars(r.byModel, t.costUsd);
  renderProjectsTable(r.byProject);
  renderSessionsTable(r.bySession);

  document.getElementById('footer-dirs').textContent = 'Scanned: ' + (r.scannedDirs.join(', ') || 'none');
  document.getElementById('footer-updated').textContent = 'Updated: ' + new Date(r.generatedAt).toLocaleTimeString();
}

function renderTimeChart(series, isHourly) {
  const container = document.getElementById('daily-chart');
  const tooltip = document.getElementById('chart-tooltip');
  const oldSvg = container.querySelector('svg');
  if (oldSvg) oldSvg.remove();
  const oldEmpty = container.querySelector('.empty');
  if (oldEmpty) oldEmpty.remove();

  const hasData = isHourly
    ? series.some((d) => (d.requests || 0) > 0)
    : series.length > 0;

  if (!hasData) {
    const div = document.createElement('div');
    div.className = 'empty';
    div.textContent = isHourly
      ? 'No usage recorded on ' + state.date + ' for current filters.'
      : 'No daily data for current filters.';
    container.appendChild(div);
    return;
  }

  const w = container.clientWidth || 680;
  const h = 250;
  const pad = { top: 18, right: 12, bottom: 34, left: 56 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const metric = state.metric;
  const maxVal = Math.max(...series.map((d) => d[metric] || 0), 0.0001);
  const gap = Math.max(2, Math.min(8, plotW / series.length * 0.22));
  const barW = Math.max(4, (plotW - gap * (series.length - 1)) / series.length);

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', h);

  // Horizontal grid lines (4 steps)
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    const val = maxVal * (1 - i / 4);
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', pad.left);
    line.setAttribute('x2', w - pad.right);
    line.setAttribute('y1', y);
    line.setAttribute('y2', y);
    line.setAttribute('stroke', '#252530');
    line.setAttribute('stroke-dasharray', i === 4 ? '' : '3,3');
    svg.appendChild(line);

    const lbl = document.createElementNS(svgNS, 'text');
    lbl.setAttribute('x', pad.left - 8);
    lbl.setAttribute('y', y + 4);
    lbl.setAttribute('text-anchor', 'end');
    lbl.setAttribute('fill', '#8e8e9e');
    lbl.setAttribute('font-size', '11');
    lbl.setAttribute('font-family', 'ui-monospace, monospace');
    lbl.textContent = metric === 'costUsd' ? fmtUsd(val) : metric === 'totalTokens' ? fmtTok(val) : fmtInt(val);
    svg.appendChild(lbl);
  }

  const baseColor = isHourly ? '#38bdf8' : '#e07a5f';
  const hoverColor = isHourly ? '#7dd3fc' : '#f29b82';
  const labelStep = isHourly ? 3 : Math.max(1, Math.ceil(series.length / 8));

  series.forEach((d, i) => {
    const val = d[metric] || 0;
    const isEmptyHour = isHourly && val === 0;
    const bh = isEmptyHour ? 2 : Math.max(2, (val / maxVal) * plotH);
    const x = pad.left + i * (barW + gap);
    const y = pad.top + plotH - bh;

    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', x);
    rect.setAttribute('y', y);
    rect.setAttribute('width', barW);
    rect.setAttribute('height', bh);
    rect.setAttribute('rx', Math.min(4, barW / 3));
    rect.setAttribute('fill', isEmptyHour ? '#252530' : baseColor);
    rect.style.cursor = 'pointer';
    rect.style.transition = 'fill 0.12s ease';

    rect.addEventListener('mouseenter', (ev) => {
      rect.setAttribute('fill', isEmptyHour ? '#3a3a4a' : hoverColor);
      tooltip.style.display = 'block';
      const titleText = isHourly ? d.label + ' – ' + d.key + ':59' : d.label;
      tooltip.innerHTML =
        '<strong>' + esc(titleText) + '</strong><br>' +
        'Cost: ' + fmtUsd(d.costUsd) + '<br>' +
        'Tokens: ' + fmtTok(d.totalTokens) + '<br>' +
        'Requests: ' + fmtInt(d.requests) +
        (isHourly ? '' : '<br><span style="color:#9898a6">Click for hourly view</span>');
      const rectBox = container.getBoundingClientRect();
      const left = Math.min(rectBox.width - 175, Math.max(8, ev.clientX - rectBox.left + 12));
      tooltip.style.left = left + 'px';
      tooltip.style.top = Math.max(4, ev.clientY - rectBox.top - 78) + 'px';
    });
    rect.addEventListener('mouseleave', () => {
      rect.setAttribute('fill', isEmptyHour ? '#252530' : baseColor);
      tooltip.style.display = 'none';
    });

    if (!isHourly) {
      rect.addEventListener('click', () => {
        selectSpecificDate(d.key);
      });
    }

    svg.appendChild(rect);

    if (i % labelStep === 0 || i === series.length - 1) {
      const xl = document.createElementNS(svgNS, 'text');
      xl.setAttribute('x', x + barW / 2);
      xl.setAttribute('y', h - 10);
      xl.setAttribute('text-anchor', 'middle');
      xl.setAttribute('fill', '#8e8e9e');
      xl.setAttribute('font-size', '10.5');
      xl.setAttribute('font-family', 'ui-monospace, monospace');
      xl.textContent = isHourly ? d.label : d.label.slice(5);
      svg.appendChild(xl);
    }
  });

  container.appendChild(svg);
}

function renderAppBars(apps, totalCost) {
  const el = document.getElementById('app-bars');
  document.getElementById('app-count').textContent = apps.length + ' apps';
  if (!apps.length) {
    el.innerHTML = '<div class="empty">No app data.</div>';
    return;
  }
  const palette = ['#fbbf24', '#e07a5f', '#38bdf8', '#a78bfa', '#4ade80', '#f472b6'];
  el.innerHTML = apps.map((a, idx) => {
    const pct = totalCost > 0 ? (a.costUsd / totalCost) * 100 : 0;
    const color = palette[idx % palette.length];
    return (
      '<div class="bar-item" data-app-key="' + esc(a.key) + '" title="Click to filter by ' + esc(a.label) + '">' +
        '<div class="bar-row-head">' +
          '<span><strong>' + esc(a.label) + '</strong> <span class="muted mono" style="font-size:11px">(' + esc(a.key) + ')</span></span>' +
          '<span class="mono"><span style="color:var(--green)">' + fmtUsd(a.costUsd) + '</span> <span class="muted">(' + pct.toFixed(1) + '%)</span></span>' +
        '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + Math.max(1.5, pct) + '%;background:' + color + '"></div></div>' +
        '<div class="muted mono" style="font-size:11.5px;margin-top:4px">' +
          fmtTok(a.totalTokens) + ' tokens · ' + fmtInt(a.requests) + ' reqs · ' + fmtInt(a.sessions) + ' sessions' +
        '</div>' +
      '</div>'
    );
  }).join('');
}

function renderModelBars(models, totalCost) {
  const el = document.getElementById('model-bars');
  document.getElementById('model-count').textContent = models.length + ' models';
  if (!models.length) {
    el.innerHTML = '<div class="empty">No model data.</div>';
    return;
  }
  const palette = ['#e07a5f', '#a78bfa', '#38bdf8', '#4ade80', '#fbbf24'];
  el.innerHTML = models.map((m, idx) => {
    const pct = totalCost > 0 ? (m.costUsd / totalCost) * 100 : 0;
    const color = palette[idx % palette.length];
    return (
      '<div>' +
        '<div class="bar-row-head">' +
          '<span class="mono">' + esc(shortModel(m.label)) + '</span>' +
          '<span class="mono"><span style="color:var(--green)">' + fmtUsd(m.costUsd) + '</span> <span class="muted">(' + pct.toFixed(1) + '%)</span></span>' +
        '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + Math.max(1.5, pct) + '%;background:' + color + '"></div></div>' +
        '<div class="muted mono" style="font-size:11.5px;margin-top:4px">' +
          fmtTok(m.totalTokens) + ' tokens · ' + fmtInt(m.requests) + ' reqs' +
        '</div>' +
      '</div>'
    );
  }).join('');
}

function renderProjectsTable(projects) {
  const tbody = document.getElementById('projects-body');
  document.getElementById('project-count').textContent = projects.length + ' projects';
  if (!projects.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty">No projects matched.</td></tr>';
    return;
  }
  tbody.innerHTML = projects.slice(0, 30).map((p) => (
    '<tr>' +
      '<td title="' + esc(p.project || p.key) + '"><strong>' + esc(p.label) + '</strong><div class="muted mono" style="font-size:11px">' + esc(p.project || p.key) + '</div></td>' +
      '<td class="num">' + fmtInt(p.sessions) + '</td>' +
      '<td class="num">' + fmtInt(p.requests) + '</td>' +
      '<td class="num">' + fmtTok(p.inputTokens) + '</td>' +
      '<td class="num">' + fmtTok(p.outputTokens) + '</td>' +
      '<td class="num">' + fmtTok(p.cacheWriteTokens) + '</td>' +
      '<td class="num">' + fmtTok(p.cacheReadTokens) + '</td>' +
      '<td class="num"><strong>' + fmtTok(p.totalTokens) + '</strong></td>' +
      '<td class="num" style="color:var(--green);font-weight:600">' + fmtUsd(p.costUsd) + '</td>' +
    '</tr>'
  )).join('');
}

function renderSessionsTable(sessions) {
  const tbody = document.getElementById('sessions-body');
  document.getElementById('session-count').textContent = 'Showing top ' + Math.min(20, sessions.length) + ' of ' + sessions.length;
  if (!sessions.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty">No sessions matched.</td></tr>';
    return;
  }
  tbody.innerHTML = sessions.slice(0, 20).map((s) => (
    '<tr>' +
      '<td class="mono" style="color:var(--cyan)">' + esc(s.label) + '</td>' +
      '<td><span class="tag-app">' + esc(s.app || 'Unknown') + '</span></td>' +
      '<td>' + esc(s.project || '-') + '</td>' +
      '<td>' + s.models.map((m) => '<span class="tag">' + esc(shortModel(m)) + '</span>').join(' ') + '</td>' +
      '<td class="mono muted">' + esc((s.lastActive || '').replace('T', ' ').slice(0, 16)) + '</td>' +
      '<td class="num">' + fmtInt(s.requests) + '</td>' +
      '<td class="num">' + fmtTok(s.totalTokens) + '</td>' +
      '<td class="num" style="color:var(--green);font-weight:600">' + fmtUsd(s.costUsd) + '</td>' +
    '</tr>'
  )).join('');
}

function selectSpecificDate(dateStr) {
  if (!dateStr) return;
  state.date = dateStr;
  state.days = '';
  document.querySelectorAll('#range-pills .pill').forEach((b) => b.classList.remove('active'));
  const dateBtn = document.getElementById('date-btn');
  const datePicker = document.getElementById('date-picker');
  dateBtn.classList.add('active');
  dateBtn.textContent = '📅 ' + dateStr;
  datePicker.value = dateStr;
  datePicker.classList.add('hidden');
  loadData();
}

function clearSpecificDate(fallbackDays = '') {
  state.date = '';
  state.days = fallbackDays;
  const dateBtn = document.getElementById('date-btn');
  const datePicker = document.getElementById('date-picker');
  dateBtn.classList.remove('active');
  dateBtn.textContent = '📅 Date';
  datePicker.value = '';
  datePicker.classList.add('hidden');
  document.querySelectorAll('#range-pills .pill').forEach((b) => {
    b.classList.toggle('active', (b.dataset.days || '') === fallbackDays);
  });
  loadData();
}

document.getElementById('range-pills').addEventListener('click', (e) => {
  const btn = e.target.closest('button.pill');
  if (!btn) return;
  clearSpecificDate(btn.dataset.days || '');
});

document.getElementById('date-btn').addEventListener('click', () => {
  const picker = document.getElementById('date-picker');
  if (!picker.value) {
    const now = new Date();
    const today =
      now.getFullYear() + '-' +
      String(now.getMonth() + 1).padStart(2, '0') + '-' +
      String(now.getDate()).padStart(2, '0');
    picker.value = state.date || today;
  }
  picker.classList.remove('hidden');
  if (typeof picker.showPicker === 'function') {
    try {
      picker.showPicker();
    } catch {
      picker.focus();
    }
  } else {
    picker.focus();
  }
});

document.getElementById('date-picker').addEventListener('change', (e) => {
  if (e.target.value) {
    selectSpecificDate(e.target.value);
  }
});

document.getElementById('back-to-daily').addEventListener('click', () => {
  clearSpecificDate('');
});

document.getElementById('metric-pills').addEventListener('click', (e) => {
  const btn = e.target.closest('button.pill');
  if (!btn) return;
  document.querySelectorAll('#metric-pills .pill').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  state.metric = btn.dataset.metric || 'costUsd';
  render();
});

document.getElementById('app-filter').addEventListener('change', (e) => {
  state.app = e.target.value;
  loadData();
});

document.getElementById('app-bars').addEventListener('click', (e) => {
  const item = e.target.closest('.bar-item');
  if (!item) return;
  const key = item.dataset.appKey || '';
  state.app = state.app === key ? '' : key;
  document.getElementById('app-filter').value = state.app;
  loadData();
});

document.getElementById('model-filter').addEventListener('change', (e) => {
  state.model = e.target.value;
  loadData();
});

let projTimer = null;
document.getElementById('project-filter').addEventListener('input', (e) => {
  state.project = e.target.value;
  clearTimeout(projTimer);
  projTimer = setTimeout(loadData, 200);
});

document.getElementById('refresh-btn').addEventListener('click', loadData);
window.addEventListener('resize', () => {
  if (!state.report) return;
  if (state.date) {
    renderTimeChart(state.report.hourly, true);
  } else {
    renderTimeChart(state.report.daily, false);
  }
});

loadData();
</script>
</body>
</html>`;

function openUrlInBrowser(url: string): void {
  const platform = process.platform;
  if (platform === 'darwin') {
    execFile('open', [url], () => {});
  } else if (platform === 'linux') {
    execFile('xdg-open', [url], () => {});
  } else if (platform === 'win32') {
    execFile('cmd', ['/c', 'start', '', url], () => {});
  }
}

export function startDashboardServer(options: DashboardOptions): Promise<{
  server: http.Server;
  url: string;
}> {
  const host = options.host ?? '127.0.0.1';

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const hostHeader = (req.headers.host ?? '').toLowerCase();
      const hostname = hostHeader.replace(/:\d+$/, '');
      if (
        hostname &&
        hostname !== '127.0.0.1' &&
        hostname !== 'localhost' &&
        hostname !== '[::1]'
      ) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
      }

      const urlObj = new URL(req.url ?? '/', `http://${host}:${options.port}`);

      if (urlObj.pathname === '/api/usage') {
        try {
          const daysParam = urlObj.searchParams.get('days');
          const filters: UsageFilters = {
            ...options.initialFilters,
            date: urlObj.searchParams.get('date') || options.initialFilters?.date,
            since: urlObj.searchParams.get('since') || options.initialFilters?.since,
            until: urlObj.searchParams.get('until') || options.initialFilters?.until,
            days: daysParam ? Number(daysParam) : options.initialFilters?.days,
            app: urlObj.searchParams.get('app') || options.initialFilters?.app,
            project: urlObj.searchParams.get('project') || options.initialFilters?.project,
            model: urlObj.searchParams.get('model') || options.initialFilters?.model,
          };

          const scan = scanClaudeUsage(options.claudeDir);
          const report = buildUsageReport(scan, filters);

          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(JSON.stringify(report));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        }
        return;
      }

      if (urlObj.pathname === '/' || urlObj.pathname === '/index.html') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(DASHBOARD_HTML);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });

    server.on('error', reject);
    server.listen(options.port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : options.port;
      const url = `http://${host}:${actualPort}`;
      if (options.openBrowser) {
        openUrlInBrowser(url);
      }
      resolve({ server, url });
    });
  });
}
