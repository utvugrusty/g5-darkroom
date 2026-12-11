"""Export M-Film's film stocks for G5 Darkroom.

Run inside a checkout of https://github.com/HNGSeries/mfilm-canon-film-simulation after
`make -C ml-dev/filmos/sim out/tables/TABLES.txt` (with films/getluts.py run first):

    python3 scripts/export_stocks.py /path/to/mfilm app/films

Writes stocks.json (every stock's look numbers, in M-Film's shelf order) and copies each
stock's 33x33x33 colour table (LOOKnn.LUT) to luts/<key>.lut. The tables and numbers are
M-Film's (GPL-2.0), with colour from Pat David's film emulations and spektrafilm (CC BY-SA 4.0).
"""
import json
import re
import shutil
import sys
from pathlib import Path

mfilm = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
sys.path.insert(0, str(mfilm / "ml-dev/filmos/tools"))
import genfilms  # noqa: E402
from genfilms import FILMS, DESC  # noqa: E402

# the built-in eight's lines live in fos_film.c, not in DESC
src = (mfilm / "ml-dev/filmos/fos_film.c").read_text()
for k, d in re.findall(r'\{ "(\w+)", "[^"]*", "[^"]*", "[^"]*", "([^"]*)"', src):
    DESC.setdefault(k, d)

tables = mfilm / "ml-dev/filmos/sim/out/tables"
source = {}
for line in (tables / "TABLES.txt").read_text().splitlines():
    if line.startswith("LOOK"):
        parts = line.split()
        source[parts[1]] = (parts[0], parts[2])

PROCESS = {"neg": "C-41", "slide": "E-6", "xpro": "X-Pro", "bw": "B&W", "cine": "C-41"}
stocks = []
(out / "luts").mkdir(parents=True, exist_ok=True)
for key, (fname, made) in source.items():
    f = FILMS[key]
    brand, name = f["name"].split(" ", 1)
    tri = lambda v: list(v) + [v[0]] * (3 - len(v))  # noqa: E731
    stocks.append(dict(
        key=key, brand=brand, name=name, short=genfilms.short_name(key), iso=f["iso"], kind=f["kind"],
        process="K-14" if key.startswith("kodachrome") else PROCESS[f["kind"]],
        note=DESC.get(key, ""), balance=int(f.get("balance", 5500)), slide=bool(f.get("slide")),
        ev=f.get("ev", 0.0), halation=f.get("halation", 0.0), hal_thr=f.get("hal_thr", 0.75),
        hal_tint=list(f.get("hal_tint", (1.0, 0.28, 0.06))), grain=f.get("grain", 0.0),
        grain_size=f.get("grain_size", 1.0), mono=bool(f.get("mono")), colour_from=made,
    ))
    shutil.copy(tables / fname, out / "luts" / f"{key}.lut")
(out / "stocks.json").write_text(json.dumps(stocks, indent=1))
print(len(stocks), "stocks")
