import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const PORT = process.env.PORT || 5310;
const URL = process.env.URL || `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || "";
const TIER = process.env.TIER || "";
const ONLY = process.env.ONLY || "";
const LOADER_TIMEOUT_MS = 45_000;

const SECTIONS = [
  "Hero",
  "About",
  "Projects",
  "Experience",
  "Play",
  "Honours",
  "Recents",
  "Contact",
];

const SECTION_SEL = {
  Hero: ".portfolio-section--hero",
  About: ".portfolio-about",
  Projects: ".portfolio-mac",
  Experience: ".portfolio-work",
  Play: ".other-pin-wrap",
  Honours: ".portfolio-bp",
  Recents: ".portfolio-photos",
  Contact: ".keypad-section",
};

let failures = 0;
let passes = 0;
function check(cond, msg) {
  if (cond) {
    passes++;
    console.log(`  ok   ${msg}`);
  } else {
    failures++;
    console.log(`  FAIL ${msg}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(page, fn, { timeout = 10_000, step = 100, arg } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(step);
  }
  return false;
}

async function waitFrames(page, n, timeout = 5000) {
  await page.evaluate(
    ({ n, timeout }) =>
      new Promise((resolve) => {
        let k = 0;
        const t = setTimeout(resolve, timeout);
        const f = () => (++k >= n ? (clearTimeout(t), resolve()) : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    { n, timeout },
  );
}

async function scrollTo(page, y) {
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  await sleep(600);
}

async function scrollToSelector(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el) window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top);
  }, selector);
  await sleep(900);
}

async function settleScroll(page, { timeout = 6000 } = {}) {
  const t0 = Date.now();
  let last = -1;
  while (Date.now() - t0 < timeout) {
    const y = await page.evaluate(() => window.scrollY);
    if (y === last) return;
    last = y;
    await sleep(400);
  }
}

function dialStateInPage() {
  const label = (document.querySelector(".snc-dial-label")?.textContent || "").trim();
  const aria = document.querySelector(".snc-dial")?.getAttribute("aria-label") || "";
  const m = /Current:\s*\d+\s+(.+)$/.exec(aria);
  return { label, aria: m ? m[1].trim() : "" };
}

const DOODLE = { id: 1, art: "3".repeat(48 * 36), text: "hi", tx: 0.5, ty: 0.5, tc: 0, ts: 2, name: "Ada", at: 1_760_000_000_000 };
const wallPage = (url) => {
  const before = Number(new globalThis.URL(url).searchParams.get("before")) || 101;
  return Array.from({ length: Math.min(40, before - 1) }, (_, i) => ({ ...DOODLE, id: before - 1 - i }));
};
async function stubWall(context, posts = []) {
  await context.route(/\/api\/wall(\/all)?(\?|$)/, (route) => {
    const req = route.request();
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
    if (req.method() === "POST") posts.push(JSON.parse(req.postData()));
    return route.fulfill({ status: req.method() === "POST" ? 201 : 200, headers, json: { notes: wallPage(req.url()), note: { ...DOODLE, id: 101 } } });
  });
  return posts;
}

async function checkWall(page, posts) {
  const paper = page.locator(".wall-paper canvas");
  await page.locator(".wall-add").evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 90));
  await settleScroll(page);
  const board = () => page.evaluate(() => {
    const { drawn, loaded, at } = document.querySelector(".wall-view").dataset;
    return { drawn: +drawn, loaded: +loaded, at: at.split(",").map(Number), y: window.scrollY };
  });
  await waitFor(page, () => +document.querySelector(".wall-view").dataset.drawn >= 12, { timeout: 5000 });
  const first = await board();
  check(first.drawn >= 12 && !(await paper.count()), `doodle: the board comes first, with the approved doodles on it (${first.drawn})`);
  const v = await page.locator(".wall-view").boundingBox();
  await page.mouse.move(v.x + v.width * 0.7, v.y + v.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(v.x + v.width * 0.3, v.y + v.height * 0.3, { steps: 6 });
  await page.mouse.up();
  await sleep(300);
  const dragged = await board();
  check(dragged.at[0] > 0.5 && dragged.at[1] > 0.5 && dragged.y === first.y, `doodle: a drag moves the board both ways and not the page (${dragged.at})`);
  await page.click('.wall-steps [aria-label="Zoom out"]');
  await page.locator(".wall-view").focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await waitFor(page, () => +document.querySelector(".wall-view").dataset.loaded === 100, { timeout: 8000 });
  await waitFor(page, (x) => parseFloat(document.querySelector(".wall-view").dataset.at) > x + 19.9, { timeout: 8000, arg: dragged.at[0] });
  const far = await board();
  check(far.loaded === 100 && far.drawn >= 30 && far.at[0] > dragged.at[0] + 19.9, `doodle: every page loads and the board is still full far out (${JSON.stringify(far)})`);
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.click(".wall-add");
  await sleep(400);
  const b = await paper.boundingBox();
  await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.9, b.y + b.height * 0.2);
  await page.mouse.up();
  await page.fill('.wall-input[placeholder="Text"]', "hello");
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.7);
  await page.click(".wall-over .wall-post");
  await waitFor(page, () => document.querySelector(".wall-said")?.textContent.startsWith("Sent") && !document.querySelector(".wall-over.is-open"));
  const p = posts[0];
  const row = p?.art.slice(7 * 48, 8 * 48) ?? "";
  check(posts.length === 1 && p.art.length === 1728 && /0{38}/.test(row), `doodle: one drag draws one unbroken line (${row.replace(/\./g, "").length} cells)`);
  check(p?.text === "hello" && Math.abs(p.ty - 0.7) < 0.03, `doodle: the text goes where it is placed (${p?.ty?.toFixed(2)})`);
  await waitFor(page, () => +document.querySelector(".wall-view").dataset.loaded === 101 && document.querySelector(".wall-view").dataset.at === "0.00,0.00", { timeout: 5000 });
  const end = await page.evaluate(() => ({
    loaded: +document.querySelector(".wall-view").dataset.loaded,
    at: document.querySelector(".wall-view").dataset.at,
    inert: document.getElementById("root").inert,
    tall: document.documentElement.scrollHeight,
  }));
  check(end.loaded === 101 && end.at === "0.00,0.00" && !end.inert && end.tall === tall, `doodle: yours lands on the board and the page is usable again (${JSON.stringify(end)})`);
}

