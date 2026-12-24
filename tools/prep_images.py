"""One-time image prep: writes optimized WebP copies of assets/ into img/.

Run:  python tools/prep_images.py
Originals in assets/ are only read, never written.
"""
import os
from collections import deque

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets")
OUT = os.path.join(ROOT, "img")
SIZES = (800, 1600)
MAX_BYTES = 600 * 1024

WA = "WhatsApp Image 2026-12-"

MAPPING = {
    # home
    "home-polaroid": "polaroidimage.png",
    "home-wordmark": "homesketch.png",
    "home-sketch-collage": "grafitiisketch.png",
    # 1. Mycela
    "mycela-moodboard": "5.png",
    "mycela-sketch-1": "bag id1.png",
    "mycela-sketch-2": "bag id2.png",
    "mycela-sketch-3": "bag id3.png",
    "mycela-sketch-4": "bag id4.png",
    "mycela-sticker": "bag sticker.png",
    "mycela-process-bench": "1d908f6a-ce8e-443f-b0b8-43e2bebc4366.jpeg",
    "mycela-process-2": "portfolio (3).png",
    "mycela-process-3": "portfolio (6).png",
    "mycela-process-pieces": "5e2752da-3431-4580-9d5d-e0984281eaac.jpeg",
    "mycela-final-lifestyle": "portfolio (7).png",
    "mycela-final-hobo": "portfolio (9).png",
    "mycela-final-soil": "20261204_133832.jpg.jpeg",
    "mycela-final-soil-wide": "20261204_133832.jpg.jpeg",  # upright, handle at the top
    "mycela-final-collection": "mycela-collection.jpeg",  # all three bags together
    "mycela-swatch-yellow": "portfolio (4).png",
    "mycela-swatch-green": "portfolio (5).png",
    "mycela-swatch-cream": "portfolio (8).png",
    # 2. Orika
    "orika-moodboard": "2.png",
    "orika-sticker": "Orika sticker.png",
    "orika-final": "portfolio (10).png",
    "orika-hero-cutout": "orika-final-cutout.png",  # portfolio (10) with wall and table removed (rembg u2net)
    "orika-sketch-1": "cac432c9-db03-4f64-ab52-f71282b50a93-cutout.png",
    "orika-sketch-2": "94d1df30-8b84-41ac-ba85-2749d3819264-cutout.png",
    "orika-sketch-3": "image-cutout (1).png",
    "orika-process-pleating": WA + "09 at 19.08.27 (1).jpeg",
    "orika-process-diamonds": WA + "09 at 19.08.27.jpeg",
    "orika-process-strips": "portfolio (2).png",
    "orika-mockup-paper": "876ffdd9-4dbe-470a-b438-383bae2ca4a4-cutout.png",
    "orika-mockup-crumple-1": "0b479d66-b06a-4aa0-bf81-e90f8923beb6-cutout (1).png",
    "orika-mockup-crumple-2": "2d7620d0-4044-43bf-b987-b3978cbf4283-cutout.png",
    "orika-mockup-crumple-3": "image-cutout.png",
    "orika-compress-1": "20261204_150258.jpg.jpeg",
    "orika-compress-2": "20261204_150313.jpg.jpeg",
    "orika-compress-3": "20261204_150323.jpg.jpeg",
    # 3. Avanti
    "avanti-moodboard": "4.png",
    "avanti-sticker": "Packaging sticker_Layer 1.png",
    "avanti-sketch-truck-1": "truck1.png",
    "avanti-sketch-truck-2": "truck2.png",
    "avanti-sketch-cards": "crds1.png",
    "avanti-sketch-cards-2": "portfolio (38).png",  # court-card faces, top cover net and inside box
    "avanti-sketch-box-1": "box1.png",
    "avanti-sketch-box-2": "box2.png",
    "avanti-final-box": "portfolio (11).png",
    "avanti-final-trio": WA + "06 at 20.33.18.jpeg",
    # 4. Ignis
    "ignis-moodboard": "6.png",
    "ignis-sticker": "jewelry sticker.png",
    "ignis-sketch-ring-1": "ring id1.png",
    "ignis-sketch-ring-2": "ring id2.png",
    "ignis-sketch-earring-1": "jewelry earring id.png",
    "ignis-sketch-earring-2": "jewelry earring id2.png",
    "ignis-sketch-bracelet-1": "bracelet id1.png",
    "ignis-sketch-bracelet-2": "bracelet id2.png",
    "ignis-sketch-nosepin-1": "nath id1.png",
    "ignis-sketch-nosepin-2": "nath id2.png",
    "ignis-final-nosepin-studio": "portfolio (12).png",  # the nose pin on grey felt (not an earring)
    "ignis-final-earring-worn": "portfolio (13).png",
    "ignis-final-ring": "portfolio (14).png",
    "ignis-final-bracelet": "portfolio (15).png",
    "ignis-final-nosepin": "portfolio (16).png",
    # 5. Kura Kura
    "kura-sticker": "Harmonium sticker.png",
    "kura-sketch-backpack-1": "bagpack id1.png",
    "kura-sketch-backpack-2": "bagpack id2.png",
    "kura-sketch-shoe": "shoe id1.png",
    "kura-model-1": WA + "20 at 00.49.43.jpeg",
    "kura-model-2": WA + "20 at 00.49.44.jpeg",
    "kura-model-3": WA + "20 at 00.50.38 (1).jpeg",
    "kura-model-4": WA + "20 at 00.50.38.jpeg",
    "kura-fold-1": "portfolio (28).png",
    # hero: portfolio (28) / PDF p29 X7 with the wall and the lower hand removed (rembg birefnet-general),
    # arm and strap faded where they leave the frame
    "kura-hero-cutout": "portfolio (28)-cutout.png",
    "kura-fold-2": "portfolio (29).png",
    "kura-fold-3": "portfolio (30).png",
    "kura-final-wide": "portfolio (31).png",
    "kura-final-shoes": "portfolio (32).png",
    "kura-moodboard": "inspiration board - kura kura.png",
    # ideation cutouts (owner-supplied transparent PNGs): calico toiles and paper fold studies
    "kura-mockup-calico-1": "0b479d66-b06a-4aa0-bf81-e90f8923beb6-cutout (1).png",
    "kura-mockup-calico-2": "2d7620d0-4044-43bf-b987-b3978cbf4283-cutout.png",
    "kura-mockup-calico-3": "image-cutout.png",
    "kura-mockup-paper-1": "image-cutout (1).png",
    "kura-mockup-paper-2": "cac432c9-db03-4f64-ab52-f71282b50a93-cutout.png",
    "kura-mockup-paper-3": "94d1df30-8b84-41ac-ba85-2749d3819264-cutout.png",
    "kura-mockup-paper-4": "876ffdd9-4dbe-470a-b438-383bae2ca4a4-cutout.png",
}
for i, n in enumerate(range(17, 28), start=1):
    MAPPING[f"kura-mat-{i:02d}"] = f"portfolio ({n}).png"

