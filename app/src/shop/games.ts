// The Duelyard shelf. Classic two-player formats, our own names, rules and art.
// `status: "live"` games are playable; the rest stand on the shelf shrink-wrapped.

export interface GameBox {
  id: string;
  title: string;
  status: "live" | "soon";
  spine: string; // spine / band colour
  ground: string; // cover background
  blurb: string; // one line on the box
  how: string[]; // three short lines on the counter card
  keys?: [string, string]; // player 1 / player 2 controls
  onchain?: boolean;
  cover?: string; // inline SVG for geometry covers; Cargo Clash uses a live render
}

const svg = (body: string) =>
  `<svg viewBox="0 0 120 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
const INK = "#08091a";

export const GAMES: GameBox[] = [
  {
    id: "cargo-clash",
    title: "Cargo Clash",
    status: "live",
    spine: "#ff5a1f",
    ground: "#fff6ea",
    blurb: "Kart brawl. Steal the crate, bank the loot.",
    how: [
      "Drive into the crate to grab it. Carrying slows you down.",
      "Ram the carrier to knock it loose, then grab it yourself.",
      "Bank it at the dock. Every crate is rolled by MagicBlock VRF and the haul is yours.",
    ],
    keys: ["W A S D", "Arrow keys"],
    onchain: true,
  },
  {
    id: "puck-rush",
    title: "Puck Rush",
    status: "live",
    spine: "#35d3ff",
    ground: "#08091a",
    blurb: "Air-table puck duel. First to five.",
    how: ["Each striker stays in its own half.", "Score in the other goal.", "First to five wins."],
    cover: svg(`
      <rect x="10" y="10" width="100" height="130" rx="14" fill="#1d2040" stroke="${INK}" stroke-width="3"/>
      <line x1="10" y1="75" x2="110" y2="75" stroke="#fff6ea" stroke-width="3" stroke-dasharray="6 5"/>
      <circle cx="60" cy="75" r="16" fill="none" stroke="#fff6ea" stroke-width="3"/>
      <rect x="40" y="10" width="40" height="8" fill="#ff5a1f" stroke="${INK}" stroke-width="2"/>
      <rect x="40" y="132" width="40" height="8" fill="#35d3ff" stroke="${INK}" stroke-width="2"/>
      <circle cx="60" cy="36" r="13" fill="#ff5a1f" stroke="${INK}" stroke-width="3"/>
      <circle cx="60" cy="36" r="5" fill="#fff6ea"/>
      <circle cx="44" cy="114" r="13" fill="#35d3ff" stroke="${INK}" stroke-width="3"/>
      <circle cx="44" cy="114" r="5" fill="#fff6ea"/>
      <circle cx="78" cy="88" r="8" fill="#c6ff2e" stroke="${INK}" stroke-width="3"/>`),
  },
  {
    id: "ring-out",
    title: "Ring Out",
    status: "live",
    spine: "#ffb020",
    ground: "#c6ff2e",
    blurb: "Push your rival off the mat.",
    how: ["Charge to shove.", "Stay inside the ring.", "First to three falls."],
    cover: svg(`
      <circle cx="60" cy="78" r="50" fill="#fff6ea" stroke="${INK}" stroke-width="3"/>
      <circle cx="60" cy="78" r="40" fill="none" stroke="#ff5a1f" stroke-width="4"/>
      <circle cx="46" cy="72" r="15" fill="#ffb020" stroke="${INK}" stroke-width="3"/>
      <circle cx="78" cy="88" r="15" fill="#35d3ff" stroke="${INK}" stroke-width="3"/>
      <path d="M58 76 L66 84" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <path d="M92 60 l8 -6 M96 70 l10 -2 M94 80 l9 3" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`),
  },
  {
    id: "tail-spin",
    title: "Tail Spin",
    status: "live",
    spine: "#c6ff2e",
    ground: "#08091a",
    blurb: "Light-trail duel. Don't hit a wall.",
    how: ["You leave a trail as you move.", "Turn before you hit any trail.", "Last one moving wins."],
    cover: svg(`
      <rect x="0" y="0" width="120" height="150" fill="#08091a"/>
      <path d="M14 130 V80 H50 V40 H96 V20" fill="none" stroke="#ffb020" stroke-width="7" stroke-linejoin="round"/>
      <path d="M106 128 V100 H70 V64 H30 V24" fill="none" stroke="#35d3ff" stroke-width="7" stroke-linejoin="round"/>
      <rect x="90" y="12" width="12" height="12" fill="#ffb020" stroke="#fff6ea" stroke-width="2"/>
      <rect x="24" y="16" width="12" height="12" fill="#35d3ff" stroke="#fff6ea" stroke-width="2"/>`),
  },
  {
    id: "rally-paddle",
    title: "Rally Paddle",
    status: "live",
    spine: "#2a2f5c",
    ground: "#fff6ea",
    blurb: "Paddle rally that speeds up every hit.",
    how: ["Keep the ball in play.", "Each hit is faster.", "First to five."],
    cover: svg(`
      <rect x="10" y="10" width="100" height="130" fill="#2a2f5c" stroke="${INK}" stroke-width="3"/>
      <line x1="60" y1="10" x2="60" y2="140" stroke="#fff6ea" stroke-width="3" stroke-dasharray="7 6"/>
      <rect x="18" y="44" width="10" height="34" rx="3" fill="#ffb020" stroke="${INK}" stroke-width="3"/>
      <rect x="92" y="82" width="10" height="34" rx="3" fill="#35d3ff" stroke="${INK}" stroke-width="3"/>
      <circle cx="74" cy="56" r="7" fill="#c6ff2e" stroke="${INK}" stroke-width="3"/>
      <path d="M40 66 L64 58" stroke="#fff6ea" stroke-width="3" stroke-linecap="round" stroke-dasharray="3 5"/>`),
  },
  {
    id: "three-up",
    title: "Three Up",
    status: "live",
    spine: "#ff5a1f",
    ground: "#c6ff2e",
    blurb: "Noughts and crosses, but pieces expire.",
    how: ["Place three in a row.", "Your fourth piece removes your oldest.", "No draws, ever."],
    cover: svg(`
      <rect x="14" y="24" width="92" height="92" rx="10" fill="#fff6ea" stroke="${INK}" stroke-width="3"/>
      <path d="M45 28 V112 M75 28 V112 M18 55 H102 M18 85 H102" stroke="${INK}" stroke-width="3"/>
      <circle cx="30" cy="40" r="9" fill="none" stroke="#35d3ff" stroke-width="5"/>
      <circle cx="60" cy="70" r="9" fill="none" stroke="#35d3ff" stroke-width="5"/>
      <path d="M82 92 l14 14 M96 92 l-14 14 M52 32 l14 14 M66 32 l-14 14" stroke="#ff5a1f" stroke-width="5" stroke-linecap="round"/>
      <circle cx="90" cy="70" r="9" fill="none" stroke="#35d3ff" stroke-width="5" opacity=".35"/>`),
  },
  {
    id: "tug-line",
    title: "Tug Line",
    status: "live",
    spine: "#35d3ff",
    ground: "#fff6ea",
    blurb: "Mash to pull. Timing beats speed.",
    how: ["Tap in rhythm to pull.", "Off-beat taps slip.", "Drag the flag past your line."],
    cover: svg(`
      <rect x="10" y="66" width="100" height="10" rx="5" fill="#b8865a" stroke="${INK}" stroke-width="3"/>
      <path d="M60 60 V92" stroke="${INK}" stroke-width="3"/>
      <path d="M60 60 L76 66 L60 72 Z" fill="#ff5a1f" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="18" cy="70" r="12" fill="#ffb020" stroke="${INK}" stroke-width="3"/>
      <circle cx="102" cy="70" r="12" fill="#35d3ff" stroke="${INK}" stroke-width="3"/>
      <path d="M40 112 V128 M80 112 V128" stroke="${INK}" stroke-width="3" stroke-dasharray="4 4"/>`),
  },
  {
    id: "quick-draw",
    title: "Quick Draw",
    status: "live",
    spine: "#ffb020",
    ground: "#08091a",
    blurb: "Wait for the signal. Fastest hand wins.",
    how: ["Wait for GO.", "Hit your key first.", "Early press loses the round."],
    cover: svg(`
      <rect x="0" y="0" width="120" height="150" fill="#08091a"/>
      <circle cx="60" cy="70" r="34" fill="#ff5a1f" stroke="#fff6ea" stroke-width="4"/>
      <path d="M60 40 L66 64 L88 70 L66 76 L60 100 L54 76 L32 70 L54 64 Z" fill="#fff6ea"/>
      <rect x="16" y="118" width="30" height="16" rx="4" fill="#ffb020" stroke="#fff6ea" stroke-width="2"/>
      <rect x="74" y="118" width="30" height="16" rx="4" fill="#35d3ff" stroke="#fff6ea" stroke-width="2"/>`),
  },
];
