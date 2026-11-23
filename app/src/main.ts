import "./style.css";
import "./ui/home.css";
import "./ui/spin.css";
import { World3D } from "./render/World3D";
import { Hud } from "./ui/hud";
import { LocalGame } from "./game/LocalGame";
import { Home } from "./ui/Home";
import "./duels/duel.css";
import { DuelRunner } from "./duels/DuelRunner";
import { Cup } from "./duels/Cup";
import { duelById } from "./duels/registry";
import { applyCast, loadPicks, DEFAULT_PICKS } from "./duels/cast";

const root = document.getElementById("game")!;
const world = new World3D(root);

const hud = new Hud(root, () => { location.hash = ""; });
hud.hide();
const game = new LocalGame(world, hud);

const home = new Home(document.body);
// Cargo Clash's tile shows a render of the real arena (rendered before attract mode moves it)
home.setCover("cargo-clash", game.cover());

const goHome = () => { location.hash = ""; };
const runner = new DuelRunner(document.body, goHome);
const cup = new Cup(document.body, runner, goHome);

function route(): void {
  document.documentElement.classList.remove("on-home");
  const path = location.hash.replace(/^#\/?/, "");
  runner.stop();
  cup.stop();
  if (path === "cargo-clash") {
    home.hide();
    game.paused = false;
    game.enter();
    return;
  }
  game.exit();
  game.paused = true; // nothing shows the arena outside Cargo Clash
  // the ticket pick plays the duels and Cups; the landing and its live previews stay Rush vs Vex
  applyCast(path === "cup" || path.startsWith("duel/") ? loadPicks() : DEFAULT_PICKS);
  if (path === "cup") {
    home.hide();
    cup.start();
  } else if (path.startsWith("duel/") && duelById(path.slice(5))) {
    home.hide();
    runner.start(duelById(path.slice(5))!);
  } else {
    home.show();
    document.documentElement.classList.add("on-home");
  }
}
window.addEventListener("hashchange", route);
route();

// Dev-only handle for automated playtests in the browser console.
if (import.meta.env.DEV) Object.assign(window as object, { __game: game, __runner: runner, __cup: cup });
