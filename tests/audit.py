"""Headless-Chrome audit: horizontal overflow, broken images, JS errors, stitch count.

Usage:
  python tests/audit.py [--reduced] [--block-cdn] [--widths 320,375] [--screens DIR] PAGE...

Copies the site (minus assets/.git) to a temp dir, injects tests/audit_inject.js
at the top of <head>, loads each page from file:// at each width, and reads the
data-audit-* attributes the script writes onto <html>.
"""
import argparse
import glob
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe"
WIDTHS = "320,375,414,768,1024,1280,1440,1920,2560"
SKIP = shutil.ignore_patterns("assets", ".git", ".superpowers", ".audit", "__pycache__", "docs", "tools")


def chrome(args):
    return subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                           "--no-first-run", "--allow-file-access-from-files"] + args,
                          capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=120)


FRAME = """<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:#888}iframe{border:0;display:block}</style></head>
<body><iframe src="%s" width="%d" height="%d"
  onload="var f=this,y=%d;if(y)setTimeout(function(){try{f.contentWindow.scrollTo(0,y)}catch(e){}},300)"></iframe>
<script>
window.addEventListener("message", function (e) {
  if (!e.data || !e.data.audit) return;
  var a = e.data.audit;
  for (var k in a) document.documentElement.setAttribute("data-audit-" + k, a[k] == null ? "" : a[k]);
});
</script></body></html>"""


def attr(dom, name):
    m = re.search(r'data-audit-%s="([^"]*)"' % name, dom)
    return m.group(1) if m else None


def crop_to(shot, w):
    try:
        from PIL import Image

        im = Image.open(shot)
        im.crop((0, 0, min(w, im.width), im.height)).save(shot)
    except Exception:
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pages", nargs="+")
    ap.add_argument("--reduced", action="store_true")
    ap.add_argument("--block-cdn", action="store_true")
    ap.add_argument("--widths", default=WIDTHS)
    ap.add_argument("--screens")
    ap.add_argument("--height", type=int, default=900)
    ap.add_argument("--scroll-y", type=int, default=0, help="scroll the page to this y before measuring")
    a = ap.parse_args()

    pages = []
    for p in a.pages:
        pages += sorted(glob.glob(os.path.join(ROOT, p))) or [os.path.join(ROOT, p)]
    tmp = tempfile.mkdtemp(prefix="rs-audit-")
    site = os.path.join(tmp, "site")
    shutil.copytree(ROOT, site, ignore=SKIP)
    inject = '<script src="%s"></script>' % ("file:///" + os.path.join(ROOT, "tests", "audit_inject.js").replace("\\", "/"))

    extra = []
    if a.reduced:
        extra.append("--force-prefers-reduced-motion")
    else:
        extra.append("--blink-settings=prefersReducedMotion=false")
    if a.block_cdn:
        extra.append("--host-resolver-rules=MAP cdn.jsdelivr.net 0.0.0.0")
    if a.screens:
        os.makedirs(os.path.join(ROOT, a.screens), exist_ok=True)

    failed = 0
    for page in pages:
        rel = os.path.relpath(page, ROOT).replace("\\", "/")
        target = os.path.join(site, rel)
        if not os.path.exists(target):
            print(f"{rel} MISSING")
            failed += 1
            continue
        with open(target, encoding="utf-8") as f:
            html = f.read()
        html = re.sub(r"<head[^>]*>", lambda m: m.group(0) + inject, html, count=1)
        with open(target, "w", encoding="utf-8") as f:
            f.write(html)
        page_url = "file:///" + target.replace("\\", "/")
        for w in [int(x) for x in a.widths.split(",")]:
            # Chrome's window can't go below ~512px, so each width is an iframe of exactly w px.
            frame = os.path.join(tmp, f"frame-{w}.html")
            with open(frame, "w", encoding="utf-8") as f:
                f.write(FRAME % (page_url, w, a.height, a.scroll_y))
            url = "file:///" + frame.replace("\\", "/")
            size = f"--window-size={max(w, 600)},{a.height}"
            r = chrome(extra + [size, "--virtual-time-budget=5000", "--dump-dom", url])
            dom = r.stdout
            ov, br, er, st, vw = (attr(dom, k) for k in ("overflow", "broken", "errors", "stitches", "vw"))
            ok = ov is not None and int(ov) <= 0 and br == "0" and er == "0"
            line = f"{rel} {w} vw={vw} reduced={attr(dom, 'reduced')} overflow={ov} broken={br} errors={er} stitches={st}"
            if not ok:
                failed += 1
                line += "  FAIL " + (attr(dom, "error-list") or "") + " " + (attr(dom, "culprits") or "")
            print(line)
            if a.screens:
                name = rel.replace("/", "_").replace(".html", "")
                suffix = ("-reduced" if a.reduced else "") + (f"-y{a.scroll_y}" if a.scroll_y else "")
                shot = os.path.join(ROOT, a.screens, f"{name}-{w}{suffix}.png")
                chrome(extra + [size, "--virtual-time-budget=5000", f"--screenshot={shot}", url])
                crop_to(shot, w)
    shutil.rmtree(tmp, ignore_errors=True)
    print("FAILED" if failed else "PASSED", f"({failed} failing)")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