# Higher-resolution originals embedded in assets/portfolio.pdf: name -> (page, image name).
# These override MAPPING entries with the same name; ignis-render-* are extra.
PDF_MAPPING = {
    "mycela-process-glue": (8, "X4.jpg"),
    "orika-process-fitting": (14, "X7.jpg"),
    # Avanti ideation: each route's flat dieline sheet (bottom box, top box and base wrappers)
    "avanti-dieline-truck": (17, "X10.png"),
    "avanti-dieline-cards": (18, "X10.png"),
    "avanti-dieline-box": (19, "X4.png"),
    "ignis-final-earring-worn": (22, "X4.png"),
    "ignis-final-ring": (22, "X13.png"),
    "ignis-final-bracelet": (23, "X4.png"),
    "ignis-final-nosepin": (23, "X12.png"),
    "ignis-render-1": (22, "X6.png"),
    "ignis-render-2": (22, "X12.png"),
    "ignis-render-3": (23, "X6.png"),
    "ignis-render-4": (23, "X13.png"),
    "kura-fold-1": (29, "X7.png"),
    "kura-fold-2": (29, "X6.png"),
    "kura-fold-3": (29, "X4.png"),
    "kura-final-wide": (30, "X6.png"),
    "kura-final-shoes": (30, "X4.png"),
}