async function runScenario(browser, name, { viewport, query }) {
  console.log(`\n== ${name} (${viewport.width}x${viewport.height}) ==`);
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const posts = await stubWall(context);
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  page.on("pageerror", (e) => pageErrors.push((e.stack || e.message).split("\n").slice(0, 4).join(" <- ")));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    consoleErrors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
  let staleMacGlb = 0;
  page.on("request", (r) => {
    if (new globalThis.URL(r.url()).pathname.endsWith("/mac.glb")) staleMacGlb++;
  });
  await page.addInitScript(() => {
    window.__events = window.rumEvents = [];
  });

  const url = query ? `${URL}?${query}` : URL;
  const t0 = Date.now();
  await page.goto(url, { waitUntil: "domcontentloaded" });

  const lifted = await waitFor(
    page,
    () => !document.documentElement.classList.contains("loading-active"),
    { timeout: LOADER_TIMEOUT_MS },
  );
  check(lifted, `loader lifted (${Date.now() - t0}ms)`);
  await sleep(1500);
  const outline = await page.evaluate(() => ({
    boot: !!document.getElementById("boot-screen"),
    seo: !!document.getElementById("seo-fallback"),
    mains: document.querySelectorAll("main").length,
    h1s: document.querySelectorAll("h1").length,
    tier: document.documentElement.getAttribute("data-tier"),
    canvases: document.querySelectorAll("canvas").length,
  }));
  check(!outline.boot, "static #boot-screen removed");
  check(!outline.seo, "#seo-fallback removed after mount");
  check(outline.mains === 1, `exactly one <main> (${outline.mains})`);
  check(outline.h1s === 1, `exactly one <h1> (${outline.h1s})`);
  console.log(`  info tier=${outline.tier} canvases=${outline.canvases}`);
  if (TIER) check(outline.tier === TIER, `tier forced to ${TIER}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-00-hero.png` });

  const sectionEls = await page.evaluate((sel) =>
    Object.fromEntries(
      Object.entries(sel).map(([k, s]) => [k, !!document.querySelector(s)]),
    ), SECTION_SEL);
  for (const s of SECTIONS) check(sectionEls[s], `section element: ${s}`);

  const seen = new Set();
  const docH = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = viewport.height;
  const vw = viewport.width;
  let shot = 1;
  for (let y = 0; y <= docH; y += Math.round(vh * 0.6)) {
    await scrollTo(page, y);
    const st = await page.evaluate(dialStateInPage);
    seen.add(st.label);
    seen.add(st.aria);
    if (SHOTS && y % Math.round(vh * 1.8) < Math.round(vh * 0.6)) {
      await page.screenshot({
        path: `${SHOTS}/${name}-${String(shot++).padStart(2, "0")}-y${y}.png`,
      });
    }
  }
  for (const s of SECTIONS.slice(1)) {
    if (seen.has(s)) continue;
    const y = await page.evaluate(({ sel, vhh }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const box = el.closest(".pin-spacer") || el;
      return Math.round(box.getBoundingClientRect().top + window.scrollY - vhh * 0.45 + vhh * 0.25);
    }, { sel: SECTION_SEL[s], vhh: vh });
    if (y == null) continue;
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    const want = JSON.stringify(s);
    if (await waitFor(page, new Function(`const st = (${dialStateInPage})(); return st.label === ${want} || st.aria === ${want};`), { timeout: 15_000 })) {
      seen.add(s);
      console.log(`  info dial reached ${s} on the targeted pass (y=${y})`);
    }
  }
  for (const s of SECTIONS.slice(1)) check(seen.has(s), `dial reached: ${s}`);

  const spacers = await page.evaluate(() => document.querySelectorAll(".pin-spacer").length);
  check(spacers === 0, `no GSAP pin-spacers on the page (${spacers})`);
  const aboutTop = await page.evaluate(() => {
    const el = document.querySelector(".portfolio-about");
    return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null;
  });
  const aboutAt = async (y) => {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await settleScroll(page);
    await waitFrames(page, 2);
    return page.evaluate(() => ({
      y: Math.round(window.scrollY),
      top: document.querySelector(".portfolio-about .about-stage")?.getBoundingClientRect().top ?? null,
    }));
  };
  const a0 = aboutTop == null ? null : await aboutAt(aboutTop);
  const a1 = aboutTop == null ? null : await aboutAt(aboutTop + Math.round(vh * 0.5));
  check(
    !!a0 && !!a1 && a0.top != null && a1.top != null && a1.y - a0.y >= vh * 0.4 && Math.abs(a1.top - a0.top) <= 1,
    `About holds still under the Projects sheet (${a0 && a1 ? `y ${a0.y} -> ${a1.y}: top ${a0.top?.toFixed(1)} -> ${a1.top?.toFixed(1)}` : "no About"})`,
  );

  const macJumped = await page.evaluate(async () => {
    const j = window.__scroll?.jumpToSection;
    if (!j) return false;
    await j("Projects", { immediate: true });
    return true;
  });
  if (macJumped) {
    await sleep(300);
    console.log(`  info Projects landing via jumpToSection: y=${await page.evaluate(() => Math.round(window.scrollY))}`);
  } else await scrollToSelector(page, ".portfolio-mac");
  await waitFor(page, () => !!document.querySelector(".portfolio-mac canvas"), { timeout: 10_000 });
  const macIn = await page.evaluate(() => ({
    canvas: !!document.querySelector(".portfolio-mac canvas"),
  }));
  check(macIn.canvas, "Projects canvas mounted in view");
  await scrollToSelector(page, ".other-pin-wrap");
  check(
    await waitFor(page, () => !!document.querySelector(".other-pin-wrap canvas"), { timeout: 10_000 }),
    "Play canvas mounted in view",
  );
  await scrollToSelector(page, ".keypad-section");
  check(
    await waitFor(page, () => !!document.querySelector(".keypad-section canvas"), { timeout: 10_000 }),
    "Contact keypad canvas mounted in view",
  );

  await scrollToSelector(page, ".portfolio-bp");
  for (let step = 0; step < 6; step++) {
    await page.evaluate((dy) => window.scrollBy(0, dy), Math.round(vh * 0.45));
    await sleep(350);
    await waitFrames(page, 2);
  }
  await waitFor(page, () => {
    const all = [...document.querySelectorAll(".portfolio-bp .bp-tile")];
    return all.length === 0 || all.every((t) => t.classList.contains("is-revealed"));
  }, { timeout: 8000 });
  {
    await scrollToSelector(page, ".portfolio-bp");
    const podium = await waitFor(page, () => !!document.querySelector(".bp-podium-canvas"), { timeout: 10_000 });
    check(podium, "Honours podium canvas mounted");
    const carded = await waitFor(
      page,
      () => !document.querySelector(".bp-podium-card")?.classList.contains("is-hidden") &&
        (document.querySelector(".bp-podium-title")?.textContent || "").length > 0,
      { timeout: 15_000, step: 300 },
    );
    check(carded, "Honours podium shows the headline card after its entrance");
    if (carded) {
      const before = await page.evaluate(() => document.querySelector(".bp-podium-title")?.textContent);
      await page.focus(".bp-podium-canvas");
      await page.keyboard.press("ArrowRight");
      await page.evaluate((b) => { window.__bpBefore = b; }, before);
      const stepped = await waitFor(page, () => document.querySelector(".bp-podium-title")?.textContent !== window.__bpBefore, { timeout: 3000 });
      check(stepped, "Honours podium: arrow key steps to the next honour");
      await page.evaluate(() => document.activeElement?.blur());
    }
    const srItems = await page.evaluate(() => document.querySelectorAll(".portfolio-bp ul.sr-only li").length);
    check(srItems === 12, `Honours list kept for screen readers (${srItems}/12)`);
  }

  {
    const top = await page.evaluate(() => {
      const el = document.querySelector(".portfolio-photos");
      return el ? el.getBoundingClientRect().top + window.scrollY : -1;
    });
    check(top >= 0, "Recents section present");
    await scrollTo(page, top + Math.round(vh * 0.6));
    await settleScroll(page);
    const mounted = await waitFor(page, () => !!document.querySelector(".portfolio-photos .recents-plane canvas"), { timeout: 10_000 });
    check(mounted, "Recents plane canvas mounted in view");
    const drawn = await waitFor(page, () => {
      const c = document.querySelector(".recents-plane canvas");
      if (!c || !c.width) return false;
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4 * 211) if (Math.abs(d[i] - 238) + Math.abs(d[i + 1] - 240) + Math.abs(d[i + 2] - 243) > 40) n++;
      return n > 200;
    }, { timeout: 15_000, step: 300 });
    check(drawn, "Recents plane draws photos");
    const pts = [];
    for (const fy of [0.5, 0.62, 0.42, 0.72]) for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) pts.push([Math.round(vw * fx), Math.round(vh * fy)]);
    let opened = false;
    for (const [x, y] of pts) {
      await page.mouse.move(x, y);
      await sleep(200);
      if (!(await page.evaluate(() => document.body.style.cursor === "pointer"))) continue;
      await page.mouse.click(x, y);
      opened = await waitFor(page, () => document.querySelector(".recents-focus")?.classList.contains("is-open") === true, { timeout: 1500 });
      if (opened) break;
    }
    check(opened, "Recents photo opens the focus view");
    if (opened) {
      const locked = await page.evaluate(() => document.documentElement.style.overflow === "hidden");
      check(locked, "Recents focus view locks scroll");
      await page.keyboard.press("Escape");
      const closed = await waitFor(page, () =>
        !document.querySelector(".recents-focus")?.classList.contains("is-open") &&
        document.documentElement.style.overflow !== "hidden", { timeout: 3000 });
      check(closed, "Recents focus view closes (Escape) and unlocks scroll");
    }
    const y0 = await page.evaluate(() => window.scrollY);
    await page.mouse.move(Math.round(vw / 2), Math.round(vh / 2));
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 300); await sleep(120); }
    await settleScroll(page);
    const y1 = await page.evaluate(() => window.scrollY);
    check(y1 > y0 + 100, `page scrolls over the Recents plane (+${Math.round(y1 - y0)}px)`);

    const hold = await page.evaluate(() => {
      const st = window.__scroll?.ScrollTrigger?.getById("photos-pin");
      return st ? st.end - st.start : null;
    });
    const relY = Math.round(top + (hold ?? vh * 0.8) + vh * 0.15);
    await scrollTo(page, relY);
    await settleScroll(page);
    const clean = await waitFor(page, () => {
      const s = document.querySelector(".portfolio-photos .photos-stage");
      if (!s) return false;
      const t = s.style.translate;
      const sec = s.closest(".portfolio-photos").getBoundingClientRect();
      return (t === "" || t === "none" || t === "0px") && Math.abs(s.getBoundingClientRect().bottom - sec.bottom) <= 2;
    }, { timeout: 4000 });
    const rel = await page.evaluate(() => {
      const s = document.querySelector(".portfolio-photos .photos-stage");
      if (!s) return null;
      const sec = s.closest(".portfolio-photos").getBoundingClientRect();
      return { t: s.style.translate, top: Math.round(s.getBoundingClientRect().top), gap: Math.round(sec.bottom - s.getBoundingClientRect().bottom), y: Math.round(window.scrollY) };
    });
    check(
      clean && rel && rel.y >= relY - 2,
      `Recents release leaves no strip (hold ${hold == null ? "?" : Math.round(hold)}px, y ${rel?.y}/${relY}, stage top ${rel?.top}, gap ${rel?.gap}px, translate '${rel?.t ?? ""}')`,
    );
  }

  await scrollToSelector(page, ".portfolio-work");
  {
    const roles = await page.evaluate(() => {
      const btns = [...document.querySelectorAll(".portfolio-work button[aria-expanded]")];
      return {
        n: btns.length,
        open: btns.filter((b) => b.getAttribute("aria-expanded") === "true").length,
        multi: !!document.querySelector(".portfolio-work.is-multi"),
        id: btns[0]?.getAttribute("aria-controls") || null,
      };
    });
    check(roles.n > 0 && roles.open === roles.n && roles.multi, `work roles all open on desktop (${roles.open}/${roles.n}${roles.multi ? "" : ", not multi"})`);
    let cycled = false;
    let expandsBefore = 0;
    let expandsAfter = 0;
    if (roles.id) {
      const sel = `.portfolio-work [aria-controls="${roles.id}"]`;
      const state = (want) => new Function(`return document.querySelector(${JSON.stringify(sel)})?.getAttribute("aria-expanded") === ${JSON.stringify(want)};`);
      await page.evaluate((s) => document.querySelector(s)?.click(), sel);
      const collapsed = await waitFor(page, state("false"), { timeout: 3000 });
      if (collapsed) {
        await waitFrames(page, 2);
        expandsBefore = await page.evaluate(() => (window.__events || []).filter((e) => e[0] === "work_expand").length);
        await page.evaluate((s) => document.querySelector(s)?.click(), sel);
        cycled = await waitFor(page, state("true"), { timeout: 3000 });
        expandsAfter = await page.evaluate(() => (window.__events || []).filter((e) => e[0] === "work_expand").length);
      }
    }
    check(cycled && expandsAfter > expandsBefore, `work role collapses then re-expands on click (work_expand ${expandsBefore} -> ${expandsAfter})`);
  }

  await scrollToSelector(page, ".portfolio-mac");
  await sleep(800);
  {
    const openBtn = page.getByRole("button", { name: /Open .* detail/ }).first();
    const hasOpen = (await openBtn.count()) > 0;
    check(hasOpen, "project 'Open … detail' control present");
    if (hasOpen) {
      await openBtn.evaluate((b) => b.click());
      const opened = await waitFor(
        page,
        () => (window.__events || []).some((e) => e[0] === "project_open"),
        { timeout: 4000 },
      );
      check(opened, "project detail opens");
      const marked = await waitFor(page, () => !!document.querySelector(".mac-col.is-detail-open"), { timeout: 4000 });
      check(marked, "project column marked is-detail-open");
      const closeBtn = page.getByRole("button", { name: "Close project" }).first();
      if ((await closeBtn.count()) > 0) await closeBtn.evaluate((b) => b.click());
      else await page.keyboard.press("Escape");
      const closed = await waitFor(
        page,
        () => !document.querySelector(".mac-col.is-detail-open"),
        { timeout: 4000 },
      );
      check(closed, "project detail closes");

      const fw = page.getByRole("button", { name: "Open Firewatch detail" }).first();
      if ((await fw.count()) > 0) {
        await fw.evaluate((b) => b.click());
        await waitFor(page, () => !!document.querySelector(".mac-col.is-detail-open"), { timeout: 4000 });
        const layer = await waitFor(page, () => !!document.querySelector(".crt-project"), { timeout: 8000 });
        check(layer, "project files open on the Mac screen");
        if (layer) {
          const heading = () => page.evaluate(() => document.querySelector(".crt-page h3")?.textContent ?? "");
          const nFiles = await page.locator(".crt-files button").count();
          check(nFiles === 5, `Firewatch lists its files (${nFiles})`);
          await page.locator(".crt-files button").nth(1).evaluate((b) => b.click());
          const h1 = await heading();
          await page.keyboard.press("ArrowRight");
          const h2 = await heading();
          check(h1 === "Dropping the helmet camera" && h2 !== h1, `files switch by click and arrow key (${h1} -> ${h2})`);
          const spill = await page.evaluate(() => {
            const p = document.querySelector(".crt-page");
            return p ? p.scrollHeight - p.clientHeight : 999;
          });
          check(spill <= 1, `project file fits the screen (${spill}px over)`);
        }
        const watch = page.getByRole("button", { name: "Watch the Firewatch demo" }).first();
        check((await watch.count()) > 0, "project detail offers Watch demo");
        if ((await watch.count()) > 0) {
          await watch.evaluate((b) => b.click());
          const up = await waitFor(page, () => !!document.querySelector('.theater[role="dialog"] video'), { timeout: 3000 });
          check(up, "theater opens with a video");
          await page.keyboard.press("Escape");
          const down = await waitFor(page, () => !document.querySelector(".theater"), { timeout: 3000 });
          const still = await page.evaluate(() => !!document.querySelector(".mac-col.is-detail-open"));
          check(down && still, "Escape closes the theater, not the project");
        }
        await page.keyboard.press("Escape");
        await waitFor(page, () => !document.querySelector(".mac-col.is-detail-open"), { timeout: 4000 });
      } else check(false, "Firewatch project present");
    }
  }

  await scrollToSelector(page, ".portfolio-work");
  await page.keyboard.press("m");
  const menuOpen = await waitFor(
    page,
    () => document.querySelector('.navx-spill-root[data-open="true"]') != null,
    { timeout: 6000 },
  );
  check(menuOpen, "nav menu opens");
  if (menuOpen) {
    await waitFor(
      page,
      new Function(`return document.querySelectorAll(".navx-spill-label").length >= ${SECTIONS.length};`),
      { timeout: 20_000 },
    );
    await sleep(300);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-98-menu.png` });
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll(".navx-spill-label")].map((e) => e.textContent.trim()),
    );
    check(
      SECTIONS.every((s) => labels.includes(s)),
      `menu lists all sections (${labels.join(", ")})`,
    );
    await page
      .locator(".navx-spill-root .navx-spill-label", { hasText: "Contact" })
      .first()
      .evaluate((b) => b.click(), undefined, { timeout: 5000 })
      .catch(() => {});
    const jumped = await waitFor(page, () => {
      const closed = document.querySelector(".navx-spill-root") == null;
      const label = (document.querySelector(".snc-dial-label")?.textContent || "").trim();
      const unlocked = document.documentElement.style.overflow !== "hidden";
      return closed && unlocked && label === "Contact";
    }, { timeout: 15_000 });
    if (!jumped) {
      console.log(`  info menu jump state: ${JSON.stringify(await page.evaluate(() => ({
        y: Math.round(window.scrollY),
        menuMounted: document.querySelector(".navx-spill-root") != null,
        label: (document.querySelector(".snc-dial-label")?.textContent || "").trim(),
        overflow: document.documentElement.style.overflow,
      })))}`);
    }
    check(jumped, "menu jump lands on Contact, closes, and unlocks scroll");
  }

  await settleScroll(page);
  const jtt = page.getByRole("button", { name: "Jump to top" }).first();
  if ((await jtt.count()) > 0) {
    await jtt.evaluate((b) => b.click());
    const atTop = await waitFor(page, () => window.scrollY < 5, { timeout: 8000 });
    check(atTop, "jump-to-top returns to y=0");
  } else {
    check(false, "jump-to-top control present");
  }

  {
    await settleScroll(page);
    const layerState = () => page.evaluate(() => {
      const el = document.getElementById("seam-layer");
      return el ? { vis: getComputedStyle(el).visibility, kids: el.childElementCount } : null;
    });
    const atTop = await layerState();
    await scrollTo(page, await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight));
    await settleScroll(page);
    await waitFrames(page, 2);
    await sleep(600);
    const atEnd = await layerState();
    const idle = (s) => s && s.vis === "hidden" && s.kids === 0;
    check(
      idle(atTop) && idle(atEnd),
      `seam overlay idle at rest (top ${JSON.stringify(atTop)}, end ${JSON.stringify(atEnd)})`,
    );
    const end = await page.evaluate(() => {
      const hold = document.querySelector(".keypad-section .keypad-hold")?.getBoundingClientRect();
      const foot = document.querySelector(".portfolio-footer")?.getBoundingClientRect();
      const rows = [...document.querySelectorAll(".portfolio-footer [data-print-row]")];
      return {
        y: Math.round(window.scrollY),
        holdTop: hold ? hold.top : null,
        footTop: foot ? Math.round(foot.top) : null,
        rows: rows.length,
        printed: rows.filter((r) => r.classList.contains("is-printed")).length,
      };
    });
    check(
      end.holdTop != null && Math.abs(end.holdTop) <= 1 && end.footTop != null && end.footTop > 0,
      `keypad stays in view under the footer (y ${end.y}: keypad top ${end.holdTop?.toFixed(1)}, footer top ${end.footTop})`,
    );
    check(end.rows > 0 && end.printed === end.rows, `footer rows printed at page end (${end.printed}/${end.rows})`);
  }

  const imgs = await page.evaluate(() =>
    [...document.images].map((i) => ({ src: i.currentSrc || i.src, ok: i.complete && i.naturalWidth > 0 })),
  );
  const brokenImgs = imgs.filter((i) => !i.ok && i.src && !i.src.startsWith("data:"));
  check(brokenImgs.length === 0, `all ${imgs.length} <img> loaded${brokenImgs.length ? ": " + brokenImgs.map((i) => i.src).join(", ") : ""}`);
  for (const path of ["resume/Daniel_Tan_Resume.pdf", "photos/manifest.json", "signature.json", "site.webmanifest", "sitemap.xml", "robots.txt"]) {
    const r = await page.request.get(new globalThis.URL(path, URL).toString());
    const html = (r.headers()["content-type"] || "").includes("text/html");
    check(r.ok() && !html, `asset 200: /${path}`);
  }
  const manifest = await (await page.request.get(new globalThis.URL("photos/manifest.json", URL).toString())).json();
  let photoFails = 0;
  for (const p of manifest) {
    const r = await page.request.head(new globalThis.URL(p.src, URL).toString());
    const html = (r.headers()["content-type"] || "").includes("text/html");
    if (!r.ok() || html) photoFails++;
  }
  check(photoFails === 0, `all ${manifest.length} manifest photos resolve`);
  check(staleMacGlb === 0, `no request for the old unhashed /mac.glb (${staleMacGlb})`);

  await checkWall(page, posts);

  const events = await page.evaluate(() => (window.__events || []).map((e) => e[0]));
  for (const ev of ["section_view", "nav_open", "nav_jump", "work_expand", "jump_to_top", "doodle_post"]) {
    check(events.includes(ev), `analytics event fired: ${ev}`);
  }

  check(pageErrors.length === 0, `no page errors${pageErrors.length ? ": " + pageErrors.join(" | ") : ""}`);
  const realConsoleErrors = consoleErrors.filter((t) => !/GL Driver Message|WebGL-/.test(t));
  check(realConsoleErrors.length === 0, `no console errors${realConsoleErrors.length ? ": " + realConsoleErrors.slice(0, 5).join(" | ") : ""}`);
  check(failedRequests.length === 0, `no failed requests${failedRequests.length ? ": " + failedRequests.join(", ") : ""}`);

  await context.close();
}

const PHONE_SECTIONS = ["Hero", "About", "Projects", "Experience", "Some interests", "The trophy wall", "Recents", "Contact"];
async function runPhoneScenario(browser, name, { viewport, query }) {
  console.log(`\n== ${name} (${viewport.width}x${viewport.height}, phone site) ==`);
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const posts = await stubWall(context);
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  page.on("pageerror", (e) => pageErrors.push((e.stack || e.message).split("\n").slice(0, 4).join(" <- ")));
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("response", (r) => r.status() >= 400 && failedRequests.push(`${r.status()} ${r.url()}`));
  let macGlbPath = "";
  let staleMacGlb = 0;
  page.on("request", (r) => {
    const p = new globalThis.URL(r.url()).pathname;
    if (/\/assets\/mac-[\w-]+\.glb$/.test(p)) macGlbPath = p.slice(1);
    if (p.endsWith("/mac.glb")) staleMacGlb++;
  });
  await page.addInitScript(() => {
    window.__events = window.rumEvents = [];
  });
  const t0 = Date.now();
  await page.goto(query ? `${URL}?${query}` : URL, { waitUntil: "domcontentloaded" });

  const lifted = await waitFor(page, () => !document.documentElement.classList.contains("loading-active"), { timeout: LOADER_TIMEOUT_MS });
  check(lifted, `loader lifted (${Date.now() - t0}ms)`);
  await sleep(1500);
  const outline = await page.evaluate(() => ({
    boot: !!document.getElementById("boot-screen"),
    seo: !!document.getElementById("seo-fallback"),
    mains: document.querySelectorAll("main").length,
    h1s: document.querySelectorAll("h1").length,
    phone: !!document.querySelector(".ph-site"),
    desktop: !!document.querySelector(".portfolio-mac, .portfolio-about, .snc-dial"),
    stage: !!document.querySelector("canvas.ph-stage"),
    wins: document.querySelectorAll(".ph-win[data-shot]").length,
    gl: document.querySelectorAll(".ph-win[data-shot] canvas.ph-gl").length,
    probe: !!window.__phStage,
  }));
  check(!outline.boot, "static #boot-screen removed");
  check(!outline.seo, "#seo-fallback removed after mount");
  check(outline.mains === 1, `exactly one <main> (${outline.mains})`);
  check(outline.h1s === 1, `exactly one <h1> (${outline.h1s})`);
  check(outline.phone && !outline.desktop, "phone site mounted, desktop sections not");
  check(!outline.stage, "no fixed canvas.ph-stage (each window draws its own)");
  check(outline.wins >= 5 && outline.gl === outline.wins, `every stage window holds one canvas.ph-gl (${outline.gl}/${outline.wins})`);
  check(outline.probe, "window.__phStage probe present");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-00-hero.png` });

  const heads = await page.evaluate(() =>
    [...document.querySelectorAll(".ph-site > .ph-sec")].map((s) => ({
      id: s.id,
      title: s.querySelector(".ph-head h2")?.textContent?.trim() ?? null,
      num: s.querySelector(".ph-head .ph-num")?.textContent?.trim() ?? null,
    })),
  );
  check(heads.length === 8, `8 phone sections (${heads.length})`);
  PHONE_SECTIONS.slice(1).forEach((t, i) =>
    check(heads[i + 1]?.title === t && heads[i + 1]?.num === `0${i + 1}`, `section 0${i + 1} header: ${t}`),
  );
  const gone = await page.evaluate(() => ({
    transit: document.querySelectorAll(".ph-transit").length,
    ilist: document.querySelectorAll(".ph-ilist").length,
    hcard: document.querySelectorAll(".ph-hcard").length,
    ticks: document.querySelectorAll(".ph-ticks").length,
    hlist: document.querySelectorAll(".ph-hlist li").length,
    podium: document.querySelectorAll(".ph-podium .ph-sr li").length,
  }));
  for (const k of ["transit", "ilist", "hcard", "ticks"]) check(gone[k] === 0, `no .ph-${k} in the DOM (${gone[k]})`);
  check(gone.hlist === 9, `.ph-hlist lists the 9 non-podium honours (${gone.hlist})`);
  check(gone.podium === 3, `.ph-podium .ph-sr lists the podium's 3 honours (${gone.podium})`);

  const seen = [];
  const docH = await page.evaluate(() => document.documentElement.scrollHeight);
  const frames0 = await page.evaluate(() => window.__phStage?.frames ?? 0);
  const glDrawn = new Set();
  const stations = new Set();
  let shot = 1;
  for (let y = 0; y <= docH; y += Math.round(viewport.height * 0.6)) {
    await scrollTo(page, y);
    const k = await page.evaluate(() => document.querySelector(".ph-dock-keys a.ph-on")?.textContent ?? null);
    if (k && seen[seen.length - 1] !== k) seen.push(k);
    const st = await page.evaluate(() => ({
      gl: [...document.querySelectorAll(".ph-win[data-shot]")]
        .filter((w) => {
          const r = w.getBoundingClientRect();
          const c = w.querySelector("canvas.ph-gl");
          return r.bottom > 0 && r.top < innerHeight && c && c.width > 0 && c.height > 0;
        })
        .map((w) => w.dataset.shot),
      drawn: window.__phStage?.drawn ?? [],
    }));
    st.gl.forEach((s) => glDrawn.add(s));
    st.drawn.forEach((s) => stations.add(s));
    if (SHOTS && y % (viewport.height * 3) < viewport.height * 0.6) await page.screenshot({ path: `${SHOTS}/${name}-${String(shot++).padStart(2, "0")}.png` });
  }
  check(seen.join(",") === "00,01,02,03,04,05,06,07", `dock visits every section in order (${seen.join(",")})`);
  const allShots = await page.evaluate(() => [...document.querySelectorAll(".ph-win[data-shot]")].map((w) => w.dataset.shot));
  const undrawn = allShots.filter((s) => !glDrawn.has(s));
  check(undrawn.length === 0, `every window drew into its .ph-gl canvas when scrolled to (${glDrawn.size}/${allShots.length}${undrawn.length ? "; missing " + undrawn.join(",") : ""})`);
  const frames1 = await page.evaluate(() => window.__phStage?.frames ?? 0);
  check(frames1 > frames0, `__phStage reports draws while scrolling (${frames0} -> ${frames1})`);
  const wantSt = ["room", "mac", "props", "podium", "keypad"].filter((s) => !stations.has(s));
  check(wantSt.length === 0, `__phStage drew every station (${[...stations].join(",")})`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 0, `no horizontal overflow (${overflow}px)`);

  await page.click('.ph-dock-keys a[href="#s05"]');
  await settleScroll(page);
  const jump = await page.evaluate(() => ({
    top: Math.round(document.querySelector("#s05 > .ph-head").getBoundingClientRect().top),
    on: document.querySelector(".ph-dock-keys a.ph-on")?.textContent,
  }));
  check(Math.abs(jump.top) <= 4 && jump.on === "05", `dock jump lands on 05 (header top ${jump.top}, key ${jump.on})`);

  const HOBBY_LABELS = ["Kickboxing", "Piano", "Workstation", "Fashion", "Keyboards", "Design", "Cars", "3D Modelling", "Travel", "Skiing"];
  await scrollToSelector(page, ".ph-play");
  const opened = await page
    .waitForFunction(() => document.querySelector(".ph-play-name")?.textContent?.trim() === "Kickboxing", null, { timeout: 15_000, polling: 100 })
    .then(() => true, () => false);
  const firstName = await page.evaluate(() => document.querySelector(".ph-play-name")?.textContent?.trim() ?? "");
  check(opened, `Play window opens on Kickboxing (${firstName})`);
  await page.evaluate(() => {
    const w = document.querySelector(".ph-play");
    const top = window.scrollY + w.getBoundingClientRect().top;
    window.scrollTo(0, top + 0.6 * Math.max(0, w.offsetHeight - window.innerHeight));
  });
  await settleScroll(page);
  const turned = await page
    .waitForFunction(
      ({ first, labels }) => {
        const t = document.querySelector(".ph-play-name")?.textContent?.trim();
        return !!t && t !== first && labels.includes(t);
      },
      { first: firstName, labels: HOBBY_LABELS },
      { timeout: 15_000, polling: 100 },
    )
    .then(() => true, () => false);
  const nowName = await page.evaluate(() => document.querySelector(".ph-play-name")?.textContent?.trim());
  check(turned, `scrolling the Play window turns the carousel (${firstName} -> ${nowName})`);

  const links = await page.evaluate(() => ({
    proj: [...document.querySelectorAll(".ph-proj .ph-links a")].map((a) => `${a.textContent.trim()}|${a.getAttribute("href")}`),
    mail: document.querySelector(".ph-mail")?.getAttribute("href"),
    socials: [...document.querySelectorAll(".ph-clist a")].map((a) => a.getAttribute("href")),
  }));
  check(links.proj.length === 6 && links.proj.some((l) => l.startsWith("View live") && l.endsWith("playpoddle.com")) && links.proj.some((l) => l.startsWith("View dev post")), `project links (${links.proj.length})`);
  check(links.mail === "mailto:hello@danielrltan.com", "contact mailto");
  const nWatch = await page.locator(".ph-proj .ph-links button", { hasText: "Watch demo" }).count();
  check(nWatch === 2, `phone "Watch demo" buttons (${nWatch})`);
  if (nWatch) {
    await page.locator(".ph-proj .ph-links button", { hasText: "Watch demo" }).first().evaluate((b) => b.click());
    const up = await waitFor(page, () => !!document.querySelector('.theater[role="dialog"] video'), { timeout: 3000 });
    check(up, "phone theater opens with a video");
    await page.keyboard.press("Escape");
    const down = await waitFor(page, () => !document.querySelector(".theater"), { timeout: 3000 });
    check(down, "phone theater closes on Escape");
  }
  const nStories = await page.locator(".ph-proj .pf-list details").count();
  check(nStories === 17, `phone project files (${nStories})`);
  const storyOpens = await page.evaluate(() => {
    const d = document.querySelector(".ph-proj .pf-list details");
    d.querySelector("summary").click();
    return d.open && d.querySelector(".pf-body").getBoundingClientRect().height > 40;
  });
  check(storyOpens, "phone project file opens");
  check(links.socials.length === 5 && links.socials.includes("/resume/Daniel_Tan_Resume.pdf"), `contact links (${links.socials.length})`);

  const manifest = await (await page.request.get(new globalThis.URL("photos/manifest.json", URL).toString())).json();
  const nPhotos = await page.evaluate(() => document.querySelectorAll(".ph-photos img").length);
  check(nPhotos === manifest.length, `Recents lays out every photo (${nPhotos}/${manifest.length})`);
  const imgs = await page.evaluate(() => [...document.images].filter((i) => i.complete).map((i) => ({ src: i.currentSrc || i.src, ok: i.naturalWidth > 0 })));
  const broken = imgs.filter((i) => !i.ok);
  check(broken.length === 0, `all ${imgs.length} loaded <img> intact${broken.length ? ": " + broken.map((i) => i.src).join(", ") : ""}`);
  check(macGlbPath !== "", `mac.glb requested from a content-hashed /assets URL (${macGlbPath || "none"})`);
  check(staleMacGlb === 0, `no request for the old unhashed /mac.glb (${staleMacGlb})`);
  for (const path of ["resume/Daniel_Tan_Resume.pdf", ...(macGlbPath ? [macGlbPath] : []), "render.webp", "hobbies/glove.glb"]) {
    const r = await page.request.get(new globalThis.URL(path, URL).toString());
    const html = (r.headers()["content-type"] || "").includes("text/html");
    check(r.ok() && !html, `asset 200: /${path}`);
  }

  await checkWall(page, posts);

  const events = await page.evaluate(() => (window.__events || []).map((e) => e[0]));
  for (const ev of ["section_view", "nav_jump", "doodle_post"]) check(events.includes(ev), `analytics event fired: ${ev}`);

  check(pageErrors.length === 0, `no page errors${pageErrors.length ? ": " + pageErrors.join(" | ") : ""}`);
  const realConsoleErrors = consoleErrors.filter((t) => !/GL Driver Message|WebGL-/.test(t));
  check(realConsoleErrors.length === 0, `no console errors${realConsoleErrors.length ? ": " + realConsoleErrors.slice(0, 5).join(" | ") : ""}`);
  check(failedRequests.length === 0, `no failed requests${failedRequests.length ? ": " + failedRequests.join(", ") : ""}`);
  await context.close();
}

