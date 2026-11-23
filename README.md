# Duelyard

A two-player arcade for settling rivalries, built for **Solana Blitz v10** (MagicBlock, theme:
Entertainment Finance). Pull the lever on a cut-paper slot machine: the left reel is you, the right
reel is your rival, the middle reel picks one of 22 one-minute duels, and you play it side by
side on one keyboard (or against the computer). Win three duels in a Cup and you hold **the Belt** until your rival takes it
back.

**Cargo Clash** is the flagship duel: a 75-second 3D kart brawl where every crate's contents are
rolled by **MagicBlock VRF**, the match runs on a **MagicBlock Ephemeral Rollup**, and scores settle
to **Solana devnet**. Spec: [`docs/PRD.md`](docs/PRD.md). Brand record: [`PRODUCT.md`](PRODUCT.md).

## Status

| Part | State |
|---|---|
| Landing hero: Rush and Vex either side of a TV playing live computer-vs-computer duels; one scroll glides to the slot machine | Working |
| Landing: slot machine with live reels, pullable lever, ticket payout, fighter pick that carries into play | Working |
| Landing: Quick Draw playable right on the page (Space vs Enter, or tap) | Working |
| Landing: "What's on", the duel library as a TV guide with genre tabs (Sport, Brawl, Reflex, Mash, Brains) and a live preview | Working |
| 22 two-player duels, each with a how-to card, a computer opponent and synthesised sound (Web Audio, on by default, no audio files) | Working, local |
| Fair play: a player who presses nothing can't win (timeouts count as losses, no stalled rounds) | Working |
| The Cup (best of five) and the Belt ceremony, rivalry record in `localStorage` | Working, local |
| Cargo Clash 3D client (Three.js), local two-player | Working |
| Connect wallet in the nav (Wallet Standard: Phantom, Solflare and others; devnet) | Working |
| Anchor program `programs/cargo_clash` | Builds; not deployed yet |
| Devnet deploy, online rooms by link, VRF picks, onchain Belt and record | Next |

Everything playable today runs in the browser; a wallet is optional until the onchain rooms land.

The 22 duels: Arm Lock, Coin Rush, Copycat, Dash, Dodge, Drop Four, Fuse, Hand Off, Head Ball,
Ink Tanks, Lunge, Puck Rush, Quick Draw, Rally Paddle, Ring Out, Spike Run, Spot Kick, Stack Up,
Tail Spin, Three Up, Tug Line, Turf.

## Run the site

Needs Node 24 (see `.nvmrc`; Node 20+ works) and npm.

```bash
cd app
npm ci          # exact versions from package-lock.json
npm run dev     # http://localhost:5173
```

Controls: **P1** W A S D + Space, **P2** Arrow keys + Enter.

On the landing, Space and Enter also fire in the Quick Draw section while it is on screen.

Routes: `#/` landing, `#/duel/<id>` a single duel, `#/cup` the Cup, `#/cargo-clash` the kart brawl.

### Production build

```bash
cd app
npm run build   # type-checks (tsc --noEmit), then vite build into app/dist
npm run preview # serves app/dist on http://localhost:4173
```

`app/dist` is a static site; any static host works. No environment variables are needed.

## Build the program (WSL Ubuntu)

Toolchain pinned to what MagicBlock's examples test together:

