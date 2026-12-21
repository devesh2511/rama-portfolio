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
  const panelsNoCdn = await evaluate("(document.querySelector('.bag-stage') || {}).dataset?.panels || ''");
  check("mycela panels build while the CDN hangs", panelsNoCdn === "apart", panelsNoCdn);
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
    // Kura Kura's ideation is a plain grid with no stitch, at the owner's request
    for (const p of ["/index.html", "/work/mycela.html", "/work/orika.html"]) {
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

  // 4c. the Mycela hero bag: its leather panels start apart and are stitched together as the hero is scrolled through
  const twoFrames = "await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));";
  // where the hero pins and unpins, in page scroll px; short screens don't pin and count from the page top
  const pinGeom = `(() => {
    const track = document.querySelector('.hero-track'), hero = document.querySelector('.project-hero');
    const pinning = track.classList.contains('js-pin');
    const pinStart = pinning ? Math.max(0, track.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(hero).top) || 0)) : 0;
    const pinEnd = pinning ? pinStart + track.offsetHeight - hero.offsetHeight
      : Math.max(1, hero.getBoundingClientRect().bottom + scrollY - RS.headH);
    return { pinning, pinStart, pinEnd };
  })()`;
  // wait for the panels, then for web fonts and a couple of frames, so the header and hero have their final heights
  const waitPanels = "for (let i = 0; i < 160 && !(document.querySelector('.bag-stage') || {}).dataset?.panels; i++) await new Promise((r) => setTimeout(r, 10));"
    + " await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));";
  // a panel's on-screen box: its clip outline, sampled and mapped through the panel's own transform
  const panelBoxes = `[...document.querySelectorAll('svg.bag-panels g.panel')].map((g) => {
      const clip = document.querySelector(g.getAttribute('clip-path').replace(/^url\\(["']?|["']?\\)$/g, '')).querySelector('path');
      const m = g.getScreenCTM(), len = clip.getTotalLength(), box = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 };
      for (let i = 0; i <= 80; i++) {
        const p = clip.getPointAtLength(len * i / 80), x = m.a * p.x + m.c * p.y + m.e, y = m.b * p.x + m.d * p.y + m.f;
        box.left = Math.min(box.left, x); box.right = Math.max(box.right, x); box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
      }
      return box;
    })`;
  const stitchesDone = `[...document.querySelectorAll('svg.bag-panels path.seam-stitch')].every((p) => {
      const el = p.hasAttribute('mask') ? p : p.parentNode;
      const reveal = document.querySelector(el.getAttribute('mask').replace(/^url\\(["']?|["']?\\)$/g, '')).querySelector('path');
      return parseFloat(getComputedStyle(reveal).strokeDashoffset) <= 0.5;
    })`;
  for (const [w, h] of [[3840, 2160], [2560, 1440], [1920, 1080], [1440, 900], [1024, 600], [375, 667], [844, 390], [667, 375]]) {
    await viewport(w, h);
    await send("Page.navigate", { url: BASE + "/work/mycela.html" });
    const s = await evaluate(`(async () => {
      ${waitPanels}
      const g = ${pinGeom}, stage = document.querySelector('.bag-stage'), img = document.querySelector('.bag-cutout');
      const svg = document.querySelector('svg.bag-panels'), seams = Object.keys(RS.mycelaPanels.seams).length;
      // the page's top: the bag lies apart (the header changes height once scrolled, so the hold's exact start moves)
      const startState = stage.dataset.panels;
      scrollTo(0, g.pinStart); ${twoFrames}
      const panels = [...document.querySelectorAll('svg.bag-panels g.panel')];
      const moved = panels.filter((p) => {
        const t = p.transform.baseVal.consolidate(); if (!t) return false;
        const m = t.matrix; return Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) + Math.abs(m.e) + Math.abs(m.f) > 0.01;
      }).length;
      const a = svg.getBoundingClientRect(), b = img.getBoundingClientRect();
      const aligned = ['left', 'top', 'right', 'bottom'].every((k) => Math.abs(a[k] - b[k]) <= 1);
      // apart, the leather must fit the screen: under the header, above the foot, inside the edges, clear of the title
      const titleRight = innerWidth >= 900 ? document.querySelector('.project-title').getBoundingClientRect().right : 0;
      const tol = 6, de = document.documentElement;
      // (short screens don't hold, and the bag starts below the title there, so only the sides are checked)
      const misfit = ${panelBoxes}.map((r, i) => ((g.pinning && (r.top < RS.headH - tol || r.bottom > innerHeight + tol)) || r.left < Math.max(0, titleRight) - tol || r.right > de.clientWidth + tol)
        ? panels[i].dataset.panel + JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round)) : '').filter(Boolean);
      const startOverflow = de.scrollWidth - de.clientWidth;
      scrollTo(0, (g.pinStart + g.pinEnd) / 2); ${twoFrames}
      const mid = svg.getBoundingClientRect(), midState = stage.dataset.panels;
      const midOnScreen = !g.pinning || (mid.top >= RS.headH - 1 && mid.bottom <= innerHeight + 1);
      scrollTo(0, g.pinEnd + 2); ${twoFrames}
      const end = {
        state: stage.dataset.panels, opacity: parseFloat(getComputedStyle(img).opacity),
        hidden: panels.every((p) => getComputedStyle(p).visibility === 'hidden'),
        stitches: document.querySelectorAll('svg.bag-panels path.seam-stitch').length, seams, sewn: ${stitchesDone},
        overflowX: de.scrollWidth - de.clientWidth,
      };
      scrollTo(0, 0); ${twoFrames}
      const again = stage.dataset.panels, againAt = { P: RS.mycelaProgress, y: scrollY };
      return { g, n: panels.length, moved, aligned, misfit, startState, startOverflow, midState, midOnScreen, end, again, againAt };
    })()`);
    check(`mycela bag starts apart at ${w}x${h}`, s.startState === "apart" && s.n === 7 && s.moved >= 6, JSON.stringify({ st: s.startState, n: s.n, moved: s.moved }));
    check(`mycela panels svg lines up with the bag at ${w}x${h}`, s.aligned === true);
    check(`mycela spread panels fit on screen at ${w}x${h}`, s.misfit.length === 0 && s.startOverflow <= 0, JSON.stringify({ misfit: s.misfit, overflowX: s.startOverflow }));
    check(`mycela pinned bag fully on screen at ${w}x${h}`, s.midOnScreen, JSON.stringify(s.g));
    check(`mycela bag is stitching midway at ${w}x${h}`, s.midState === "stitching", s.midState);
    check(`mycela bag is whole and stitched at the end at ${w}x${h}`,
      s.end.state === "done" && s.end.opacity >= 0.99 && s.end.hidden && s.end.stitches === s.end.seams && s.end.sewn && s.end.overflowX <= 0, JSON.stringify(s.end));
    check(`mycela bag comes apart again on the way up at ${w}x${h}`, s.again === "apart", JSON.stringify([s.again, s.againAt]));
    const r = await evaluate(`(async () => {
      scrollTo(0, 0); ${twoFrames}
      const img = document.querySelector('.bag-cutout');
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
      return { whole, big, tagTop, clearOfTitle, copyOnScreen, overflowX: de.scrollWidth - de.clientWidth };
    })()`);
    check(`mycela whole bag is on screen at ${w}x${h}`, r.whole);
    check(`mycela bag is as big as the screen allows at ${w}x${h}`, r.big);
    check(`mycela title starts at the top of the hero at ${w}x${h}`, r.tagTop);
    check(`mycela bag stays clear of the title at ${w}x${h}`, r.clearOfTitle);
    check(`mycela title and note show on the first screen at ${w}x${h}`, r.copyOnScreen);
    check(`mycela page does not scroll sideways at ${w}x${h}`, r.overflowX <= 0, "overflowX=" + r.overflowX);
  }

  // the header can change height after load (web fonts); the hold must follow it, not the height measured at load
  await viewport(1440, 900);
  await go("/work/mycela.html", 1200);
  const late = await evaluate(`(async () => {
    ${waitPanels}
    document.querySelector('.project-top').style.minHeight = (RS.headH + 40) + 'px';
    await new Promise((r) => setTimeout(r, 100)); ${twoFrames}
    window.dispatchEvent(new Event('scroll')); ${twoFrames}
    const g = ${pinGeom}, stage = document.querySelector('.bag-stage'), svg = document.querySelector('svg.bag-panels');
    scrollTo(0, g.pinStart); ${twoFrames}
    const first = stage.dataset.panels;
    scrollTo(0, (g.pinStart + g.pinEnd) / 2); ${twoFrames}
    const b = svg.getBoundingClientRect();
    return { first, headH: RS.headH, top: b.top, under: b.top >= RS.headH - 1 };
  })()`);
  check("mycela hold follows a header that changes height after load", late.first === "apart" && late.under, JSON.stringify(late));

  // the panels must also work when the page is opened straight from disk (file://), where pixels can't be read back
  await viewport(1440, 900);
  const fileUrl = "file:///" + require("path").resolve(__dirname, "..", "work", "mycela.html").replace(/\\/g, "/");
  await send("Page.navigate", { url: fileUrl });
  const fromDisk = await evaluate(`(async () => {
    ${waitPanels}
    const stage = document.querySelector('.bag-stage'), first = stage.dataset.panels || '';
    const g = ${pinGeom};
    scrollTo(0, g.pinEnd + 2); ${twoFrames}
    return { first, last: stage.dataset.panels || '' };
  })()`);
  check("mycela panels come apart and stitch when opened from disk", fromDisk.first === "apart" && fromDisk.last === "done", JSON.stringify(fromDisk));

  // reduced motion: no hold, the whole bag, its seams already stitched
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go("/work/mycela.html", 800);
  const calm = await evaluate(`({
    state: document.querySelector('.bag-stage').dataset.panels || '', o: parseFloat(getComputedStyle(document.querySelector('.bag-cutout')).opacity),
    noPin: document.querySelector('.hero-track').offsetHeight <= document.querySelector('.project-hero').offsetHeight + 1,
    stitches: document.querySelectorAll('svg.bag-panels path.seam-stitch').length, seams: Object.keys(RS.mycelaPanels.seams).length,
  })`);
  check("mycela bag shows whole and stitched, without holding, with reduced motion",
    calm.state === "skipped" && calm.o >= 0.99 && calm.noPin && calm.stitches === calm.seams, JSON.stringify(calm));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });

  // the traced data: every internal seam is shared by exactly two panels, walked once each way
  const shape = await evaluate(`(() => {
    const d = RS.mycelaPanels, uses = {};
    for (const p of d.panels) for (const item of p.outline) if (typeof item === 'string') {
      const id = item.replace(/^-/, ''); (uses[id] = uses[id] || []).push(item[0] === '-' ? 'rev' : 'fwd');
    }
    const bad = Object.keys(d.seams).filter((id) => !uses[id] || uses[id].length !== 2 || uses[id].sort().join() !== 'fwd,rev');
    const unknown = Object.keys(uses).filter((id) => !(id in d.seams));
    const orders = [...new Set(d.panels.map((p) => p.order))].sort((a, b) => a - b).join();
    return { panels: d.panels.length, bad, unknown, orders };
  })()`);
  check("mycela panel data: every seam joins exactly two panels",
    shape.panels === 7 && !shape.bad.length && !shape.unknown.length && shape.orders === "0,1,2,3,4,5,6", JSON.stringify(shape));

  // if building the panels fails, the page falls back to the plain photo and doesn't hold
  const probe = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    if (!location.search.includes('panels-throw')) return;
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name) {
      if (name === 'clip-path') throw new Error('probe: clipping failed');
      return set.apply(this, arguments);
    };
  })()` });
  await go("/work/mycela.html?panels-throw", 1500);
  const broke = await evaluate(`({
    state: document.querySelector('.bag-stage').dataset.panels || '', o: parseFloat(getComputedStyle(document.querySelector('.bag-cutout')).opacity),
    svg: !!document.querySelector('svg.bag-panels'), pin: document.querySelector('.hero-track').classList.contains('js-pin'),
  })`);
  check("mycela shows the photo when building the panels fails", broke.state === "skipped" && broke.o >= 0.99 && !broke.svg && !broke.pin, JSON.stringify(broke));
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: probe.identifier });

  // 5. Avanti: the dieline folds into the box and the box stays, with no sideways scroll at any moment
  for (const [w, h] of [[320, 640], [375, 667], [1440, 900]]) {
    await viewport(w, h);
    await go("/work/avanti.html", 50);
    const run = await evaluate(`new Promise((res) => {
      let wide = 0; const t0 = Date.now();
      (function tick() {
        wide = Math.max(wide, document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (Date.now() - t0 < 4600) setTimeout(tick, 40);
        else res({ wide, cls: document.querySelector('.fold-stage').className,
                   sheet: getComputedStyle(document.querySelector('.fold-sheet')).opacity,
                   walls: [...document.querySelectorAll('.fold-wall')].map((e) => getComputedStyle(e).transform !== 'none').every(Boolean),
                   photo: !!document.querySelector('.fold-stage img[src*="avanti-final-box"]'),
                   replay: getComputedStyle(document.querySelector('.fold-replay')).visibility });
      })();
    })`);
    check(`avanti fold ends on the folded box at ${w}x${h}`, /is-done/.test(run.cls) && run.sheet === "0" && run.walls && !run.photo && run.replay === "visible", JSON.stringify(run));
    check(`avanti fold never scrolls sideways at ${w}x${h}`, run.wide === 0, "overflow " + run.wide + "px");
  }
  // replaying from the keyboard keeps focus on the button
  const kept = await evaluate(`new Promise((res) => {
    const b = document.querySelector('.fold-replay'); b.focus(); b.click();
    setTimeout(() => res(document.activeElement === b && !document.querySelector('.fold-stage').classList.contains('is-done')), 600);
  })`);
  check("avanti replay keeps keyboard focus", kept === true);
  // from disk: the fold still plays (no fetch, modules or pixel reads)
  await send("Page.navigate", { url: "file:///" + require("path").resolve(__dirname, "../work/avanti.html").replace(/\\/g, "/") });
  await sleep(4600);
  const disk = await evaluate("document.querySelector('.fold-stage').className");
  check("avanti fold plays from disk", /is-done/.test(disk), disk);

  // 6. Ignis: lava cools into the ingot and is drawn into the nose pin, which stays, with no backdrop
  // "piece" is 1 when the finished nose pin shows: body drawn in, wire drawn, stone set, no hot tint, no lava
  const forgeState = `(() => { const q = (s) => getComputedStyle(document.querySelector(s));
    const piece = [...document.querySelectorAll('.forge-spine, .forge-wire')].every((p) => parseFloat(getComputedStyle(p).strokeDashoffset) === 0)
      && q('.forge-stone').opacity === '1' && q('.forge-body-hot').opacity === '0' && q('.forge-ingot').display === 'none'
      && q('.forge-final').opacity === '1' && q('.forge-wire-g').opacity === '0';
    return { cls: document.querySelector('.forge-stage').className, photo: piece ? 1 : 0,
      backdrop: !!document.querySelector('.forge-bg, .forge-photo, .forge-glow'),
      replay: q('.forge-replay').visibility }; })()`;
  for (const [w, h] of [[320, 640], [375, 667], [1440, 900]]) {
    await viewport(w, h);
    await go("/work/ignis.html", 50);
    const run = await evaluate(`new Promise((res) => {
      let wide = 0, early = 1; const t0 = Date.now();
      (function tick() {
        wide = Math.max(wide, document.documentElement.scrollWidth - document.documentElement.clientWidth);
        // the finished stone must stay hidden until the set (no flash of the finished piece before the pour)
        if (Date.now() - t0 < 2500) early = Math.min(early, getComputedStyle(document.querySelector('.forge-stone')).opacity === '0' ? 1 : 0);
        if (Date.now() - t0 < 5600) setTimeout(tick, 40);
        else res(Object.assign({ wide, early }, ${forgeState}));
      })();
    })`);
    check(`ignis forge ends on the finished piece at ${w}x${h}`, /is-done/.test(run.cls) && run.photo === 1 && !run.backdrop && run.replay === "visible" && run.early === 1, JSON.stringify(run));
    check(`ignis forge never scrolls sideways at ${w}x${h}`, run.wide === 0, "overflow " + run.wide + "px");
  }
  // replaying mid-pour restarts cleanly and still ends on the photo
  const again = await evaluate(`new Promise((res) => {
    const b = document.querySelector('.forge-replay'); b.focus(); b.click();
    setTimeout(() => { b.click(); setTimeout(() => res(Object.assign({ focus: document.activeElement === b }, ${forgeState})), 4600); }, 600);
  })`);
  check("ignis replay mid-pour ends on the finished piece and keeps focus", /is-done/.test(again.cls) && !/is-pour/.test(again.cls) && again.photo === 1 && again.focus, JSON.stringify(again));
  // from disk: the forge still plays (no fetch, modules or pixel reads)
  await send("Page.navigate", { url: "file:///" + require("path").resolve(__dirname, "../work/ignis.html").replace(/\\/g, "/") });
  await sleep(5600);
  const forgeDisk = await evaluate(forgeState);
  check("ignis forge plays from disk", /is-done/.test(forgeDisk.cls) && forgeDisk.photo === 1, JSON.stringify(forgeDisk));
  // reduced motion: no forge, the photo is there at once
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go("/work/ignis.html", 600);
  const still = await evaluate(forgeState);
  check("ignis shows the finished piece at once with reduced motion", still.photo === 1 && !/is-pour/.test(still.cls), JSON.stringify(still));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });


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
