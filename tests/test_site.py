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
                rel_target = os.path.relpath(target, ROOT).replace(os.sep, "/")
                if rel_target in PAGES and not os.path.exists(target):
                    continue  # planned page not built yet; test_all_pages_exist covers it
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


class TestBench(unittest.TestCase):
    def setUp(self):
        self.root = parse("index.html")

    def test_bench_objects(self):
        objs = self.root.find_all(lambda n: n.tag == "a" and "bench-object" in n.classes())
        self.assertEqual([o.attrs.get("href") for o in objs], [f"work/{s}.html" for s in SLUGS])
        for i, (o, slug) in enumerate(zip(objs, SLUGS), start=1):
            imgs = o.find_all(by_tag("img"))
            self.assertTrue(any(f"view-transition-name:vt-{slug}" in style_of(im) for im in imgs), slug)
            tags = o.find_all(has_class("tag"))
            self.assertTrue(tags and tags[0].all_text().strip().startswith(f"0{i}/"), slug)

    def test_bench_sections(self):
        ids = ids_in("index.html")
        for sec in ("work", "about", "contact"):
            self.assertIn(sec, ids)

    def test_about_content(self):
        about = [n for n in self.root.iter() if n.attrs.get("id") == "about"][0].all_text()
        for s in ("Footwear Design & Development Institute", "THE PAR LIFE", "VERO MODA", "AVARTH", "Rhino"):
            self.assertIn(s, about)

    def test_intro_and_about_are_one_section(self):
        # merged at the owner's request: photo, wordmark, name and CV share one sheet, before the work
        sheet = [n for n in self.root.iter() if n.attrs.get("id") == "about"][0]
        self.assertEqual(len(sheet.find_all(by_tag("h1"))), 1)
        self.assertTrue(sheet.find_all(has_class("polaroid")))
        self.assertEqual(len(self.root.find_all(has_class("sheet"))), 1)
        ids = [n.attrs["id"] for n in self.root.iter() if n.attrs.get("id")]
        self.assertLess(ids.index("about"), ids.index("work"))

    def test_contact_links_are_real(self):
        contact = [n for n in self.root.iter() if n.attrs.get("id") == "contact"][0]
        hrefs = {a.attrs.get("href") for a in contact.find_all(by_tag("a"))}
        for href in (
            "mailto:ramashahane78149@gmail.com",
            "tel:+917744092308",
            "https://www.linkedin.com/in/rama-shahane-816487392/",
            "https://www.instagram.com/ramaa.s14/",
        ):
            self.assertIn(href, hrefs)
        self.assertNotIn("data-placeholder", read("index.html"))
        self.assertNotIn("example.com", read("index.html"))
        self.assertNotIn("your-handle", read("index.html"))

    def test_eager_image_weight(self):
        total = 0
        for img in self.root.find_all(by_tag("img")):
            if img.attrs.get("loading") != "lazy":
                total += os.path.getsize(resolve("index.html", img.attrs["src"]))
        self.assertLessEqual(total, 900 * 1024)


SECTIONS = ["problem", "concept", "ideation", "process", "final"]


def project_pages():
    return [p for p in existing_pages() if p.startswith("work/")]


