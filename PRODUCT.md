# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Friends playing together**, usually in a voice call, one sending the other an invite link or
  sharing one keyboard. They want a quick 1v1 to settle who's better, learnable by watching one round.
- **Hackathon judges** (MagicBlock, Solana Blitz v10, theme Entertainment Finance) who open the live
  link and need to see a fun game and real onchain ownership within a minute.

## Product Purpose

**Duelyard** is an arcade of quick two-player duels in the browser. Each duel is short, readable and
replayable. Where a duel has loot, what you win is really yours on Solana.
Success for the hackathon: two people finish a Cargo Clash round, a steal decides it, the result
settles on devnet, and the winner sees their items in their wallet.

## Positioning

A fun brawl first; the loot is real underneath. The first game, **Cargo Clash**, runs its whole match
on a MagicBlock Ephemeral Rollup (every move checked onchain at game speed), rolls each crate's
contents with MagicBlock VRF, and settles scores and hauls to Solana. Other duels in the library are
original takes on classic two-player formats (paddle, puck, push-out, grid games).

## Operating Context

- Desktop browser, keyboard; two players on one keyboard (local) or two browsers (online, Cargo Clash).
- Online play needs a devnet wallet (Phantom / Solflare) for create, join and claim only; a browser
  match key signs every move.
- Judged from a live URL, a public GitHub repo and a short demo video.

## Capabilities and Constraints

- Built: Cargo Clash 3D client (Three.js) with local two-player practice; Anchor program compiled
  (create, delegate, join, step, VRF crate roll, finish with commit + undelegate).
- Not yet built: devnet deploy, online rooms, VRF on devnet, settlement UI, haul claim, other duels.
- Submission deadline Fri 27 Nov 2026, 3:00 PM IST. Cargo Clash onchain comes before library breadth.
- Original names, art and code only. Classic formats are fine; no copied assets, names or looks from
  existing apps or portals.

## Brand Commitments

- Umbrella name **Duelyard**, tagline **Settle it.** (confirmed 23 Nov 2026). Not cargo-themed: the
  platform is about rivalries between friends. Cargo Clash stays as one of the duels.
- **Core concept (confirmed 23 Nov 2026):** two friends play a best-of-5 **Cup**; a wheel (MagicBlock
  VRF online) picks each next duel so nobody picks their best game; the winner takes **The Belt**, a
  championship belt that moves between the friends and must be defended; the head-to-head record is
  kept onchain. Free to play, no wagering. Chosen because 1v1 wager duels on Solana are crowded
  (SolGun, sNiPeRz, Solwaris, DUELPVP, SolDuel, OMG Arcade, Pengu Clash) and a persistent rivalry
  between two specific friends was not found.
- **House style (locked 23 Nov 2026): pure cut paper.** Characters are flat paper cut-outs with torn
  edges and halftone shading; scenes are layered paper with tape and marker accents. Palette near-black,
  safety orange, acid lime, warm white, kraft brown. All art is made in one session so it stays
  consistent. References: `docs/art/key-art-v3-cut-paper.png`, `docs/art/roster-v1.png`.
- **Cast (locked 23 Nov 2026):** Rush (tall, spiky, orange track jacket, points), Brick (short and wide,
  lime cat-ear hoodie), Dot (small, glasses, afro puffs, kraft overalls, stopwatch), Vex (bob over one
  eye, long black coat, lime scarf).
- Duels: Cargo Clash, Puck Rush, Ring Out, Tail Spin, Rally Paddle, Three Up, Tug Line, Quick Draw.
- Crate rarities in Cargo Clash: Common, Rare, Epic, Legendary.

## Evidence on Hand

- Working local build and screenshots of Cargo Clash 3D.
- No users, testimonials, metrics or press yet; do not invent any.

## Product Principles

1. A duel is learnable by watching one round.
2. Fun first; ownership is the twist, never the lecture.
3. Every onchain claim on screen is backed by a link you can check.
4. Two players, equal footing: same speed, same rules, visible outcomes.