async function runAdminScenario(browser) {
  console.log("\n[admin]");
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await stubWall(context);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const base = new globalThis.URL(URL);
  const old = await page.request.get(new globalThis.URL("/stats?x=1", base).toString(), { maxRedirects: 0 });
  check([301, 308].includes(old.status()) && old.headers().location === "/admin?x=1", `/stats redirects to /admin (${old.status()} ${old.headers().location})`);
  await page.goto(new globalThis.URL("/admin", base).toString(), { waitUntil: "load" });
  const ok = await waitFor(page, () => document.querySelector("h1")?.textContent === "Admin" && document.querySelectorAll("nav.side .side-item").length === 8);
  check(ok, "/admin mounts the panel with its section menu");
  await page.evaluate(() => document.querySelector('nav.side a[href="/admin/sponsors"]').click());
  const sp = await waitFor(page, () => !!document.querySelector("#sponsors") && location.pathname === "/admin/sponsors" && !document.querySelector("#sponsors")?.closest(".pane")?.hidden);
  check(sp, "/admin: the Sponsors section opens from the menu");
  await page.goBack();
  check(await waitFor(page, () => location.pathname !== "/admin/sponsors" && !!document.querySelector("#sponsors")?.closest(".pane")?.hidden), "/admin: Back leaves the Sponsors section");
  await page.goto(new globalThis.URL("/admin/players/Dan/items", base).toString(), { waitUntil: "load" });
  check(await waitFor(page, () => location.pathname === "/admin/players/Dan/items" && !!document.querySelector("nav.side .side-item.on")?.textContent?.includes("Players")), "/admin/players/<name>/<tab> opens the Players section and keeps its path");
  await page.goto(new globalThis.URL("/admin#insights", base).toString(), { waitUntil: "load" });
  check(await waitFor(page, () => location.pathname === "/admin/insights" && !location.hash), "/admin#insights (an old link) becomes /admin/insights");
  check(await page.evaluate(() => document.querySelector('meta[name="robots"]')?.getAttribute("content") === "noindex, nofollow"), "/admin is noindex");
  check(await page.evaluate(() => !document.querySelector('script[src*="rum.js"]')), "/admin loads no rum.js");
  check(errors.length === 0, `/admin: no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin.png`, fullPage: true });
  await context.close();
}

async function startPreview() {
  if (process.env.URL) return null;
  const child = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const t0 = Date.now();
  while (Date.now() - t0 < 20_000) {
    try {
      const r = await fetch(URL);
      if (r.ok) return child;
    } catch {}
    await sleep(200);
  }
  child.kill();
  throw new Error("vite preview did not start");
}

const preview = await startPreview();
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
try {
  const q = TIER ? `tier=${TIER}` : "";
  if (!ONLY || ONLY === "desktop") await runScenario(browser, "desktop", { viewport: { width: 1440, height: 900 }, query: q });
  if (!ONLY || ONLY === "mobile") await runPhoneScenario(browser, "mobile", { viewport: { width: 390, height: 844 }, query: q });
  if (!ONLY || ONLY === "admin") await runAdminScenario(browser);
} finally {
  await browser.close();
  preview?.kill();
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
