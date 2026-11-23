# Cargo Clash: PRD v2

Solana Blitz v10 (MagicBlock), theme: **Entertainment Finance**.
Submit by **Fri 27 Nov 2026, 3:00 PM IST** (event closes 7:30 PM IST; confirm the live form early).
Replaces the v1 draft (`Downloads/Cargo-Clash-PRD.md`). What changed and why is at the end.

## One line

A 75-second, two-player kart brawl where every crate holds a VRF-rolled collectible: grab it, ram the
carrier to steal it, bank it, and you own what you banked, settled on Solana.

## Why this fits the theme and the judges

- **Entertainment Finance** means trading, collecting, competing and winning assets you own. Here the
  loot itself is the asset: each banked crate becomes an item in your onchain haul, and a steal takes
  real loot from the other player. Ownership happens every round, not only for the winner.
- **Every MagicBlock product does a visible job** (past winners all said this in one line):
  - **Ephemeral Rollup**: the whole match runs on it. Every move, pickup, ram and bank is a gasless
    transaction the program checks, at rollup speed.
  - **VRF**: rolls what is inside each crate (common / rare / epic / legendary). The roll is visible,
    verifiable and happens on the rollup.
  - **Commit + undelegate**: the final scores and hauls settle to Solana devnet, with an Explorer link.
- Past winners since v6 almost all use VRF and/or PER on top of a plain ER. This design uses ER + VRF.

## Target player and demo moment

A friend who joins from an invite link and learns by watching one pickup and one bank.
**Demo moment:** a last-second steal at the gate that both screens show identically, followed by the
haul settling on Solana and the winner's items appearing in their wallet.

## Game rules

| Rule | Value (tune in playtest) |
|---|---|
| Players | 2 per room, invite link |
| Round | 75 s, program clock |
| Crate | One at a time, spawns at centre after VRF rolls its contents |
| Rarity roll (VRF) | Common 60% = 1 pt, Rare 25% = 2 pt, Epic 12% = 3 pt, Legendary 3% = 5 pt |
| Carrier | Top speed -25% |
| Pickup | Automatic when a kart is within pickup radius of a loose crate |
| Ram | Moving into the carrier within ram radius drops the crate where they collided |
| Steal protection | Former carrier cannot re-pick for 1.0 s |
| Bank | Carrier enters the bank gate: crate's points added, item added to that player's haul |
| Win | Most points at the deadline. Equal points is a draw |
| Rematch | New match account, fresh timer and score |

Entry is free on devnet. No real-money stakes, public matchmaking or marketplace in hackathon scope.

## Player flow

1. **Host** connects a devnet wallet (Phantom/Solflare), clicks *Create room*. One base-layer
   transaction creates and delegates the match account. The room URL is copied.
2. **Guest** opens the URL, connects a wallet. Both players approve one *Join* that also funds a
   browser **match key** with 0.01 devnet SOL. From then on the match key signs every move:
   no more wallet pop-ups.
3. **Lobby** shows controls (WASD / arrows) and both players' ready state. Round starts when both are in.
4. **Play** 75 s. HUD shows timer, scores, who carries, crate rarity, and a feed line for every
   pickup / ram / steal / bank.
5. **Results**: winner, both hauls, settlement status (pending → confirmed / retry), Explorer link.
   Each player can **Claim haul** to mint their banked items as Metaplex Core assets on devnet.
   Rematch creates a new match.

## Architecture

```
Browser (Phaser 3 + TS + Vite)                 MagicBlock Ephemeral Rollup (devnet)
 local kart prediction  ── step tx @ ~12 Hz ──▶  cargo_clash program (same program ID)
 remote kart interpolation ◀─ account updates ─   validates and mutates the Match account
                                                  requests VRF for each crate (ephemeral queue)
          │                                                   │ finish → commit + undelegate
          ▼                                                   ▼
 Solana devnet (base): create + delegate Match ──────▶ settled Match ──▶ claim_haul (Core mint)
```

### Program (`programs/cargo_clash`, Anchor 1.0.2, ephemeral-rollups-sdk 0.18.0 with `vrf`)

One `Match` PDA per round, seeds `["match", host, match_id]`, well under the 10,240-byte commit cap.
It commits **once** (at the end), so the 10-commit limit never applies.

| Instruction | Layer | Who signs | Does |
|---|---|---|---|
| `create_match(match_id)` | base | host wallet | init Match, phase Lobby |
| `delegate_match` | base | host wallet | delegate Match to the ER |
| `join(match_key)` | ER | player wallet + match key | claim a seat, bind match key; 2nd join starts the round and requests the first crate roll |
| `step(seq, x, y)` | ER | match key | movement bound check, auto pickup / ram / bank, deadline check |
| `request_crate` | ER | match key | VRF request when no crate is live and none pending |
| `crate_callback(randomness)` | ER | VRF identity | sets rarity, spawns crate (bound to the pending request nonce) |
| `finish` | ER | any participant key | after deadline: phase Ended, commit + undelegate |
| `claim_haul` | base | player wallet | after settlement, once per player: mint Core assets for banked items |

