/*
 * Scroll and viewport checks over Chrome DevTools Protocol (dev only).
 * Needs the site served on http://localhost:8765 and Chrome started with --remote-debugging-port=9333.
 * Run: node --experimental-websocket tests/cdp_viewport.js
 * Unlike tests/audit.py these scroll through each page in real time with motion on, so they cover
 * scroll reveals, stitches, pinned stages at short heights, and a hanging CDN.
 */
"use strict";

const BASE = "http://localhost:8765";
let ws, nextId = 1;
const pending = new Map();
const listeners = [];

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(expr + " -> " + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description));
  return r.result.value;
}
async function viewport(width, height) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
}
async function go(path, wait = 1500) {
  await send("Page.navigate", { url: BASE + path });
  await sleep(wait);
}
/* scroll the whole page in half-viewport steps, like a person reading it */
async function scrollThrough() {
  await evaluate(`(async () => {
    const step = Math.max(120, innerHeight / 2);
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 70));
    }
    return true;
  })()`);
  await sleep(1400);
}

async function main() {
  const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
  const page = list.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    } else if (msg.method) listeners.forEach((fn) => fn(msg));
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });

  const results = [];
  const check = (name, ok, detail) => { results.push({ name, ok, detail }); };

  // 0. a hanging CDN must not stop the site's own scripts (cache off so rough.js really hangs)
  await viewport(1440, 900);
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*cdn.jsdelivr.net*" }] });
  listeners.push(() => {}); // paused requests are never continued: the CDN hangs
  await go("/work/mycela.html", 3000);
  const alive = await evaluate("typeof window.RS === 'object' && document.querySelectorAll('.mat-ruler span, .mat-ruler *').length > 0");
  check("site scripts run while the CDN hangs", alive === true);
  await scrollThrough();
  const n = await evaluate("document.querySelectorAll('.stitch-layer path').length");
  check("stitches fall back while the CDN hangs", n > 0, "paths=" + n);
  await send("Fetch.disable");
  await send("Network.setCacheDisabled", { cacheDisabled: false });

  // 1. bench objects appear after scrolling, at portrait, landscape-phone and desktop sizes
  for (const [w, h] of [[375, 667], [667, 375], [568, 320], [1440, 900]]) {
    await viewport(w, h);
    await go("/index.html");
    await scrollThrough();
    const hidden = await evaluate(`[...document.querySelectorAll('.bench-object')]
      .filter((o) => parseFloat(getComputedStyle(o).opacity) < 0.99).map((o) => o.dataset.slug).join(',')`);
    check(`bench objects visible after scroll at ${w}x${h}`, hidden === "", hidden && "hidden: " + hidden);
  }

  // 2. stitches drawn after scrolling, with motion on
  for (const [w, h] of [[375, 667], [1440, 900]]) {
    await viewport(w, h);
    for (const p of ["/index.html", "/work/mycela.html", "/work/orika.html", "/work/kura-kura.html"]) {
      await go(p);
      await scrollThrough();
      const n = await evaluate("document.querySelectorAll('.stitch-layer path').length");
      check(`stitches drawn on ${p} at ${w}x${h}`, n > 0, "paths=" + n);
    }
  }

  // 3. About sheet text stays on the paper at 320px
  await viewport(320, 800);
  await go("/index.html");
  const spill = await evaluate(`(() => {
    const s = document.querySelector('.sheet'); const cs = getComputedStyle(s);
    const right = s.getBoundingClientRect().right - parseFloat(cs.paddingRight) + 1;
    return [...s.children].filter((c) => !c.classList.contains('tape') && c.getBoundingClientRect().right > right)
      .map((c) => c.className + ':' + Math.round(c.getBoundingClientRect().right - right)).join(',');
  })()`);
  check("about sheet content fits the paper at 320px", spill === "", spill);

  // 3b. contact values stay whole (the email does not break) and labels line up at phone widths
  for (const w of [320, 375, 414]) {
    await viewport(w, 800);
    await go("/index.html", 900);
    const bad = await evaluate(`(() => {
      const out = [];
      const links = [...document.querySelectorAll('.contact-links a')];
      const xs = new Set();
      links.forEach((a) => {
        const kind = a.querySelector('.contact-kind');
        const rg = document.createRange(); rg.setStartAfter(kind); rg.setEndAfter(a.lastChild);
        if (rg.getClientRects().length > 1) out.push('wraps:' + a.textContent.trim().split(/\\s+/)[1]);
        xs.add(Math.round(rg.getBoundingClientRect().left));
      });
      if (xs.size > 1) out.push('values start at ' + [...xs].join('/'));
      return out.join(',');
    })()`);
    check(`contact list tidy at ${w}px`, bad === "", bad);
  }

  // 4. pinned stages are not cut off on landscape phones
  for (const [w, h] of [[667, 375], [844, 390], [568, 320]]) {
    await viewport(w, h);
    for (const [p, inner, frames] of [["/work/orika.html", ".fold-inner", ".fold-frames"], ["/work/kura-kura.html", ".shell-inner", ".shell-frames"]]) {
      await go(p);
      const r = await evaluate(`(() => {
        const i = document.querySelector('${inner}'), f = document.querySelector('${frames}');
        return { clipped: i.scrollHeight - i.clientHeight, framesH: Math.round(f.getBoundingClientRect().height) };
      })()`);
      check(`${p} stage not clipped at ${w}x${h}`, r.clipped <= 1 && r.framesH >= 80, JSON.stringify(r));
    }
  }

  // 4b. the fold / shell really moves while you can see it, pinned (portrait) or not (landscape)
  for (const [w, h] of [[375, 667], [1440, 900], [667, 375], [844, 390]]) {
    await viewport(w, h);
    for (const [p, prop, sel] of [["/work/orika.html", "--fold", ".fold-panel"], ["/work/kura-kura.html", "--t", ".shell"]]) {
      await go(p, 1200);
      const best = await evaluate(`(async () => {
        const stage = document.querySelector('${p.includes("orika") ? ".fold-stage" : ".shell-stage"}');
        const el = document.querySelector('${sel}');
        const top = stage.getBoundingClientRect().top + scrollY;
        let best = 0;
        for (let y = top - innerHeight; y <= top + stage.offsetHeight; y += 15) {
          scrollTo(0, y);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const r = el.getBoundingClientRect();
          const seen = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / Math.min(r.height, innerHeight);
          if (seen >= 0.75) best = Math.max(best, parseFloat(getComputedStyle(stage).getPropertyValue('${prop}')) || 0);
        }
        return Math.round(best * 100) / 100;
      })()`);
      check(`${p} ${prop} folds visibly while on screen at ${w}x${h}`, best >= 0.8, "max=" + best);
    }
  }

  // 4c. the Mycela hero bag starts at half strength and reaches full strength while still in view
  const bagOpacity = "parseFloat(getComputedStyle(document.querySelector('.bag-cutout')).opacity)";
  const twoFrames = "await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));";
  for (const [w, h] of [[3840, 2160], [2560, 1440], [1920, 1080], [1440, 900], [1024, 600], [375, 667], [844, 390], [667, 375]]) {
    await viewport(w, h);
    await go("/work/mycela.html", 1200);
    const r = await evaluate(`(async () => {
      scrollTo(0, 0); ${twoFrames}
      const img = document.querySelector('.bag-cutout');
      const start = ${bagOpacity};
      const b0 = img.getBoundingClientRect(), de = document.documentElement;
      const room = innerHeight - RS.headH;
      // desktop: a little taller than the screen, bottom near the screen's foot, a small slice of the top under the header
      const hidden = RS.headH - b0.top;
      const fills = innerWidth < 900
        ? b0.height <= room + 1
        : b0.height >= room * 1.05 && hidden > 0 && hidden <= b0.height * 0.12 && b0.bottom <= innerHeight + 1 && b0.bottom >= innerHeight - 40;
      const tagTop = innerWidth < 900 || document.querySelector('.hero-copy .tag').getBoundingClientRect().top <= RS.headH + innerHeight * 0.15;
      const leftOnScreen = b0.left >= 0;
      const copyOnScreen = innerWidth < 900 || document.querySelector('.hero-copy .note').getBoundingClientRect().bottom <= innerHeight;
      const title = document.querySelector('.project-title').getBoundingClientRect();
      const clearOfTitle = innerWidth < 900 || b0.left >= title.right;
      const probe = document.elementFromPoint((b0.left + b0.right) / 2, Math.max(1, RS.headH - 4));
      const headerOnTop = innerWidth < 900 || !!(probe && probe.closest('.project-top'));
      const shown = Math.round((Math.min(b0.right, de.clientWidth) - b0.left) / b0.width * 1000) / 1000;
      const overflowX = de.scrollWidth - de.clientWidth;
      let full = null, seen = 0;
      for (let y = 0; y <= document.documentElement.scrollHeight; y += 10) {
        scrollTo(0, y); ${twoFrames}
        if (${bagOpacity} >= 0.99) {
          const b = img.getBoundingClientRect();
          full = y;
          seen = (Math.min(b.bottom, innerHeight) - Math.max(b.top, RS.headH)) / room;
          break;
        }
      }
      scrollTo(0, 0); ${twoFrames}
      return { start, full, seen: Math.round(seen * 100) / 100, back: ${bagOpacity}, fills, tagTop, leftOnScreen, clearOfTitle, headerOnTop, copyOnScreen, shown, overflowX };
    })()`);
    check(`mycela bag starts at 50% at ${w}x${h}`, Math.abs(r.start - 0.5) <= 0.03, "start=" + r.start);
    check(`mycela bag reaches 100% while filling >=60% of the screen at ${w}x${h}`, r.full !== null && r.seen >= 0.6, JSON.stringify(r));
    check(`mycela bag fades back at ${w}x${h}`, Math.abs(r.back - 0.5) <= 0.03, "back=" + r.back);
    check(`mycela bag stands a little taller than the screen, top tucked under the header at ${w}x${h}`, r.fills, JSON.stringify(r));
    check(`mycela title starts at the top of the hero at ${w}x${h}`, r.tagTop);
    check(`mycela bag left edge stays on screen at ${w}x${h}`, r.leftOnScreen);
    check(`mycela header stays above the bag at ${w}x${h}`, r.headerOnTop);
    check(`mycela bag stays clear of the title at ${w}x${h}`, r.clearOfTitle);
    check(`mycela title and note show on the first screen at ${w}x${h}`, r.copyOnScreen);
    check(`mycela bag shows its whole width at ${w}x${h}`, r.shown >= 0.999, "shown=" + r.shown);
    check(`mycela page does not scroll sideways at ${w}x${h}`, r.overflowX <= 0, "overflowX=" + r.overflowX);
  }
  await viewport(1440, 900);
  await go("/work/mycela.html", 1200);
  await evaluate("scrollTo(0, 2000), true");
  await sleep(300);
  await evaluate("location.reload(), true");
  await sleep(1500);
  const afterReload = await evaluate(`({ y: scrollY, o: ${bagOpacity} })`);
  check("mycela bag correct after reload mid-page", afterReload.y > 0 && afterReload.o >= 0.99, JSON.stringify(afterReload));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go("/work/mycela.html", 1200);
  await evaluate("scrollTo(0, 0), true");
  await sleep(200);
  check("mycela bag full strength with reduced motion", (await evaluate(bagOpacity)) >= 0.99);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });

  // 5. Avanti fan labels are not covered by the neighbouring card
  for (const [w, h] of [[320, 640], [375, 667], [1440, 900]]) {
    await viewport(w, h);
    await go("/work/avanti.html");
    await evaluate("document.querySelector('.unbox').scrollIntoView({block:'center'}), true");
    await sleep(1800);
    const covered = await evaluate(`[...document.querySelectorAll('.fan-card')].filter((card) => {
      const rg = document.createRange(); rg.selectNodeContents(card.querySelector('span')); const s = rg.getBoundingClientRect();
      const pts = [[s.left + 2, s.top + s.height / 2], [s.left + s.width / 2, s.top + s.height / 2], [s.right - 2, s.top + s.height / 2]];
      return pts.some(([x, y]) => { const e = document.elementFromPoint(x, y); return !e || !card.contains(e); });
    }).map((c) => c.dataset.target).join(',')`);
    check(`avanti fan labels readable at ${w}x${h}`, covered === "", covered && "covered: " + covered);
  }


  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.detail ? "  (" + r.detail + ")" : ""));
  }
  console.log(failed ? `FAILED (${failed})` : "ALL PASSED");
  ws.close();
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
