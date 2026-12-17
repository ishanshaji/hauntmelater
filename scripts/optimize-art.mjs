// Generates responsive WebP and progressive JPEG variants in public/art/ from the 7 source JPEGs.
// Run with: npm run optimize-art  (or: node scripts/optimize-art.mjs)
// Requires Python 3 with Pillow (PIL) installed locally; keeps package.json free of native image deps.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ART_SPECS = [
  { name: 'manor', widths: [480, 900, 1500] },
  { name: 'graveyard', widths: [480, 900, 1400] },
  { name: 'threshold', widths: [480, 760, 940] },
  { name: 'study', widths: [128, 256, 520] },
  { name: 'health', widths: [128, 256, 520] },
  { name: 'money', widths: [128, 256, 520] },
  { name: 'other', widths: [128, 256, 520] },
];

const ART_DIR = fileURLToPath(new URL('../public/art', import.meta.url));

const PY_SCRIPT = `
import json, os, sys
from PIL import Image, ImageOps

art_dir = sys.argv[1]
specs = json.loads(sys.argv[2])

for spec in specs:
    name = spec["name"]
    widths = sorted(spec["widths"])
    src_path = os.path.join(art_dir, f"{name}.jpg")
    with Image.open(src_path) as raw:
        im = ImageOps.exif_transpose(raw).convert("RGB")
        orig_w, orig_h = im.size
        for w in widths:
            if w < orig_w:
                h = round(orig_h * (w / orig_w))
                resized = im.resize((w, h), Image.Resampling.LANCZOS)
            else:
                resized = im

            webp_path = os.path.join(art_dir, f"{name}-{w}.webp")
            resized.save(webp_path, format="WEBP", quality=75, method=6)

            if w < orig_w:
                jpg_path = os.path.join(art_dir, f"{name}-{w}.jpg")
                resized.save(jpg_path, format="JPEG", quality=78, optimize=True, progressive=True)
            else:
                tmp_path = os.path.join(art_dir, f".{name}.jpg.tmp")
                resized.save(tmp_path, format="JPEG", quality=78, optimize=True, progressive=True)
                os.replace(tmp_path, src_path)

        print(f"optimized {name} ({orig_w}x{orig_h}) -> widths {widths}")
`;

export function optimizeArt(artDir = ART_DIR, specs = ART_SPECS) {
  execFileSync('python3', ['-c', PY_SCRIPT, artDir, JSON.stringify(specs)], {
    stdio: 'inherit',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  optimizeArt();
}
