"""Static checks over the site's HTML, CSS and JS."""
import glob
import os
import re
import unittest
from html.parser import HTMLParser
from urllib.parse import unquote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = [
    "index.html",
    "work/mycela.html",
    "work/orika.html",
    "work/avanti.html",
    "work/ignis.html",
    "work/kura-kura.html",
]
SLUGS = ["mycela", "orika", "avanti", "ignis", "kura-kura"]


def existing_pages():
    return [p for p in PAGES if os.path.exists(os.path.join(ROOT, p))]


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def files(pattern):
    return [os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, pattern), recursive=True)]


class Node:
    def __init__(self, tag, attrs, parent):
        self.tag, self.attrs, self.parent = tag, dict(attrs), parent
        self.children, self.text = [], ""

    def classes(self):
        return (self.attrs.get("class") or "").split()

    def all_text(self):
        return self.text + "".join(c.all_text() for c in self.children)

    def iter(self):
        yield self
        for c in self.children:
            yield from c.iter()

    def find_all(self, pred):
        return [n for n in self.iter() if pred(n)]

    def ancestors(self):
        n = self.parent
        while n is not None:
            yield n
            n = n.parent


VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


class TreeBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root", [], None)
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_startendtag(self, tag, attrs):
        self.cur.children.append(Node(tag, attrs, self.cur))

    def handle_endtag(self, tag):
        n = self.cur
        while n is not None and n.tag != tag:
            n = n.parent
        if n is not None and n.parent is not None:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.text += data


def parse(rel):
    tb = TreeBuilder()
    tb.feed(read(rel))
    return tb.root


def by_tag(tag):
    return lambda n: n.tag == tag


def has_class(cls):
    return lambda n: cls in n.classes()


def local(url):
    return url and not re.match(r"^(https?:|mailto:|tel:|data:|//|#)", url)


def resolve(page, url):
    path = unquote(url.split("#")[0].split("?")[0])
    return os.path.normpath(os.path.join(ROOT, os.path.dirname(page), path))


def ids_in(rel):
    return {n.attrs["id"] for n in parse(rel).iter() if "id" in n.attrs}


def style_of(n):
    return (n.attrs.get("style") or "").replace(" ", "")


class TestFoundation(unittest.TestCase):
    def test_html_basics(self):
        for page in existing_pages():
            root = parse(page)
            html = root.find_all(by_tag("html"))[0]
            self.assertEqual(html.attrs.get("lang"), "en", page)
            metas = [m.attrs for m in root.find_all(by_tag("meta"))]
            self.assertTrue(any(m.get("name") == "viewport" for m in metas), page)
            title = root.find_all(by_tag("title"))
            self.assertTrue(title and title[0].all_text().strip(), page)
            self.assertEqual(len(root.find_all(by_tag("h1"))), 1, page)

    def test_assets_resolve(self):
        for page in existing_pages():
            root = parse(page)
            urls = []
            for n in root.iter():
                if n.tag == "img":
                    urls.append(n.attrs.get("src"))
                    for part in (n.attrs.get("srcset") or "").split(","):
                        if part.strip():
                            urls.append(part.strip().split()[0])
                if n.tag in ("link", "a"):
                    urls.append(n.attrs.get("href"))
                if n.tag == "script":
                    urls.append(n.attrs.get("src"))
            for url in urls:
                if not local(url):
                    continue
                target = resolve(page, url)
                self.assertTrue(os.path.exists(target), f"{page}: {url}")
                if "#" in url and url.split("#")[1]:
                    rel = os.path.relpath(target, ROOT).replace(os.sep, "/")
                    self.assertIn(url.split("#")[1], ids_in(rel), f"{page}: {url}")
            own = ids_in(page)
            for a in root.find_all(by_tag("a")):
                href = a.attrs.get("href") or ""
                if href.startswith("#") and len(href) > 1:
                    self.assertIn(href[1:], own, f"{page}: {href}")

    def test_img_attrs(self):
        for page in existing_pages():
            for img in parse(page).find_all(by_tag("img")):
                src = img.attrs.get("src")
                self.assertIn("alt", img.attrs, f"{page}: {src}")
                if img.attrs["alt"] == "":
                    hidden = [img] + list(img.ancestors())
                    self.assertTrue(
                        any(n.attrs.get("aria-hidden") == "true" for n in hidden),
                        f"{page}: empty alt on visible {src}",
                    )
                self.assertIn("width", img.attrs, f"{page}: {src}")
                self.assertIn("height", img.attrs, f"{page}: {src}")

    def test_no_modules_no_fetch(self):
        for page in existing_pages():
            self.assertNotIn('type="module"', read(page), page)
        for js in files("js/**/*.js"):
            src = read(js)
            self.assertNotIn("fetch(", src, js)
            self.assertIsNone(re.search(r"^\s*import\s", src, re.M), js)

    def test_no_emoji(self):
        emoji = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]")
        for f in existing_pages() + files("css/**/*.css") + files("js/**/*.js"):
            m = emoji.search(read(f))
            self.assertIsNone(m, f"{f}: {m and repr(m.group())}")

    def test_banned_css(self):
        for css in files("css/**/*.css"):
            self.assertNotIn("backdrop-filter", read(css), css)

    def test_tokens(self):
        css = read("css/base.css").lower()
        for token, value in {
            "--mat": "#1f4a3d",
            "--mat-line": "#3e6b5c",
            "--paper": "#efe6d2",
            "--ink": "#1c1a16",
            "--sindoor": "#c8261e",
            "--haldi": "#e4b021",
        }.items():
            self.assertRegex(css, re.escape(token) + r"\s*:\s*" + re.escape(value), token)

    def test_durations(self):
        decl = re.compile(r"(transition|animation|[\w-]*-duration|[\w-]*-delay)\s*:([^;}]*)")
        num = re.compile(r"(?<![\w.-])(\d*\.?\d+)(ms|s)\b")
        for css in files("css/**/*.css"):
            for m in decl.finditer(read(css)):
                for val, unit in num.findall(m.group(2)):
                    ms = float(val) * (1 if unit == "ms" else 1000)
                    self.assertLessEqual(ms, 1200, f"{css}: {m.group(0).strip()}")
        js_num = re.compile(r"(?:setTimeout\([^,]+,\s*|duration\s*:\s*)(\d+)")
        for js in files("js/sig/*.js"):
            for val in js_num.findall(read(js)):
                self.assertLessEqual(int(val), 1200, js)

    def test_reduced_motion_blocks(self):
        for css in ["css/base.css"] + files("css/sig/*.css"):
            self.assertRegex(read(css), r"@media\s*\(prefers-reduced-motion:\s*reduce\)", css)


if __name__ == "__main__":
    unittest.main()
