import type { DuelDef } from "./types";
import { puckRush } from "./games/puckRush";
import { rallyPaddle } from "./games/rallyPaddle";
import { ringOut } from "./games/ringOut";
import { tailSpin } from "./games/tailSpin";
import { threeUp } from "./games/threeUp";
import { tugLine } from "./games/tugLine";
import { quickDraw } from "./games/quickDraw";

/** The 2D duels that run in the shared runner. Cargo Clash (3D) has its own screen. */
export const DUELS: DuelDef[] = [puckRush, ringOut, tailSpin, rallyPaddle, threeUp, tugLine, quickDraw];

export const duelById = (id: string) => DUELS.find((d) => d.id === id);
