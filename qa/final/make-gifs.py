from pathlib import Path
import argparse
import hashlib
import json
from PIL import Image, ImageSequence

parser = argparse.ArgumentParser(description="Assemble headless Chromium evidence into state-sequence GIFs.")
parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent)
ROOT = parser.parse_args().output.resolve()
manifest = []
for viewport in ("1280x720", "390x844", "844x390", "568x320"):
    for group in ("save-success", "save-failure", "leaderboard"):
        folder = ROOT / "frames" / viewport / group
        paths = sorted(folder.glob("*.png"))
        expected = 3 if group == "save-failure" else 4
        assert len(paths) == expected, f"Incomplete evidence: {folder}"
        frames = []
        for path in paths:
            with Image.open(path) as image:
                assert image.size == tuple(map(int, viewport.split("x"))), path
                frames.append(image.convert("RGB"))
        out = ROOT / f"{viewport}-{group}.gif"
        durations = [900] * (len(frames) - 1) + [1600]
        frames[0].save(out, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
        with Image.open(out) as gif:
            assert gif.n_frames == expected, out
            assert gif.size == frames[0].size, out
            assert gif.info["loop"] == 0, out
            for frame in ImageSequence.Iterator(gif):
                frame.load()
            manifest.append({"path": out.name, "viewport": viewport, "frames": expected,
                             "durations_ms": durations, "bytes": out.stat().st_size,
                             "sha256": hashlib.sha256(out.read_bytes()).hexdigest()})
        print(out)
(ROOT / "gif-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
print(f"Verified {len(manifest)} GIFs (state sequences; mocked API; no real-time timing claim)")
