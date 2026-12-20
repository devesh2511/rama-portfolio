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

  // 4c. the Mycela hero bag: whole bag on screen, spore print entrance, then the photo at full strength
  const twoFrames = "await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));";
  for (const [w, h] of [[3840, 2160], [2560, 1440], [1920, 1080], [1440, 900], [1024, 600], [375, 667], [844, 390], [667, 375]]) {
    await viewport(w, h);
    await send("Page.navigate", { url: BASE + "/work/mycela.html" });
    // watch the entrance from the first frames: spores must show while the photo is still hidden
    const during = await evaluate(`(async () => {
      let sawSpores = false, aligned = null;
      for (let i = 0; i < 160 && !sawSpores; i++) {
        await new Promise((r) => setTimeout(r, 10));
        const c = document.querySelector('.spore-print'), img = document.querySelector('.bag-cutout');
        if (c && img && parseFloat(getComputedStyle(img).opacity) < 0.1) {
          sawSpores = true;
          const a = c.getBoundingClientRect(), b = img.getBoundingClientRect();
          aligned = Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1 && Math.abs(a.bottom - b.bottom) <= 1;
        }
      }
      return { sawSpores, aligned };
    })()`);
    check(`mycela spores show before the photo at ${w}x${h}`, during.sawSpores, JSON.stringify(during));
    check(`mycela spore canvas lines up with the bag at ${w}x${h}`, during.aligned === true);
    await sleep(2200);
    const r = await evaluate(`(async () => {
      scrollTo(0, 0); ${twoFrames}
      const stage = document.querySelector('.bag-stage'), img = document.querySelector('.bag-cutout');
      const b0 = img.getBoundingClientRect(), de = document.documentElement;
      const room = innerHeight - RS.headH;
      // desktop: the whole bag sits on the first screen; phones (bag under the title): it fits the screen's width and height
      const whole = b0.left >= 0 && b0.right <= de.clientWidth + 1 && (innerWidth < 900
        ? b0.height <= room + 1
        : b0.top >= RS.headH - 1 && b0.bottom <= innerHeight + 1);
      const big = innerWidth < 900 || b0.height >= room * 0.9;
      const tagTop = innerWidth < 900 || document.querySelector('.hero-copy .tag').getBoundingClientRect().top <= RS.headH + innerHeight * 0.15;
      const title = document.querySelector('.project-title').getBoundingClientRect();
      const clearOfTitle = innerWidth < 900 || b0.left >= title.right;
      const copyOnScreen = innerWidth < 900 || document.querySelector('.hero-copy .note').getBoundingClientRect().bottom <= innerHeight;
      return {
        state: stage.dataset.spores, opacity: parseFloat(getComputedStyle(img).opacity),
        leftover: !!document.querySelector('.spore-print'), whole, big, tagTop, clearOfTitle, copyOnScreen,
        overflowX: de.scrollWidth - de.clientWidth,
      };
    })()`);
    check(`mycela spore print finishes on the full-strength photo at ${w}x${h}`, r.state === "done" && r.opacity >= 0.99 && !r.leftover, JSON.stringify(r));
    check(`mycela whole bag is on screen at ${w}x${h}`, r.whole);
    check(`mycela bag is as big as the screen allows at ${w}x${h}`, r.big);
    check(`mycela title starts at the top of the hero at ${w}x${h}`, r.tagTop);
    check(`mycela bag stays clear of the title at ${w}x${h}`, r.clearOfTitle);
    check(`mycela title and note show on the first screen at ${w}x${h}`, r.copyOnScreen);
    check(`mycela page does not scroll sideways at ${w}x${h}`, r.overflowX <= 0, "overflowX=" + r.overflowX);
  }
  // the spore print must also run when the page is opened straight from disk (file://), where pixels can't be read back
  await viewport(1440, 900);
  const fileUrl = "file:///" + require("path").resolve(__dirname, "..", "work", "mycela.html").replace(/\\/g, "/");
  await send("Page.navigate", { url: fileUrl });
  const fromDisk = await evaluate(`(async () => {
    let saw = false;
    for (let i = 0; i < 160 && !saw; i++) {
      await new Promise((r) => setTimeout(r, 10));
      saw = !!document.querySelector('.spore-print');
    }
    await new Promise((r) => setTimeout(r, 2000));
    return { saw, state: (document.querySelector('.bag-stage') || {}).dataset?.spores || '' };
  })()`);
  check("mycela spore print runs when opened from disk", fromDisk.saw && fromDisk.state === "done", JSON.stringify(fromDisk));

  await viewport(1440, 900);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go("/work/mycela.html", 800);
  const calm = await evaluate(`({ state: document.querySelector('.bag-stage').dataset.spores || '', o: parseFloat(getComputedStyle(document.querySelector('.bag-cutout')).opacity), c: !!document.querySelector('.spore-print') })`);
  check("mycela bag shows at once with reduced motion", calm.o >= 0.99 && !calm.c && calm.state !== "done", JSON.stringify(calm));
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
