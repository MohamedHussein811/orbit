"""Finds pictures that look like the Chrome or Chromium logo, for a new Chromium version: every image,
.icon, Android vector and inline SVG under the given folders is drawn small and compared with
templates.js. Logos score 0.85 and up; most else stays under 0.7. A logo inside a larger picture is
not found: look through those by eye. Windows, needs Edge.
  python scan.py <folder>...
"""
import base64
import html
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from vector import vector_to_svg  # noqa: E402

EDGE = os.path.join(os.environ["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe")
roots = sys.argv[1:]
SKIP = re.compile(r"(^|/)(tests?|testdata|test_data|javatests|junit|web_tests|docs?)(/|$)|\.sha1$|\.xtb$", re.I)
items = {}


def add(key, src):
    items.setdefault(src, []).append(key)


def icon_to_svg(text):
    text = re.sub(r"//.*", "", text)
    best = None
    for block in re.split(r"(?=CANVAS_DIMENSIONS)", text):
        size, d, paths, colour, rule, stroke = 48.0, [], [], "#000", "evenodd", None

        def flush():
            if d:
                style = f'fill="none" stroke="{colour}" stroke-width="{stroke}"' if stroke else f'fill="{colour}" fill-rule="{rule}"'
                paths.append(f'<path d="{" ".join(d)}" {style}/>')
                d.clear()

        for part in re.split(r",\s*(?=[A-Z_]{3,})|\n(?=\s*[A-Z_]{3,})", block):
            bits = [b.strip() for b in part.replace("\n", ",").split(",") if b.strip()]
            if not bits:
                continue
            op, args = bits[0], [a.rstrip("f") if not a.startswith("0x") else a for a in bits[1:]]
            a = " ".join(args)
            simple = {"MOVE_TO": "M", "R_MOVE_TO": "m", "LINE_TO": "L", "R_LINE_TO": "l", "H_LINE_TO": "H", "R_H_LINE_TO": "h", "V_LINE_TO": "V", "R_V_LINE_TO": "v", "CUBIC_TO": "C", "R_CUBIC_TO": "c", "CUBIC_TO_SHORTHAND": "S", "R_CUBIC_TO_SHORTHAND": "s", "QUADRATIC_TO": "Q", "R_QUADRATIC_TO": "q", "QUADRATIC_TO_SHORTHAND": "T", "R_QUADRATIC_TO_SHORTHAND": "t", "ARC_TO": "A", "R_ARC_TO": "a"}
            if op == "CANVAS_DIMENSIONS":
                size = float(args[0])
            elif op in simple:
                d.append(simple[op] + a)
            elif op == "CLOSE":
                d.append("Z")
            elif op == "NEW_PATH":
                flush()
                stroke = None
            elif op == "FILL_RULE_NONZERO":
                rule = "nonzero"
            elif op == "STROKE":
                stroke = args[0]
            elif op == "PATH_COLOR_ARGB" and len(args) >= 4:
                try:
                    r, g, b = (int(x, 0) for x in args[1:4])
                    colour = f"rgb({r},{g},{b})"
                except ValueError:
                    pass
            elif op == "CIRCLE" and len(args) == 3:
                cx, cy, r = map(float, args)
                d.append(f"M{cx - r} {cy}a{r} {r} 0 1 0 {2 * r} 0a{r} {r} 0 1 0 {-2 * r} 0")
        flush()
        if paths and (best is None or size > best[0]):
            best = (size, paths)
    if not best:
        return None
    s, p = best
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {s:g} {s:g}" width="96" height="96">{"".join(p)}</svg>'


def uri(svg):
    return "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode()


def clean(svg):
    svg = re.sub(r"\$\{[^}]*\}|\$i18n\{[^}]*\}", "", svg)
    svg = re.sub(r"var\(--[^)]*\)|currentColor|context-fill", "#000", svg)
    if "xmlns=" not in svg:
        svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
    return svg


for root in roots:
    for folder, dirs, files in os.walk(root):
        rel_folder = os.path.relpath(folder, root).replace(os.sep, "/")
        if SKIP.search(rel_folder + "/"):
            dirs[:] = []
            continue
        for name in files:
            path = os.path.join(folder, name)
            rel = f"{rel_folder}/{name}"
            low = name.lower()
            if SKIP.search(name) or os.path.getsize(path) > 3_000_000:
                continue
            if low.endswith((".png", ".webp", ".avif", ".gif", ".jpg", ".jpeg", ".ico", ".svg")):
                add(rel, "file:///" + urllib.parse.quote(os.path.abspath(path).replace(os.sep, "/"), safe="/:"))
            elif low.endswith(".icon"):
                svg = icon_to_svg(open(path, encoding="utf-8", errors="replace").read())
                if svg:
                    add(rel, uri(svg))
            elif low.endswith(".xml") and "/drawable" in rel:
                svg = vector_to_svg(open(path, encoding="utf-8", errors="replace").read())
                if svg:
                    add(rel, uri(svg))
            elif low.endswith((".ts", ".js", ".html", ".css", ".mjs")):
                text = open(path, encoding="utf-8", errors="replace").read()
                for m in re.finditer(r"<g id=\"([^\"]+)\"([^>]*)>(.*?)</g>", text, re.S):
                    box = re.search(r'viewBox="([^"]+)"', m.group(2))
                    size = re.search(r'size="(\d+)"', text[:m.start()][-6000:] or "")
                    vb = box.group(1) if box else f"0 0 {size.group(1) if size else 24} {size.group(1) if size else 24}"
                    add(f"{rel}#{m.group(1)}", uri(clean(f'<svg viewBox="{vb}" width="96" height="96">{m.group(3)}</svg>')))
                for i, m in enumerate(re.finditer(r"<svg\b.*?</svg>", text, re.S)):
                    if len(m.group(0)) < 200_000 and "<defs>" not in m.group(0)[:200]:
                        add(f"{rel}@svg{i}", uri(clean(m.group(0))))
                for i, m in enumerate(re.finditer(r"data:image/[a-z+]+(?:;[a-z0-9=-]+)*,[^\"'`)\s]+(?:'[^\"`)]*)?", text)):
                    add(f"{rel}@data{i}", html.unescape(m.group(0)))

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as work:
    work = pathlib.Path(work)
    for name in ("match.html", "templates.js"):
        shutil.copyfile(HERE / name, work / name)
    listed = json.dumps([{"k": keys, "s": src} for src, keys in items.items()])
    (work / "items.js").write_text(f"const ITEMS={listed}", encoding="utf-8")
    page = subprocess.run(
        [EDGE, "--headless=new", "--disable-gpu", "--allow-file-access-from-files", f"--user-data-dir={work / 'profile'}",
         "--virtual-time-budget=9000000", "--dump-dom", (work / "match.html").as_uri()],
        capture_output=True, text=True, encoding="utf-8", timeout=600,
    ).stdout
print(html.unescape(re.search(r'<pre id="r">(.*?)</pre>', page, re.S).group(1)))
