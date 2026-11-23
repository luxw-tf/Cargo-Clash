// Pick-up-and-drag for paper pieces. Mouse and pen only: on touch screens a touch scrolls the
// page as usual and a tap still opens the piece. A drag that moves less than a few px is a tap.

export function draggable(el: HTMLElement, onTap?: () => void): void {
  let sx = 0, sy = 0, ox = 0, oy = 0, dx = 0, dy = 0, dragging = false, down = false, lastX = 0, vx = 0;
  const set = () => {
    el.style.translate = `${dx}px ${dy}px`;
    el.style.setProperty("--lean", `${Math.max(-12, Math.min(12, vx * 0.6))}deg`);
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    down = true; dragging = false;
    sx = e.clientX; sy = e.clientY; ox = dx; oy = dy; lastX = e.clientX; vx = 0;
  });
  el.addEventListener("pointermove", (e) => {
    if (!down) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!dragging && Math.hypot(mx, my) > 6) {
      dragging = true;
      el.setPointerCapture(e.pointerId);
      el.classList.add("held");
    }
    if (!dragging) return;
    vx = vx * 0.6 + (e.clientX - lastX) * 0.4; lastX = e.clientX;
    dx = ox + mx; dy = oy + my;
    set();
  });
  const up = () => {
    if (!down) return;
    down = false;
    if (dragging) {
      el.classList.remove("held");
      vx = 0; set();
      el.dataset.dragged = "1"; // the click that follows a drag is swallowed below
    }
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("click", (e) => {
    if (el.dataset.dragged) { e.preventDefault(); delete el.dataset.dragged; return; }
    if (onTap) { e.preventDefault(); onTap(); }
  });
  el.addEventListener("dragstart", (e) => e.preventDefault());
}

/** Grab-and-flick spinning for the wheel. Returns a function that spins it by code. */
export function flickWheel(host: HTMLElement, rotor: SVGGElement): (turns: number) => void {
  let angle = 0, vel = 0, raf = 0, grabbing = false, lastA = 0, lastT = 0;
  const apply = () => { rotor.style.transform = `rotate(${angle}deg)`; };
  const centre = () => { const r = host.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const at = (e: PointerEvent) => { const [cx, cy] = centre(); return (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI; };
  const coast = () => {
    vel *= 0.975; angle += vel; apply();
    raf = Math.abs(vel) > 0.05 ? requestAnimationFrame(coast) : 0;
  };
  rotor.style.transition = "none";
  host.addEventListener("pointerdown", (e) => {
    grabbing = true; host.setPointerCapture(e.pointerId); host.classList.add("held");
    cancelAnimationFrame(raf); raf = 0; vel = 0; lastA = at(e); lastT = performance.now();
  });
  host.addEventListener("pointermove", (e) => {
    if (!grabbing) return;
    const a = at(e); let d = a - lastA; if (d > 180) d -= 360; if (d < -180) d += 360;
    const now = performance.now(), dt = Math.max(1, now - lastT);
    angle += d; vel = vel * 0.5 + (d / dt) * 16 * 0.5; lastA = a; lastT = now; apply();
  });
  const release = () => {
    if (!grabbing) return;
    grabbing = false; host.classList.remove("held");
    if (Math.abs(vel) < 1.5) vel = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 8); // a tap gives it a spin
    if (!raf) raf = requestAnimationFrame(coast);
  };
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);
  return (turns: number) => { vel = 18 * Math.sign(turns || 1) + Math.random() * 6; if (!raf) raf = requestAnimationFrame(coast); };
}
