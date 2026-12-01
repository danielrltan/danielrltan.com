import { HL } from "./kernel.js";
const {
  Cam,
  clamp,
  facing,
  fit,
  hull,
  lerp,
  open,
  poly,
  prism,
  proj,
  ringAt,
  rings,
  rrect,
  run,
  seg,
  spring,
  stepS,
  tdone,
  tset,
  tval,
  tween,
  unproj,
  disposer,
  flatDot,
  mk,
  place,
  pointer,
  put,
  register,
  solid
} = HL;
const D = 34, W = 32, H = 44, DEEP = 1.2, TURN = 0.35;
const TEXT = ["xxxxx xxx", "xxx xxxxx", "xxxxxx xx", "xxxx xx", "xx xxxxx", "x"];
const KX = 45, KY = 3, KL = 38, KW = 28, KH = 4.5;
const KEY = 9.4, PITCH = 10.6, CAP = 6.4, NR = 4.8, NH = 7;
const STEP = 40, PRESS = 5, R0 = 0.7, R1 = 1.5;
const cs = Math.cos(TURN), sn = Math.sin(TURN);
const tw = (x, y) => [D / 2 + (x - D / 2) * cs - (y - W / 2) * sn, W / 2 + (x - D / 2) * sn + (y - W / 2) * cs];
const turn = (ring) => ring.map((q) => ({ ...q, u: tw(q.u, q.v)[0], v: tw(q.u, q.v)[1], nu: q.nu * cs - q.nv * sn, nv: q.nu * sn + q.nv * cs }));
const bz = (t, a, b, c, d) => a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3;
const PLUG = tw(D - 8, W), OUT = [PLUG[0] - sn * 13, PLUG[1] + cs * 13];
function cord(P) {
  const X = [KX, KX - 8, OUT[0], PLUG[0]], Y = [KY + KW - 5, KY + KW + 10, OUT[1], PLUG[1]], pts = [];
  for (let i = 0; i <= 160; i++) {
    const t = i / 160, x = bz(t, ...X), y = bz(t, ...Y);
    const dx = bz(t + 1e-3, ...X) - x, dy = bz(t + 1e-3, ...Y) - y, l = Math.hypot(dx, dy) || 1;
    const env = clamp(Math.min(t, 0.78 - t) / 0.12, 0, 1), a = 1.1 * env, w = t * 13 * Math.PI * 2;
    const zc = lerp(lerp(2.2, 4, t), a, env);
    pts.push(P(x - dy / l * a * Math.cos(w), y + dx / l * a * Math.cos(w), zc + a * Math.sin(w)));
  }
  return open(pts);
}
function mount({ stage, svg, read }, value) {
  const bag = disposer();
  const C = Cam(45, 0.5, 3.1);
  const crt = [[0, 0], [D, 0], [0, W], [D, W]].map((p) => tw(...p));
  fit(C, [...crt.map((p) => [...p, 0]), ...crt.map((p) => [...p, H]), [KX + KL, KY, 0], [KX + KL, KY + KW, 0], [KX, KY, 0], [OUT[0], OUT[1], 0]], 200, 166);
  const P = proj(C), front = facing(C);
  const Q = (x, y, z) => P(...tw(x, y), z);
  const onFace = (ring, dx) => poly(ring.map((q) => Q(D - dx, q.u, q.v)));
  const g = mk("g", {}, svg);
  const [br, bi] = rings(0, 0, D, W, 5, 1.4);
  put(solid(g), prism(P, front, turn(br), turn(bi), 0, H));
  mk("path", { d: poly(ringAt(P, turn(rrect(3.5, 8, 8.5, 24, 2.5, 4)), H)), class: "nf lo" }, g);
  mk("path", { d: onFace(rrect(4.2, 20, 27.8, 39.5, 3.2, 4), 0), class: "nf" }, g);
  mk("path", { d: onFace(rrect(5.4, 21.2, 26.8, 38.4, 2.4, 4), DEEP), class: "nf lo" }, g);
  mk("path", { d: onFace(rrect(4.5, 11.5, 15.5, 12.9, 0.7, 2), 0), class: "nf" }, g);
  mk("path", { d: seg(Q(D, 3, 4.5), Q(D, W - 3, 4.5)), class: "nf lo" }, g);
  const cells = [];
  TEXT.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch !== "x") return;
    const el = mk("circle", { r: R0, class: "dot off" }, g);
    place(el, Q(D - DEEP, 25.3 - c * 2.3, 36.6 - r * 2.8));
    cells.push({ el, v: -1, cls: "dot off" });
  }));
  const N = cells.length, count = (v) => Math.floor(clamp(v, 0, 100) / 100 * N);
  mk("path", { d: cord(P), class: "nf lo" }, g);
  const kp = (x, y) => [KX + x, KY + y];
  const [sr, si] = rings(KX, KY, KX + KL, KY + KW, 4, 1.1);
  put(solid(g), prism(P, front, sr, si, 0, KH));
  mk("path", { d: poly(ringAt(P, rrect(...kp(14.1, 3.4), ...kp(35.3, 24.6), 2.4, 4), KH)), class: "nf lo" }, g);
  [[0, "nf"], [0.9, "nf lo"]].forEach(([b, cls]) => mk("path", { d: poly(ringAt(P, rrect(...kp(3.8 + b, 16 + b), ...kp(11.2 - b, 25 - b), 1.4 - b, 3), KH)), class: cls }, g));
  const [nx, ny] = kp(7.4, 8.7);
  mk("path", { d: poly(ringAt(P, rrect(nx - NR - 1, ny - NR - 1, nx + NR + 1, ny + NR + 1, NR + 1, 5), KH)), class: "nf lo" }, g);
  const items = [{ n: "knob", x: nx, y: ny, top: KH + NH, press: 2.4 }];
  [[2, 0, 1], [1, 0, 0], [4, 1, 1], [3, 1, 0]].forEach(([n, row, col]) => {
    const [x, y] = kp(19.4 + row * PITCH, 19.3 - col * PITCH);
    items.push({ n: "key " + n, x, y, top: KH + CAP, press: PRESS });
  });
  const h = KEY / 2, t = h - 1.1;
  items.forEach((it, i) => {
    it.el = solid(g);
    it.tw = tween(0);
    it.drawn = NaN;
    if (i) {
      it.foot = rrect(it.x - h, it.y - h, it.x + h, it.y + h, 1.8, 4);
      it.cap = rrect(it.x - t, it.y - t, it.x + t, it.y + t, 1.3, 4);
      it.inner = rrect(it.x - t + 0.8, it.y - t + 0.8, it.x + t - 0.8, it.y + t - 0.8, 0.6, 4);
    } else {
      it.ring = rrect(nx - NR, ny - NR, nx + NR, ny + NR, NR, 5);
      it.inner = rrect(nx - NR + 0.9, ny - NR + 0.9, nx + NR - 0.9, ny + NR - 0.9, NR - 0.9, 5);
      it.notch = flatDot(g, C, 0.85, "dot m");
    }
  });
  function drawItem(it, s, ang) {
    const z1 = it.top - s;
    if (it.notch) {
      put(it.el, prism(P, front, it.ring, it.inner, KH, z1));
      place(it.notch, P(nx + 0.62 * NR * Math.cos(ang), ny + 0.62 * NR * Math.sin(ang), z1));
    } else {
      put(it.el, { sil: poly(hull(ringAt(P, it.foot, KH).concat(ringAt(P, it.cap, z1)))), crease: open(ringAt(P, run(it.inner, front), z1)) });
    }
  }
  const knob = spring(clamp(value, 0, 100));
  let typed = count(value), last = 0, act = -1, angDrawn = NaN;
  cells.forEach((c, i) => {
    c.tw = tween(i < typed ? 1 : 0);
  });
  const B = register(stage, (dt, now) => {
    let moving = stepS(knob, dt), head = -1;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      c.now = tval(c.tw, now);
      if (!tdone(c.tw, now)) moving = true;
      if (c.now >= 0.25) head = i;
    }
    cells.forEach((c, i) => {
      const cls = c.now < 0.25 ? "dot off" : i === head && act < 0 ? "dot" : "dot m";
      if (cls !== c.cls) {
        c.cls = cls;
        c.el.setAttribute("class", cls);
      }
      if (c.now !== c.v) {
        c.v = c.now;
        c.el.setAttribute("r", lerp(R0, R1, clamp(c.now, 0, 1)).toFixed(2));
      }
    });
    const ang = Math.PI / 4 + clamp(knob.x, 0, 100) / 100 * 1.5 * Math.PI;
    items.forEach((it) => {
      const s = tval(it.tw, now);
      if (!tdone(it.tw, now)) moving = true;
      if (s !== it.drawn || it.notch && ang !== angDrawn) {
        it.drawn = s;
        drawItem(it, s, ang);
      }
    });
    angDrawn = ang;
    const ncls = head < 0 && act < 0 ? "dot" : "dot m";
    if (items[0].notch.getAttribute("class") !== ncls) items[0].notch.setAttribute("class", ncls);
    return moving;
  });
  bag.add(B.unregister);
  function progress(v) {
    const now = performance.now(), n = count(v);
    knob.t = clamp(v, 0, 100);
    if (n > typed) {
      let at = Math.max(now, last);
      for (let i = typed; i < n; i++) {
        at += STEP;
        tset(cells[i].tw, 1, now, at - now);
      }
      last = at;
    } else if (n < typed) {
      for (let i = typed - 1; i >= n; i--) tset(cells[i].tw, 0, now, (typed - 1 - i) * STEP);
      last = now;
    }
    typed = n;
    B.wake();
  }
  function hit([sx, sy]) {
    for (let i = items.length - 1; i > 0; i--) {
      const it = items[i], [x2, y2] = unproj(C, sx, sy, it.top);
      if (Math.abs(x2 - it.x) <= h + 0.6 && Math.abs(y2 - it.y) <= h + 0.6) return i;
    }
    const [x, y] = unproj(C, sx, sy, items[0].top);
    return Math.hypot(x - nx, y - ny) <= NR + 0.8 ? 0 : -1;
  }
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = items[a >= 0 ? a : act];
    act = a;
    items.forEach((it, i) => {
      const d = Math.hypot(it.x - from.x, it.y - from.y) / PITCH;
      const s = a < 0 ? 0 : i === a ? it.press : clamp(1.8 / d, 0.6, 1.8);
      tset(it.tw, s, now, d * 45);
      it.el.sil.classList.toggle("hi", i === a);
    });
    read.textContent = a < 0 ? "rest" : items[a].n;
    B.wake();
  }
  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());
  return { set: progress, destroy: bag.dispose };
}
export const boot = {
  name: "boot",
  means: "A small computer boots: its screen types line by line as progress rises, and the keypad's keys sink under the pointer.",
  rules: [1, 2, 4, 8],
  range: [0, 50, 100],
  tour: [[238, 227], [285, 227], [235, 201], null],
  mount
};