| Tool | Version |
|---|---|
| Anchor CLI / anchor-lang | 1.0.2 (all `anchor-*` macro crates pinned to 1.0.2 in `Cargo.lock`) |
| ephemeral-rollups-sdk | 0.18.0 with `anchor`, `vrf` (0.20.x is the validator-2.0 line; its `#[vrf]` doesn't compile) |
| Solana CLI (Agave) | 3.1.10 |

```bash
# inside WSL, from the repo root
bash scripts/build.sh
```

If `anchor build` complains about `CreateAccountAllowPrefund`, cargo pulled newer Anchor macro
crates; run `bash scripts/pin-anchor.sh`. `scripts/wsl-env.sh` puts Rust, Solana and Anchor on PATH.

The program id in `Anchor.toml` comes from `target/deploy/cargo_clash-keypair.json`, which is
generated on first build and never committed. A fresh clone gets a new keypair: run
`anchor keys sync` before deploying so `declare_id!` and `Anchor.toml` match it.

## How Cargo Clash goes onchain

```
Browser (Three.js)                           MagicBlock Ephemeral Rollup (devnet)
 own kart predicted locally ── step @ ~12 Hz ─▶  cargo_clash: checks speed, pickup, ram, bank
 other kart interpolated   ◀─ account updates ─  requests VRF for each crate (ephemeral queue)
                                                 finish: commit + undelegate to Solana
```

| Instruction | Layer | Signer | Purpose |
|---|---|---|---|
| `create_match`, `delegate_match` | Solana | host wallet | create the Match PDA and hand it to the rollup |
| `join` | rollup | wallet + browser match key | take a seat, bind the match key (no more wallet pop-ups) |
| `step(seq, x, y)` | rollup | match key | speed bound, then pickup / ram / bank |
| `request_crate` / `callback_crate` | rollup | match key / VRF identity | roll the next crate's rarity |
| `finish` | rollup | any player key | after the deadline: settle to Solana |

Rarity (VRF roll 0–99): Common 60% = 1 pt, Rare 25% = 2, Epic 12% = 3, Legendary 3% = 5.

Numbers shared by client and program live in `app/src/game/constants.ts` and
`programs/cargo_clash/src/constants.rs`. **Change both together.**

## Repo layout

```
app/                    Vite + TypeScript client (no framework)
  public/art/           shipped art: cast, poses, props, textures, the slot machine and lever
  src/main.ts           hash router: landing, duels, Cup, Cargo Clash
  src/ui/               landing (Home.ts, Reels.ts, Montage.ts, DuelPreview.ts, sound.ts, home.css, spin.css)
  src/duels/            the 22 duels (games/), registry.ts, DuelRunner (frame, HUD, how-to card), Cup, cast, record
  src/chain/            wallet.ts: Wallet Standard connect (devnet)
  src/game/, src/render Cargo Clash: rules, kart physics, local loop, Three.js world
programs/cargo_clash    Anchor program
scripts/                WSL build helpers and the art scripts listed below
docs/                   PRD, design research, the slot-machine source art, retired UI experiments (old-ui/)
```

## Art and style rules

- Cut paper on a neutral black page: kraft, cream, orange (P1 / Rush), acid lime (P2), torn paper
  strips for frame edges, tape, cream die-cut rims, hard paper shadows, and an 8 fps stop-motion
  wobble (`@keyframes jitter` in `app/src/ui/spin.css`). Duels use the same kit in `app/src/duels/draw.ts`.
- Every word on screen is live type (Bricolage Grotesque for titles, Special Elite for notes),
  never lettering baked into an image.
- To re-cut the slot machine from its source: `python scripts/fix_arch.py docs/art/raw/slot-machine-v2.png docs/art/raw/slot-machine-v2-fixed.png 30 36`
  then `python scripts/cut_slot.py docs/art/raw/slot-machine-v2-fixed.png app/public/art/slot/machine.webp`
  (needs Python 3 with numpy and Pillow). The script prints the reel window positions used in `Home.ts`.
- Other art scripts (Python 3 with numpy, Pillow and scipy; sources live in `docs/art/raw/`, kept local):

| Script | Makes |
|---|---|
| `cut_parts.py` | puppet parts for the hero rivals (Vex's scarf, Rush's arm) in `art/rig/` |
| `fix_rush_hand.py` | removes the extra finger from Rush's cast sticker |
| `torn_backing.py` | the torn sheets cut around each rival's silhouette (`art/comic/back-*.webp`) |
| `cut_comic_crops.py` | the two close-up glares behind the hero frames |
| `cut_strips.py`, `cut_scraps.py` | torn paper strips (frame edges) and collage scraps |
| `neutral_night.py` | the black page texture (`art/tex/night.jpg`) without the old blue tint |

## Never commit

Keypairs (`target/deploy/*.json`, `id.json`), `.env` files, `node_modules/`, `dist/`. They are in
`.gitignore`, along with the large local design sources under `docs/art/`.
