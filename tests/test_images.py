"""Tests for the one-time image prep pipeline (tools/prep_images.py)."""
import os
import re
import sys
import unittest

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
IMG = os.path.join(ROOT, "img")

from prep_images import MAPPING, PDF_MAPPING  # noqa: E402

CUTOUT = re.compile(r"sticker|sketch|mockup|wordmark|polaroid|collage")


def out(name, size):
    return os.path.join(IMG, f"{name}-{size}.webp")


ALL_NAMES = sorted(set(MAPPING) | set(PDF_MAPPING)) + ["kura-sticker"]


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

    def test_kura_sticker_has_white_rim(self):
        im = Image.open(out("kura-sticker", 800)).convert("RGBA")
        px = list(im.getdata())
        white = sum(1 for r, g, b, a in px if r > 240 and g > 240 and b > 240 and a > 200)
        self.assertGreaterEqual(white / len(px), 0.03)

    def test_originals_untouched(self):
        entries = os.listdir(os.path.join(ROOT, "assets"))
        self.assertIn("portfolio.pdf", entries)
        self.assertEqual(len(entries), 84)


if __name__ == "__main__":
    unittest.main()