class TestProjects(unittest.TestCase):
    def test_project_contract(self):
        for page in project_pages():
            slug = page[len("work/"):-len(".html")]
            root = parse(page)
            body = root.find_all(by_tag("body"))[0]
            self.assertEqual(body.attrs.get("data-project"), slug, page)
            self.assertIn("--accent:", style_of(body), page)

            hero = root.find_all(has_class("project-hero"))
            self.assertTrue(hero, page)
            # the hero image, or the animated stage that stands in for it
            vt = [n for n in hero[0].iter() if f"view-transition-name:vt-{slug}" in style_of(n)]
            self.assertEqual(len(vt), 1, page)

            order = [n.attrs["id"] for n in root.iter() if n.tag == "section" and n.attrs.get("id") in SECTIONS + ["materials"]]
            # ideation and process may be merged or dropped, but at least one stays, and the order holds
            expected = [s for s in SECTIONS if s in order]
            self.assertEqual(order, expected, page)
            for s in ("problem", "concept", "final"):
                self.assertIn(s, order, page)
            self.assertTrue({"ideation", "process"} & set(order), page)

            i = SLUGS.index(slug)
            nav = root.find_all(has_class("project-nav"))[0]
            back = nav.find_all(has_class("back"))[0]
            nxt = nav.find_all(has_class("next"))[0]
            self.assertEqual(back.attrs.get("href"), "../index.html#work", page)
            self.assertEqual(nxt.attrs.get("href"), f"{SLUGS[(i + 1) % len(SLUGS)]}.html", page)

            hrefs = [n.attrs.get("href") for n in root.find_all(by_tag("link"))]
            srcs = [n.attrs.get("src") for n in root.find_all(by_tag("script"))]
            for need in ("../css/base.css", "../css/project.css"):
                self.assertIn(need, hrefs, page)
            self.assertIn("../js/core.js", srcs, page)

    def test_lightbox_markup(self):
        for page in project_pages():
            for n in parse(page).iter():
                if "data-lightbox" in n.attrs:
                    self.assertEqual(n.tag, "a", page)
                    self.assertTrue(n.attrs.get("href", "").endswith("-1600.webp"), f"{page}: {n.attrs.get('href')}")
                    self.assertTrue(n.find_all(by_tag("img")), page)

    def test_mycela_content(self):
        if not os.path.exists(os.path.join(ROOT, "work/mycela.html")):
            self.fail("work/mycela.html missing")
        text = parse("work/mycela.html").all_text()
        self.assertIn("Conventional bag designs often rely on familiar shapes", text)
        self.assertIn("mushroom-inspired leather bag collection", text)
        self.assertNotIn("CONEPT", read("work/mycela.html"))

    def test_mycela_hero_is_bag_only(self):
        root = parse("work/mycela.html")
        hero = root.find_all(has_class("project-hero"))[0]
        imgs = hero.find_all(by_tag("img"))
        self.assertEqual(len(imgs), 1)
        self.assertIn("mycela-hero-cutout-800.webp", imgs[0].attrs.get("src", ""))
        self.assertIn("bag-cutout", imgs[0].attrs.get("class", ""))
        css, js = read("css/sig/mycela.css"), read("js/sig/mycela.js")
        data = read("js/sig/mycela-panels.js")
        self.assertNotIn("--bag-o", css + js)  # the scroll fade is gone
        # the entrance is stitched panels now; no gill strands or spore print left behind
        for gone in ("gill", "spore"):
            self.assertNotIn(gone, css + js)
        self.assertIn("bag-panels", css)
        # panels clip the photo; nothing reads pixels back (blocked when opened from disk)
        self.assertNotIn("getImageData", js + data)
        # the hero sits in a scroll track so it can hold while the bag is stitched
        node, in_track = hero.parent, False
        while node is not None:
            in_track = in_track or "hero-track" in node.classes()
            node = node.parent
        self.assertTrue(in_track, "the hero is not inside .hero-track")
        # the traced panel data loads before the script that uses it, both deferred
        srcs = [(sc.attrs.get("src", ""), "defer" in sc.attrs) for sc in root.find_all(by_tag("script"))]
        names = [src for src, _ in srcs]
        self.assertIn("../js/sig/mycela-panels.js", names)
        self.assertLess(names.index("../js/sig/mycela-panels.js"), names.index("../js/sig/mycela.js"))
        self.assertTrue(all(d for src, d in srcs if src.startswith("../js/sig/mycela")))
        # the photo is hidden only while JS shows the panels, so no-JS shows the bag
        hidden = [sel for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css)
                  if "bag-cutout" in sel and re.search(r"opacity\s*:\s*0\s*[;}]?", body + ";") and "opacity: 1" not in body]
        self.assertTrue(hidden)
        for sel in hidden:
            self.assertIn("js-panels", sel)
            self.assertNotIn("is-done", sel)

    def test_orika_content(self):
        self.assertTrue(os.path.exists(os.path.join(ROOT, "work/orika.html")), "work/orika.html missing")
        root = parse("work/orika.html")
        text = root.all_text()
        self.assertIn("Conventional cases occupy a fixed amount of space", text)
        self.assertIn("Yoshimura", text)
        stage = root.find_all(has_class("fold-stage"))
        self.assertEqual(len(stage), 1)
        frames = stage[0].find_all(has_class("fold-frame"))
        self.assertEqual(len(frames), 3)
        srcs = [f.attrs.get("src", "") for f in frames]
        for i in (1, 2, 3):
            self.assertTrue(any(f"orika-compress-{i}-" in s for s in srcs), i)
        self.assertTrue(stage[0].find_all(has_class("fold-panel")))

    def test_avanti_content(self):
        self.assertTrue(os.path.exists(os.path.join(ROOT, "work/avanti.html")), "work/avanti.html missing")
        src = read("work/avanti.html")
        root = parse("work/avanti.html")
        text = root.all_text()
        for s in ("Internship project", "brief by Avarth", "truck art", "playing cards", "matchboxes"):
            self.assertIn(s, text)
        # hero: the truck-art dieline folds into the box
        self.assertFalse(root.find_all(has_class("unbox")))
        self.assertFalse(root.find_all(has_class("lid")))
        self.assertFalse(root.find_all(has_class("fan")))
        stage = root.find_all(has_class("fold-stage"))
        self.assertEqual(len(stage), 1)
        faces = stage[0].find_all(lambda n: n.tag == "img" and "fold-face" in n.classes())
        self.assertEqual(len(faces), 1)
        self.assertIn("avanti-dieline-face", faces[0].attrs.get("src", ""))
        self.assertEqual(len(stage[0].find_all(has_class("fold-wall"))), 4)
        # it ends on the folded box itself, not on the mockup photo
        self.assertFalse(stage[0].find_all(lambda n: n.tag == "img" and "avanti-final-box" in n.attrs.get("src", "")))
        scene = stage[0].find_all(has_class("fold-scene"))[0]
        self.assertEqual(scene.attrs.get("role"), "img")
        self.assertIn("Take your time", scene.attrs.get("aria-label", ""))
        hero = root.find_all(has_class("project-hero"))[0]
        self.assertTrue(hero.find_all(lambda n: n.tag == "button" and "fold-replay" in n.classes()))
        hrefs = [a.attrs.get("href") for a in hero.find_all(lambda n: n.tag == "a")]
        for t in ("#route-truck", "#route-cards", "#route-box"):
            self.assertIn(t, hrefs)
        ids = ids_in("work/avanti.html")
        for t in ("route-truck", "route-cards", "route-box"):
            self.assertIn(t, ids)
        self.assertIn("avanti-sketch-cards", src)
        self.assertNotIn("cards1", src)

    def test_ignis_content(self):
        self.assertTrue(os.path.exists(os.path.join(ROOT, "work/ignis.html")), "work/ignis.html missing")
        src = read("work/ignis.html")
        root = parse("work/ignis.html")
        text = root.all_text()
        self.assertIn("volcanic eruptions", text)
        self.assertIn("Conventional jewellery often relies on predictable", text)
        ids = ids_in("work/ignis.html")
        for g in ("ideation-ring", "ideation-earring", "ideation-bracelet", "ideation-nosepin"):
            self.assertIn(g, ids)
        for f in ("nosepin-studio", "earring-worn", "ring", "bracelet", "nosepin"):
            self.assertIn(f"ignis-final-{f}-", src)
        # the studio shot is the nose pin (same piece as the worn nose pin photo), not an earring
        self.assertNotRegex(src, r"ignis-final-earring-(800|1600)")
        for n in root.iter():
            href = n.attrs.get("src", "") + n.attrs.get("href", "")
            if "nosepin" in href:
                label = (n.attrs.get("alt", "") + n.attrs.get("aria-label", "")).lower()
                self.assertNotIn("earring", label, href)

    def test_ignis_forge_hero(self):
        root = parse("work/ignis.html")
        hero = root.find_all(has_class("project-hero"))[0]
        self.assertFalse(hero.find_all(has_class("lava-stage")), "old lava hero still there")
        stages = hero.find_all(has_class("forge-stage"))
        self.assertEqual(len(stages), 1)
        stage = stages[0]
        self.assertIn("vt-ignis", stage.attrs.get("style", ""))
        svg = [n for n in stage.iter() if n.tag == "svg" and "forge" in n.classes()][0]
        self.assertEqual(svg.attrs.get("role"), "img")
        self.assertIn("nose pin", svg.attrs.get("aria-label", ""))
        hrefs = [n.attrs.get("href", "") for n in svg.iter() if n.tag == "image"]
        self.assertTrue(any("ignis-final-nosepin-studio-" in h for h in hrefs))
        self.assertTrue(any("ignis-nosepin-cutout-" in h for h in hrefs))
        final = [n for n in svg.iter() if n.tag == "image" and "forge-final" in n.classes()]
        self.assertTrue(final and "ignis-nosepin-cutout-" in final[0].attrs.get("href", ""), "ends on the owner's cutout")
        self.assertTrue([n for n in svg.iter() if n.tag == "filter" and n.attrs.get("id") == "goo"])
        self.assertTrue(svg.find_all(has_class("forge-ingot")))
        wire = [n for n in svg.iter() if n.tag == "path" and "forge-wire" in n.classes()]
        self.assertTrue(wire and wire[0].attrs.get("pathlength", wire[0].attrs.get("pathLength")) == "1")
        self.assertTrue(svg.find_all(has_class("forge-stone")))
        self.assertGreaterEqual(len(svg.find_all(has_class("forge-glint"))), 8)
        self.assertTrue(hero.find_all(lambda n: n.tag == "button" and "forge-replay" in n.classes()))

    def test_kura_content(self):
        self.assertTrue(os.path.exists(os.path.join(ROOT, "work/kura-kura.html")), "work/kura-kura.html missing")
        root = parse("work/kura-kura.html")
        text = root.all_text()
        for s in ("turtle", "Lack of designated footwear storage", "Conventional backpacks have fixed structures"):
            self.assertIn(s, text)
        problem = [n for n in root.iter() if n.attrs.get("id") == "problem"][0]
        heads = [h.all_text().strip() for h in problem.find_all(by_tag("h3"))]
        self.assertEqual(heads, ["Backpack", "Shoe bag"])
        self.assertEqual(len(problem.find_all(by_tag("ul"))), 2)
        self.assertFalse([n for n in root.iter() if n.attrs.get("id") == "materials"], "materials left the brief")
        # the owner's sequence: hero, problem, concept, ideation, the collection, then the scroll animation
        order = [n.attrs["id"] for n in root.iter() if n.tag == "section" and n.attrs.get("id")]
        self.assertEqual(order, ["problem", "concept", "ideation", "final", "shell"])
        concept = [n for n in root.iter() if n.attrs.get("id") == "concept"][0]
        self.assertTrue([i for i in concept.find_all(by_tag("img")) if "kura-moodboard-" in i.attrs.get("src", "")])
        ideation = [n for n in root.iter() if n.attrs.get("id") == "ideation"][0]
        srcs = [i.attrs.get("src", "") for i in ideation.find_all(by_tag("img"))]
        self.assertEqual(sum("kura-sketch-" in s for s in srcs), 3)
        self.assertEqual(sum("kura-mockup-" in s for s in srcs), 7)
        # ideation splits by bag, backpack first, grouped as in the portfolio's process pages (26 and 28)
        self.assertFalse(ideation.find_all(lambda n: "data-stitch" in n.attrs or "stitch-layer" in n.classes()),
                         "no stitch lines in ideation")
        self.assertEqual([h.all_text().strip() for h in ideation.find_all(by_tag("h3"))], ["Backpack", "Shoe bag"])
        groups = {}
        for gid in ("ideation-backpack", "ideation-shoebag"):
            box = [n for n in ideation.iter() if n.attrs.get("id") == gid]
            self.assertEqual(len(box), 1, gid)
            groups[gid] = " ".join(i.attrs.get("src", "") for i in box[0].find_all(by_tag("img")))
        for name in ("sketch-backpack-1", "sketch-backpack-2", "mockup-calico-1", "mockup-calico-2"):
            self.assertIn("kura-%s-" % name, groups["ideation-backpack"])
            self.assertNotIn("kura-%s-" % name, groups["ideation-shoebag"])
        for name in ("sketch-shoe", "mockup-paper-1", "mockup-paper-2", "mockup-paper-3", "mockup-paper-4",
                     "mockup-calico-3"):
            self.assertIn("kura-%s-" % name, groups["ideation-shoebag"])
            self.assertNotIn("kura-%s-" % name, groups["ideation-backpack"])
        final =[n for n in root.iter() if n.attrs.get("id") == "final"][0]
        self.assertEqual(final.find_all(has_class("section-label"))[0].all_text().strip(), "The collection")
        self.assertEqual([h.all_text().strip() for h in final.find_all(by_tag("h3"))], ["The shoe bag", "The backpack"])
        fsrcs = " ".join(i.attrs.get("src", "") for i in final.find_all(by_tag("img")))
        for k in (1, 2, 3):
            self.assertIn("kura-model-%d-" % k, fsrcs)
        self.assertIn("kura-final-shoes-", fsrcs)
        hero = root.find_all(has_class("project-hero"))[0]
        self.assertFalse(hero.find_all(has_class("shell-stage")), "the scroll animation moved out of the hero")
        stage = root.find_all(has_class("shell-stage"))
        self.assertEqual(len(stage), 1)
        self.assertTrue([a for a in stage[0].ancestors() if a.attrs.get("id") == "shell"])
        frames = stage[0].find_all(has_class("fold-frame"))
        self.assertEqual([("kura-fold-%d-" % k) in frames[k - 1].attrs.get("src", "") for k in (1, 2, 3)], [True] * 3)