# Labels for the Kura Kura materials flat-lay (read by the page builder).
MATERIAL_LABELS = {
    "kura-mat-01": "reinforcement board",
    "kura-mat-02": "open-end zipper",
    "kura-mat-03": "outer canvas",
    "kura-mat-04": "foam padding",
    "kura-mat-05": "twill lining",
    "kura-mat-06": "slider buckle",
    "kura-mat-07": "nylon webbing",
    "kura-mat-08": "magnetic snap",
    "kura-mat-09": "D-ring",
    "kura-mat-10": "magnetic snap, small",
    "kura-mat-11": "swivel hook",
}

KEEP_ALPHA = ("sticker", "sketch", "mockup", "wordmark", "polaroid", "collage", "cutout")

# The Mycela sketch scans are landscape pages saved sideways: turn them counter-clockwise.
ROTATE_CCW = {"mycela-sketch-1", "mycela-sketch-2", "mycela-sketch-3", "mycela-sketch-4"}

# Photos that need turning clockwise after EXIF orientation is applied.
ROTATE_CW = {"mycela-final-soil-wide"}

# Scanner dirt on those pages (corner blotches, page-edge bars), as fractions (x0, y0, x1, y1)
# of the page after rotating. Only empty margins are listed, never drawing.
SCAN_JUNK = {
    "mycela-sketch-1": [(0.70, 0.73, 0.79, 0.80), (0.21, 0.765, 0.278, 0.80)],
    "mycela-sketch-2": [(0.11, 0.10, 0.125, 0.17), (0.10, 0.905, 0.90, 0.94), (0.84, 0.875, 0.90, 0.94)],
    "mycela-sketch-3": [(0.57, 0.105, 0.88, 0.13), (0.74, 0.84, 0.88, 0.90)],
    "mycela-sketch-4": [(0.07, 0.915, 0.45, 0.95), (0.89, 0.92, 0.93, 0.95)],
}

# The headphones figure above the lettering in homesketch.png, left out of the hero at the owner's request.
# Fractional boxes like SCAN_JUNK, stepped around the letter tops.
WORDMARK_FIGURE = [
    (0.147, 0, 0.363, 0.312), (0.158, 0.31, 0.363, 0.3525), (0.325, 0.35, 0.363, 0.357),
    (0.158, 0.35, 0.24, 0.372), (0.158, 0.37, 0.21, 0.400),
]


def erase_junk(im, boxes):
    """Make the given fractional boxes fully transparent."""
    alpha = im.getchannel("A")
    draw = ImageDraw.Draw(alpha)
    for x0, y0, x1, y1 in boxes:
        draw.rectangle([x0 * im.width, y0 * im.height, x1 * im.width, y1 * im.height], fill=0)
    im.putalpha(alpha)
    return im


def knockout_white(im):
    """Turn near-white paper into transparency (L>=245 clear, L<=215 solid)."""
    im = im.convert("RGBA")
    ramp = im.convert("L").point(
        lambda v: 0 if v >= 245 else 255 if v <= 215 else int((245 - v) * 255 / 30)
    )
    im.putalpha(ImageChops.multiply(im.getchannel("A"), ramp))
    return im


def make_sticker(im, rim_px):
    """Die-cut sticker: white rim from dilated alpha, plus a soft drop shadow."""
    im = knockout_white(im)
    pad = rim_px * 2 + 12
    canvas_size = (im.width + pad * 2, im.height + pad * 2)
    alpha = Image.new("L", canvas_size, 0)
    alpha.paste(im.getchannel("A"), (pad, pad))
    alpha = alpha.point(lambda v: 255 if v > 40 else 0)
    rim = alpha
    k = rim_px if rim_px % 2 else rim_px + 1
    while k > 0:  # MaxFilter is limited in size; apply in chunks
        step = min(k, 15) if min(k, 15) % 2 else min(k, 15) - 1
        rim = rim.filter(ImageFilter.MaxFilter(max(step, 3)))
        k -= step
    rim = rim.filter(ImageFilter.GaussianBlur(1.2)).point(lambda v: 255 if v > 110 else 0)
    shadow = rim.filter(ImageFilter.GaussianBlur(6)).point(lambda v: int(v * 0.25))
    out = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    out.paste(Image.new("RGBA", canvas_size, (28, 26, 22, 255)), (0, 6), shadow)
    out.paste(Image.new("RGBA", canvas_size, (255, 255, 255, 255)), (0, 0), rim)
    out.alpha_composite(im, (pad, pad))
    bbox = out.getchannel("A").getbbox()
    return out.crop(bbox)


