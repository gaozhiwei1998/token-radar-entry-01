# token-radar-entry-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gaozhiwei1998/token-radar-entry-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gaozhiwei1998/token-radar-entry-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty: a Node 22 program (standard library only)
that reads a sealed DefiLlama snapshot, ranks **every clean pre-token protocol** in it by implied
launch value, and writes a static dashboard with a concrete farm plan for each one.

## How it ranks

```
implied = TVL × peer multiple × 0.70 haircut × momentum × breadth × maturity × size
```

- **Universe** — all protocols recording no token, minus products that are not a future launch of
  their own (CEX, bridges, liquid staking/restaking, versioned pools, wrapped/staked names,
  exchange-prefixed products). The ≥$50M watchlist is included in full; below-floor protocols are
  ranked early, before they cross it. No hand-kept list, no name is special-cased.
- **Peer multiple** — median mcap/TVL of token-bearing peers in the same category, winsorised and
  log-shrunk toward the global peer median with weight `n/(n+10)`, so one loud peer cannot set a
  category's multiple.
- **Adjustments** — a stated ×0.70 launch haircut; saturating 7-day momentum; log chain breadth;
  maturity that rises then mildly decays after 4 tokenless years; diminishing returns to size.
- Every row carries a scenario band, a confidence tier (A/B/C by peer depth and data completeness),
  an opportunity score, signal tags, and a category-specific farm plan with capital, cadence, hold
  period and the category's real risk.

The dashboard (dark, no network, no framework) offers search, category/confidence filters,
watchlist toggle, five sort orders, a per-protocol valuation breakdown, category-multiple and
momentum×value charts, and a full methodology/assumptions panel.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=/tmp/radar-out node main.ts --input <snapshot.json>
# writes /tmp/radar-out/{board.json,data.js,dashboard/,screenshots/,dossier.json}
# open /tmp/radar-out/dashboard/index.html via any static server rooted at /tmp/radar-out
```

In the grader, `main.ts` reads `/input/snapshot.json` and writes `/output` with no flags.

## Layout

- `main.ts` — entry point; gate shape (board, data.js, dashboard, screenshots, dossier).
- `lib/model.ts` — the peer-calibrated model and farm-plan generator.
- `dashboard/` — `index.html`, `app.css`, `app.js` (reads `../data.js`).
- `screenshots/` — board, detail and filtered views of this dashboard.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied unchanged.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