class TestSite(unittest.TestCase):
    def test_all_pages_exist(self):
        for p in PAGES:
            self.assertTrue(os.path.exists(os.path.join(ROOT, p)), p)

    def test_view_transitions(self):
        css = read("css/base.css")
        self.assertRegex(css, r"@view-transition\s*\{\s*navigation:\s*auto;?\s*\}")
        index_names = set(re.findall(r"view-transition-name:\s*(vt-[\w-]+)", read("index.html")))
        self.assertEqual(index_names, {f"vt-{s}" for s in SLUGS})
        for name in index_names:
            pages = [p for p in PAGES[1:] if re.search(r"view-transition-name:\s*%s\b" % re.escape(name), read(p))]
            self.assertEqual(len(pages), 1, name)

    def test_next_chain(self):
        seen, page = [], "work/mycela.html"
        for _ in range(len(SLUGS)):
            seen.append(page)
            nxt = parse(page).find_all(has_class("next"))[0].attrs["href"]
            page = "work/" + nxt
        self.assertEqual(page, "work/mycela.html")
        self.assertEqual(sorted(seen), sorted(PAGES[1:]))

    def test_cdn_script_does_not_block_site_scripts(self):
        # a deferred CDN script holds back DOMContentLoaded and every script after it
        for p in PAGES:
            tags = re.findall(r"<script\b[^>]*cdn\.jsdelivr\.net[^>]*>", read(p))
            self.assertTrue(tags, p)
            for t in tags:
                self.assertRegex(t, r"\basync\b", p)
                self.assertNotRegex(t, r"\bdefer\b", p)

    def test_scroll_readouts_are_not_live_regions(self):
        # readouts rewritten on every scroll frame must not be announced by screen readers
        for p in PAGES:
            for tag in re.findall(r"<output\b[^>]*>", read(p)):
                self.assertIn('aria-live="off"', tag, p)
            for m in re.finditer(r"<[^>]*\b(?:fold-volume|shell-state)\b[^>]*>", read(p)):
                self.assertNotRegex(m.group(0), r"aria-live=\"(polite|assertive)\"|role=\"status\"", p)
            self.assertNotRegex(read(p), r"<output\b(?![^>]*aria-live=\"off\")", p)


if __name__ == "__main__":
    unittest.main()