Rule enforcement in `step` (all on the rollup):
- signer must be the seat's bound match key; `seq` strictly increasing (replay rejected)
- at least one slot since that seat's last accepted step; move distance ≤ speed × slots elapsed (capped)
- carrier speed limit applied; position clamped to the arena
- pickup only if crate loose, in range, not in that seat's cooldown
- ram only if the other seat carries, within ram radius, and the mover actually moved toward them
- bank only by the carrier inside the gate rectangle
- nothing scores at or after the deadline
- simultaneous actions resolve in accepted transaction order

### Client (`app/`, Vite + TypeScript + Phaser 3)

- `@solana/web3.js` + `@coral-xyz/anchor` 0.32.1 + `@magicblock-labs/ephemeral-rollups-sdk` 0.18.0
  (the versions MagicBlock's examples and skill pin together)
- Wallet Standard connect (Phantom / Solflare) for create, join and claim only
- Match key kept in `sessionStorage` per match so a reload restores the same seat
- Own kart predicted locally and reconciled to the accepted state; other kart interpolated
- ER websocket `onAccountChange` on the Match account drives the shared view

### Reconnect

Reload → same match key from `sessionStorage` → reload Match state from the ER and resume.
A disconnected kart simply stops sending steps; the program clock keeps running.

## Acceptance criteria (unchanged from v1, plus VRF and ownership)

- **Two-client round**: two players join by URL, finish a 75 s match, rematch. A third join is rejected.
- **Contested pickup**: both reach the crate together → exactly one carrier, both clients agree.
- **Last-second steal**: valid ram drops the crate, the other kart banks it, both show the same score.
- **Rule enforcement**: distant pickup, bank by non-carrier, replayed `seq`, teleport step, and scoring
  at/after the deadline all leave state unchanged.
- **VRF**: every crate's rarity comes from an authenticated callback; a spoofed callback is rejected;
  a late callback for a superseded request does nothing.
- **Recovery**: reload mid-round restores kart, score and timer. Retrying settlement or claim cannot
  change the winner or mint twice.
- **Onchain proof**: Explorer shows the committed Match; each player's claimed items are owned by
  their wallet and visible independently.
- **Playtest**: three uncoached sessions; note whether players understand pickup/bank, try a steal,
  rematch voluntarily. Measure step → visible on the other browser: median, p95, sample count, region.

## Plan (IST)

| Date | Exit condition |
|---|---|
| **Sun 23 Nov** | Toolchain in WSL. Client: one kart drives well locally, arena + crate + gate. Program compiles with create / delegate / join / step / finish. |
| **Mon 24 Nov** | Program deployed to devnet. Two browsers in one room agree on pickup, ram, bank. **Decision gate (night):** if full movement validation is not stable, fall back to the rollup checking only pickup / ram / bank events with positions bounded per event. |
| **Tue 25 Nov** | VRF crate rolls, timer, reconnect, settlement with Explorer link. Playtest and tune speed, cooldown, radii. |
| **Wed 26 Nov** | Haul claim (Core mint). Record the two-client steal demo + devnet proof. Deploy the client (static host). README + submission text. |
| **Thu 27 Nov** | Verify form fields, live URL, repo access, Explorer links. **Submit by 3 PM.** |

**Cut order if late:** Discord wrapper → extra visuals → Core mint (keep the settled haul on the
committed Match as the ownership proof) → arena becomes a plain rectangle. Never cut: two real
clients, ER-validated contest, VRF crate roll, settlement.

## Stretch (only after the full demo works)

Discord Activity wrapper, four players, more crate types and layouts, gamepad/touch, PER to hide
crate contents until banked.

## What changed from v1, and why

| v1 | v2 | Why |
|---|---|---|
| Only the winner gets one collectible; draws get nothing | Every banked crate is an item in your haul; each player claims their own | The theme is about winning assets you own. Steals now take loot, not just points |
| VRF was a stretch goal | VRF rolls every crate's contents (MVP) | Nearly every winner since v6 used VRF and/or PER; it is also the source of the loot's value |
| "Use a session key when supported by the example" | Browser match key, bound on-chain at `join`, funded once | Works the same on any example, removes wallet pop-ups, and keeps the program check simple |
| Per-input validation with no fallback date | Same, plus an explicit decision gate on Mon night | Movement sync is the biggest risk; decide early instead of on Wednesday |
| Collectible required for submission | Core mint is the last thing cut; the committed Match is the base proof | The settled result on Explorer is the required proof; Core is a second integration |
| Commit cadence unspecified | One commit, at the end | Avoids the 10-commit cap and per-commit fees entirely |
