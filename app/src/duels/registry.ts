import type { DuelDef } from "./types";
import { puckRush } from "./games/puckRush";
import { rallyPaddle } from "./games/rallyPaddle";
import { ringOut } from "./games/ringOut";
import { tailSpin } from "./games/tailSpin";
import { threeUp } from "./games/threeUp";
import { tugLine } from "./games/tugLine";
import { quickDraw } from "./games/quickDraw";
import { spotKick } from "./games/spotKick";
import { headBall } from "./games/headBall";
import { dodge } from "./games/dodge";
import { armLock } from "./games/armLock";
import { dash } from "./games/dash";
import { inkTanks } from "./games/inkTanks";
import { fuse } from "./games/fuse";
import { turf } from "./games/turf";
import { coinRush } from "./games/coinRush";
import { lunge } from "./games/lunge";
import { handOff } from "./games/handOff";
import { dropFour } from "./games/dropFour";
import { copycat } from "./games/copycat";
import { stackUp } from "./games/stackUp";
import { spikeRun } from "./games/spikeRun";

/** The 2D duels that run in the shared runner. Cargo Clash (3D) has its own screen. */
export const DUELS: DuelDef[] = [
  puckRush, ringOut, tailSpin, rallyPaddle, threeUp, tugLine, quickDraw,
  spotKick, headBall, dodge, armLock, dash, inkTanks, fuse, turf, coinRush, lunge, handOff, dropFour, copycat, stackUp, spikeRun,
];

export const duelById = (id: string) => DUELS.find((d) => d.id === id);