def make_bag_cutout(im):
    """Key out the pale studio wall and floor around the Mycela hobo bag ("portfolio (9).png")."""
    rgb = im.convert("RGB")
    a = np.asarray(rgb).astype(np.float32) / 255
    mx, mn = a.max(2), a.min(2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    bg = ((sat < 0.16) & (mx > 0.55)) | ((sat < 0.3) & (mx > 0.8))
    h, w = bg.shape
    # flood-fill the background from the frame edge and from inside the handle hole
    seeds = [(y, x) for x in range(w) for y in (0, h - 1)] + [(y, x) for y in range(h) for x in (0, w - 1)]
    seeds.append((round(h * 250 / 912), round(w * 430 / 862)))
    outside = np.zeros_like(bg)
    queue = deque()
    for y, x in seeds:
        if bg[y, x] and not outside[y, x]:
            outside[y, x] = True
            queue.append((y, x))
    while queue:
        y, x = queue.popleft()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < h and 0 <= nx < w and bg[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True
                queue.append((ny, nx))
    alpha = Image.fromarray((~outside * 255).astype(np.uint8))
    alpha = alpha.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MinFilter(3))
    alpha = np.asarray(alpha.filter(ImageFilter.GaussianBlur(1.2))).copy()
    # the floor shadow touches the bag: clear everything below the yellow bottom rim, column by column
    yellow = (sat > 0.5) & (a[..., 0] > a[..., 2] + 0.25)
    top = round(h * 0.83)
    lowest = np.full(w, -1)
    for x in range(w):
        ys = np.nonzero(yellow[top:, x])[0]
        if len(ys):
            lowest[x] = top + ys.max()
    for x in range(w):
        near = lowest[max(0, x - 6):x + 7]
        near = near[near >= 0]
        alpha[(int(np.median(near)) if len(near) else top) + 1:, x] = 0
    floor = (sat < 0.35) & (mx > 0.6)
    floor[:round(h * 0.94)] = False
    alpha[floor] = 0
    alpha = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(0.7))
    out = rgb.copy()
    out.putalpha(alpha)
    return trim(out)


# The Ignis nose pin cutout for the hero's forge sequence: the owner's cutout of "portfolio (12).png" (same
# 774x1135 framing), cropped to a fixed box so the hero SVG can place it in the photo's own coordinates.
NOSEPIN_CUT_BOX = (20, 375, 612, 765)


def trim(im, margin=0.02):
    """Crop to visible pixels (alpha > 24) plus a small transparent margin."""
    box = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    if not box:
        return im
    m = round(max(im.size) * margin)
    return im.crop((max(0, box[0] - m), max(0, box[1] - m),
                    min(im.width, box[2] + m), min(im.height, box[3] + m)))


def save_sizes(im, name):
    keep_alpha = any(k in name for k in KEEP_ALPHA)
    if not keep_alpha:
        im = im.convert("RGB")
    for size in SIZES:
        w = min(size, im.width)
        h = round(im.height * w / im.width)
        r = im.resize((w, h), Image.LANCZOS) if w != im.width else im.copy()
        path = os.path.join(OUT, f"{name}-{size}.webp")
        while True:
            for q in (80, 70, 60):
                r.save(path, "WEBP", quality=q, method=6)
                if os.path.getsize(path) <= MAX_BYTES:
                    break
            if os.path.getsize(path) <= MAX_BYTES:
                break
            # quality alone is not enough: shrink 15% and retry
            r = r.resize((round(r.width * 0.85), round(r.height * 0.85)), Image.LANCZOS)


