# Token Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/competitions/token-radar-01) [![Rank](https://make.fun/badge/token-radar-01/ningyao955/token-radar/rank.svg)](https://make.fun/competitions/token-radar-01) [![Reward](https://make.fun/badge/token-radar-01/ningyao955/token-radar/reward.svg)](https://make.fun/competitions/token-radar-01)

Entry for make.fun **token-radar-01**. Token Radar reads a sealed DefiLlama snapshot and keeps the DeFi protocols that record no token yet. It ranks them by a modelled implied launch value and gives every row a step-by-step farm plan. A static dashboard shows the board.

> The implied value is a model built from snapshot fields. It is not a price, a forecast or financial advice. Farm plans put real funds at smart-contract risk.

![Ranked board](screenshots/1-board.png)

## Requirements

- Node.js 22 or later (see `engines` in `package.json`). It uses only the standard library, has no npm dependencies and makes no network calls at run time.
- For local runs, the competition kit unpacked at `kit/token-radar-01-kit/`. The kit is not committed (see `.gitignore`).

## Run

```sh
npm run build     # node main.ts --input kit/token-radar-01-kit/input/snapshot.json --output out
npm run inspect   # node tools/inspect.mjs out
```

| | Default | Override |
|---|---|---|
| Input | `/input/snapshot.json` | `--input <file or dir>` |
| Output | `/output` | `MAKEFUN_OUTPUT_DIR` or `--output <dir>` |

The snapshot is rejected unless every protocol has the ten fields the model needs: `slug`, `name`, `category`, `chains`, `tvl_usd`, `change_7d`, `mcap_usd`, `listed_at`, `gecko_id` and `symbol`. Every output is a pure function of the snapshot, so two runs on the same snapshot write the same bytes.

On the kit snapshot the build reports 758 protocols and 178 ranked rows (40 of them on the watchlist), with 580 excluded.

## Output

| Path | Contents |
|---|---|
| `board.json` | The ranked board the gate checks. Every row is a snapshot protocol with a rank, an implied value and farm steps. |
| `data.js` | The dashboard data as one script (`window.RADAR`). |
| `dashboard/` | The static page, copied from this repository. It loads `../data.js`. |
| `screenshots/` | The three screenshots, copied from this repository. |
| `dossier.json` | The bytes from `buildDossier` in `vendor/makefun-board.ts`, written last. |

To view the board, open `out/dashboard/index.html` in a browser.

## Model

The model is in `lib/model.ts` (version `token-radar/tr-1`). No protocol name is special-cased.

1. **Survivors.** A protocol survives when it records no token (`gecko_id`, `symbol` and `mcap_usd` all null). It must also not be a wrapped, staked, bridged, versioned or exchange product. A protocol at or above the snapshot floor that passes every visible rule but is not on the house watchlist is also excluded. The only rule left that could drop it is DefiLlama's `parentProtocol`, so it is treated as a sub-product.
2. **Implied value.**

   ```
   implied = TVL x category multiple x growth factor x age factor x chain factor
   ```

   | Factor | Rule |
   |---|---|
   | Category multiple | The median market cap / TVL of launched protocols in the same category, counting one entry per token with its TVL summed across every protocol that carries it. Clamped to 0.05..2. Categories with fewer than 3 such tokens use the all-category median and are flagged. |
   | Growth | `1 + 0.5 x clamp(change_7d, -50, +100) / 100`. Missing data gives 1.0 and is flagged. |
   | Age with no token | `0.7 + 0.3 x min(days listed, 1095) / 1095`. Missing data gives 0.85 and is flagged. |
   | Chain reach | `1 + 0.05 x min(chains - 1, 4)` |

3. **Rank.** Rows are ranked by implied value, with ties broken by slug. Each row has a farm plan built from its own record: chain, deposit, weekly activity, holding period, exit triggers and safe-claim guidance, each with a cost and a time.

## Checks

`npm run inspect` prints the top rows and a sample farm plan, then checks that:

- every slug is in the snapshot, and slugs are unique
- the watchlist is covered
- ranks run 1..N
- implied value never increases down the board, and every value is a positive whole number
- each row has 3 to 12 farm steps of 20 to 600 characters
- no row records a token

## Dashboard

The dashboard has five views:
- **Board:** the ranked table
- **Protocol detail:** the factors, data notes and farm plan
- **How the value is computed:** the method and the category comparables
- **Excluded protocols:** each one with its reason
- **Token already trades**

The board can be filtered by search, category, chain, tier, minimum TVL, 7-day TVL trend and complete data only.

![Protocol detail](screenshots/2-detail.png)

![Filtered board](screenshots/3-filtered.png)

## Layout

```
main.ts                  entry point: reads the snapshot, runs the model, writes the outputs
lib/model.ts             survivors, implied value, ranking, farm plans, board checks
dashboard/               static page (index.html, app.js, app.css)
screenshots/             the three screenshots shipped with the output
vendor/makefun-board.ts  the kit's dossier builder, byte for byte
tools/inspect.mjs        prints and checks a built board
tools/vendor.mjs         copies vendor/makefun-board.ts from the kit and checks its sha256 against kit.json
tools/owner.mjs          writes .makefun/owner.json from a solana-keygen keypair (public key only)
.makefun/owner.json      the entry's owner wallet (public key)
```

`tools/owner.mjs` reads only the public half of the keypair. Keypair files and `.env` are listed in `.gitignore`.

## License

MIT. See [LICENSE](LICENSE).
