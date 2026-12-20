/*
 * Interaction checks over Chrome DevTools Protocol (dev only).
 * Needs the site served on http://localhost:8765 and Chrome started with --remote-debugging-port=9333.
 * Run: node --experimental-websocket tests/cdp_check.js
 * Checks: (1) keyboard opens/closes the lightbox and focus returns, (2) bench -> project uses a view transition,
 *         (3) bench objects are reachable with Tab.
 */
"use strict";

const BASE = "http://localhost:8765";
let ws, nextId = 1;
const pending = new Map();
const events = [];

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  return r.result.value;
}
async function key(k, code, keyCode) {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: keyCode });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: keyCode });
}
async function go(url) {
  await send("Page.navigate", { url });
  await sleep(1800);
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
    } else if (msg.method) events.push(msg);
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: "addEventListener('pagereveal', function (e) { window.__vt = !!e.viewTransition; });",
  });

  const results = [];
  const check = (name, ok, detail) => { results.push({ name, ok, detail }); };

  // 1. lightbox by keyboard
  await go(BASE + "/work/mycela.html");
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    await key("Tab", "Tab", 9);
    found = await evaluate("!!(document.activeElement && document.activeElement.matches('a[data-lightbox]'))");
  }
  check("tab reaches a lightbox image", found);
  const triggerHref = await evaluate("document.activeElement.getAttribute('href')");
  await key("Enter", "Enter", 13);
  await sleep(300);
  check("enter opens lightbox", await evaluate("!!document.querySelector('dialog.lightbox[open]')"));
  check("lightbox shows the large image", await evaluate("document.querySelector('dialog.lightbox img').getAttribute('src')") === triggerHref);
  await key("Escape", "Escape", 27);
  await sleep(300);
  check("escape closes lightbox", await evaluate("!document.querySelector('dialog.lightbox[open]')"));
  check("focus returns to trigger", await evaluate("document.activeElement.getAttribute('href')") === triggerHref);

  // 2. bench objects reachable by keyboard
  await go(BASE + "/index.html");
  const reached = new Set();
  for (let i = 0; i < 30; i++) {
    await key("Tab", "Tab", 9);
    const slug = await evaluate("document.activeElement && document.activeElement.dataset && document.activeElement.dataset.slug || ''");
    if (slug) reached.add(slug);
  }
  check("all five bench objects reachable by Tab", reached.size === 5, [...reached].join(","));

  // 3. view transition from bench to project
  await evaluate("document.querySelector('.bench-object[data-slug=\"ignis\"]').click()");
  await sleep(1500);
  check("navigated to ignis", (await evaluate("location.pathname")).endsWith("/work/ignis.html"));
  check("view transition ran on arrival", await evaluate("window.__vt === true"));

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
