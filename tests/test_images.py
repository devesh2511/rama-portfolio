"""Tests for the one-time image prep pipeline (tools/prep_images.py)."""
import os
import re
import sys
import unittest

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
IMG = os.path.join(ROOT, "img")

from prep_images import MAPPING, PDF_MAPPING, NOSEPIN_CUT_BOX  # noqa: E402

CUTOUT = re.compile(r"sticker|sketch|mockup|wordmark|polaroid|collage|cutout")


def out(name, size):
    return os.path.join(IMG, f"{name}-{size}.webp")


ALL_NAMES = sorted(set(MAPPING) | set(PDF_MAPPING)) + ["mycela-hero-cutout", "avanti-dieline-face",
                                                    "ignis-nosepin-cutout"]


class TestImages(unittest.TestCase):
    def test_every_mapping_output_exists(self):
        for name in ALL_NAMES:
            for size in (800, 1600):
                self.assertTrue(os.path.exists(out(name, size)), out(name, size))

    def test_widths(self):
        for name in ALL_NAMES:
            w8 = Image.open(out(name, 800)).width
            w16 = Image.open(out(name, 1600)).width
            self.assertLessEqual(w8, 800, name)
            self.assertLessEqual(w16, 1600, name)
            self.assertGreaterEqual(w16, w8, name)

    def test_max_file_size(self):
        for f in os.listdir(IMG):
            if f.endswith(".webp"):
                self.assertLessEqual(os.path.getsize(os.path.join(IMG, f)), 600 * 1024, f)

    def test_cutouts_keep_alpha(self):
        for name in ALL_NAMES:
            if not CUTOUT.search(name):
                continue
            im = Image.open(out(name, 800))
            self.assertEqual(im.mode, "RGBA", name)
            self.assertLess(im.getpixel((0, 0))[3], 20, name)

    def test_ignis_nosepin_cutout(self):
        # the owner's cutout of the studio photo, cropped to a fixed box so the hero SVG can place it in photo coordinates
        im = Image.open(out("ignis-nosepin-cutout", 800))
        x0, y0, x1, y1 = NOSEPIN_CUT_BOX
        self.assertEqual(im.size, (x1 - x0, y1 - y0))
        at = lambda x, y: im.getpixel((x - x0, y - y0))[3]  # alpha at a point of the 774x1135 photo
        self.assertGreater(at(444, 652), 240)   # the carnelian
        self.assertGreater(at(330, 660), 240)   # solid body left of the stone (grey silver, felt-like)
        self.assertGreater(at(560, 450), 240)   # the top lobe
        self.assertGreater(at(426, 390), 200)   # the hook wire
        self.assertLess(at(330, 480), 10)       # felt under the hook's arch
        self.assertLess(at(300, 760), 10)       # floor shadow under the band
        self.assertLess(at(540, 700), 10)       # felt right of the bezel

    def test_avanti_dieline_face(self):
        im = Image.open(out("avanti-dieline-face", 800)).convert("RGB")
        w, h = im.size
        self.assertLessEqual(abs(w - h), 2)
        self.assertTrue(all(c > 225 for c in im.getpixel((8, 8))), im.getpixel((8, 8)))  # cream border, no maroon wall
        self.assertFalse(all(c > 225 for c in im.getpixel((w // 2, h // 2))))  # the AVARTH plate

    def test_avanti_base_wrapper_details_unreadable(self):
        # the company details on each base wrapper are blurred: no sharp text edges left in the box
        from PIL import ImageFilter
        from prep_images import DIELINE_REDACT
        source_widths = {"avanti-dieline-truck": 1986, "avanti-dieline-cards": 1431, "avanti-dieline-box": 1908}
        self.assertEqual(set(DIELINE_REDACT), set(source_widths))
        for name, box in DIELINE_REDACT.items():
            im = Image.open(out(name, 1600)).convert("L")
            k = im.width / source_widths[name]
            pad = 10  # skip the feathered rim
            # edges over the whole sheet, then cropped: filtering a crop lights up its own border
            edges = im.filter(ImageFilter.FIND_EDGES).crop(
                (round(box[0] * k) + pad, round(box[1] * k) + pad, round(box[2] * k) - pad, round(box[3] * k) - pad))
            sharp = edges.point(lambda v: 255 if v > 100 else 0).histogram()[255]  # crisp text gives thousands
            self.assertLess(sharp, 20, name)

    def test_mycela_cutout_is_bag_only(self):
        im = Image.open(out("mycela-hero-cutout", 800)).convert("RGBA")
        w, h = im.size
        # fractions are of the trimmed cutout's width/height
        self.assertLess(im.getpixel((int(w * .50), int(h * .26)))[3], 20)  # hole inside the handle
        self.assertGreater(im.getpixel((int(w * .30), int(h * .75)))[3], 235)  # teal body
        self.assertGreater(im.getpixel((int(w * .62), int(h * .55)))[3], 235)  # pleated panel
        self.assertLess(im.getpixel((2, h - 2))[3], 20)  # bottom-left corner, no floor
        self.assertLess(im.getpixel((w - 3, h - 2))[3], 20)  # bottom-right corner, no floor

    def test_kura_sticker_is_black_backpack(self):
        im = Image.open(out("kura-sticker", 800)).convert("RGBA")
        w, h = im.size
        self.assertLess(w, h)  # portrait backpack, not the old landscape oval
        self.assertLess(im.getpixel((w - 3, 3))[3], 20)  # top-right corner is clear
        r, g, b, a = im.getpixel((int(w * .45), int(h * .55)))  # body of the bag
        self.assertGreater(a, 235)
        self.assertLess(max(r, g, b), 60)

    def test_originals_untouched(self):
        entries = os.listdir(os.path.join(ROOT, "assets"))
        self.assertIn("portfolio.pdf", entries)
        self.assertEqual(len(entries), 84)


if __name__ == "__main__":
    unittest.main()