# Company details on each Avanti dieline's base wrapper (address, MRP box, customer care contact) are not
# for the portfolio: these boxes, in the PDF image's own pixels, are pixelated and softened away.
DIELINE_REDACT = {
    "avanti-dieline-truck": (1623, 296, 1917, 529),
    "avanti-dieline-cards": (1168, 210, 1386, 384),
    "avanti-dieline-box": (1561, 285, 1845, 510),
}


def redact(im, box, cell=14, feather=8):
    """Pixelate then blur `box` so its text cannot be read or recovered, with feathered edges."""
    im = im.convert("RGB")
    w, h = box[2] - box[0], box[3] - box[1]
    region = im.crop(box)
    region = region.resize((max(1, w // cell), max(1, h // cell)), Image.BOX).resize((w, h), Image.BICUBIC)
    region = region.filter(ImageFilter.GaussianBlur(cell / 2))
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rectangle((feather, feather, w - feather - 1, h - feather - 1), fill=255)
    im.paste(region, box[:2], mask.filter(ImageFilter.GaussianBlur(feather / 2)))
    return im


def pdf_image(reader, page, image_name):
    for im in reader.pages[page - 1].images:
        if im.name == image_name:
            return im.image
    raise KeyError(f"page {page}: {image_name}")


def main(only=None):
    """Process every mapping entry, or only the names given on the command line."""
    os.makedirs(OUT, exist_ok=True)
    pdf_names = [n for n in PDF_MAPPING if not only or n in only]
    if pdf_names:
        import pypdf

        reader = pypdf.PdfReader(os.path.join(SRC, "portfolio.pdf"))
        for name in pdf_names:
            im = pdf_image(reader, *PDF_MAPPING[name])
            if name in DIELINE_REDACT:
                im = redact(im, DIELINE_REDACT[name])
            save_sizes(im, name)
            print("ok", name, "(pdf)")
    for name, src in MAPPING.items():
        if name in PDF_MAPPING or (only and name not in only):
            continue
        im = ImageOps.exif_transpose(Image.open(os.path.join(SRC, src)))
        if "sketch" in name:
            im = knockout_white(im)
        if name in ROTATE_CCW:
            im = im.rotate(90, expand=True)
        if name in ROTATE_CW:
            im = im.rotate(-90, expand=True)
        if name in SCAN_JUNK:
            im = erase_junk(im, SCAN_JUNK[name])
        elif any(k in name for k in KEEP_ALPHA):
            im = im.convert("RGBA")
        if name == "home-wordmark":
            im = erase_junk(im, WORDMARK_FIGURE)
            im = im.crop(im.getchannel("A").getbbox())
        if "sticker" in name or "sketch" in name or "hero-cutout" in name or name.startswith("kura-mockup"):
            im = trim(im)
        save_sizes(im, name)
        print("ok", name)
    if not only or "mycela-hero-cutout" in only:
        src = ImageOps.exif_transpose(Image.open(os.path.join(SRC, "portfolio (9).png")))
        save_sizes(make_bag_cutout(src), "mycela-hero-cutout")
        print("ok mycela-hero-cutout")
    if not only or "ignis-nosepin-cutout" in only:
        src = Image.open(os.path.join(SRC, "portfolio (12)-cutout.png")).convert("RGBA")
        save_sizes(src.crop(NOSEPIN_CUT_BOX), "ignis-nosepin-cutout")
        print("ok ignis-nosepin-cutout")
    if not only or "avanti-dieline-face" in only:
        # Label face of the truck-art "Top Box Wrapper" dieline (PDF p.17), twice the size of assets/avarth/portfolio (37).png.
        import pypdf

        wrap = pdf_image(pypdf.PdfReader(os.path.join(SRC, "portfolio.pdf")), 17, "X10.png").convert("RGB")
        face = wrap.crop((999, 298, 1290, 590))
        save_sizes(face.resize((face.width * 2, face.height * 2), Image.LANCZOS), "avanti-dieline-face")
        print("ok avanti-dieline-face")
    if only:
        return
    print("\nMaterial labels:")
    for k, v in MATERIAL_LABELS.items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    import sys

    main(set(sys.argv[1:]) or None)
