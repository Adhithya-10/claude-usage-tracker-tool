# claude-usage

A fast, 100% offline, zero-runtime-dependency Node.js / TypeScript CLI and local web dashboard for inspecting Claude Code token usage and estimated API costs on your device.

## Features

- **100% local & read-only**: Recursively scans `~/.claude/projects` (plus `~/.config/claude/projects` and `CLAUDE_CONFIG_DIR`), including nested subagent logs. Makes zero network requests to Anthropic and never reads credentials or tokens.
- **Accurate streaming deduplication**: Deduplicates repeated streaming chunks by `(message.id, requestId)` so tokens and costs are never double-counted.
- **App-wise, model, project & session breakdowns**: Automatically detects which client/app invoked Claude (OriginKit, Orca, T3 Code, Claude Desktop, Claude Code CLI, VS Code, SDK, etc.).
- **Daily & 24-hour hourly views**: Inspect daily trends or select any specific date (via the dashboard `📅 Date` button or `--date YYYY-MM-DD`) to view the 24-hour hourly usage chart.
- **Full token & cost metrics**: Tracks input, output, 5-minute & 1-hour cache writes, cache reads, cache hit rate, thinking tokens, rolling 5-hour window, and estimated Anthropic API cost.
- **Flexible filtering & export**: Filter by `--days`, `--date`, `--since`, `--until`, `--app`, `--project`, `--model`, and export as `--json` or `--csv`.

## Quick Start

```bash
npm install
npm run build
node dist/src/cli.js
```

Install globally on your machine to run `claude-usage` from anywhere:

```bash
npm link
claude-usage
```

## Commands

```bash
claude-usage                        # Summary KPIs, 14-day chart, apps, models & top projects
claude-usage apps                   # Breakdown by app / client
claude-usage daily --days 7         # Last 7 days breakdown
claude-usage daily --date 2026-12-14
claude-usage daily --app orca       # Filter any view by app
claude-usage monthly                # Monthly totals
claude-usage models                 # Breakdown by Claude model
claude-usage projects --limit 15    # Top 15 projects by estimated cost
claude-usage sessions --limit 20    # Most recent sessions
claude-usage dashboard              # Launch interactive local web dashboard on :3456
```

## Sharing & Distribution

### Share as a single tarball (no GitHub/npm required)
```bash
npm pack
# Send claude-usage-1.0.0.tgz — recipient installs with:
npm install -g ./claude-usage-1.0.0.tgz
claude-usage dashboard
```

### Share via GitHub
```bash
npx github:<your-username>/<repo-name> dashboard
```

### Publish to npm
Update `"name"` in `package.json` (e.g., `"@yourhandle/claude-usage"`), then:
```bash
npm publish --access public
# Anyone can run:
npx @yourhandle/claude-usage dashboard
```

## Export

```bash
claude-usage daily --json > usage.json
claude-usage apps --csv > apps.csv
```

## Testing

```bash
npm test
```
