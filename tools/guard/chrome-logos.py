#!/usr/bin/env python3
"""Stops a build whose sources still hold the Chrome or Chromium logo.

chrome-logos.json lists Chromium's own logo files (by content) and the outlines that draw the logo
in vector files and icon sets. After Orbit's changes are applied, none may be left, at the listed
path or anywhere else in the folders the browser is built from. Icons named chrome-product in an
icon set must draw Orbit's glyph, whatever Chromium draws there.

  chrome-logos.py check <src> <desktop|android>
  chrome-logos.py record <desktop|android|mac> <Chromium root> <path>[:<outlines>]...

Outlines are path numbers within the file (1,2), * for every path long enough to recognize, or the
id of an icon in an icon set (#name), whose file is then listed by its outlines only.
"""
import hashlib
import json
import os
import pathlib
import re
import sys

LIST = pathlib.Path(__file__).with_name("chrome-logos.json")
FOLDERS = ("chrome", "components", "content", "extensions", "ui", "third_party/devtools-frontend/src/front_end")
IMAGES = (".png", ".ico", ".icns", ".webp", ".avif", ".gif", ".jpg", ".svg", ".icon", ".xml", ".json")
VECTORS = (".svg", ".icon", ".html.ts", ".html", ".css", "icons.ts")
SKIP = re.compile(r"/(tests?|testdata|test_data|javatests|junit|chromeos|ash|glic/test)(/|$)|unittest")
SHAPE_LENGTH = 60
PRODUCT_ICON = re.compile(r'id="chrome[-_]product"[^>]*>\s*<path\b[^>]*?\sd="([^"]+)"')
ORBIT_GLYPH = "M23.378.95A11.77511.7750"


def compact(text):
    return re.sub(r"[\s,]+", "", text)


def load():
    return json.loads(LIST.read_text(encoding="utf-8")) if LIST.exists() else {"files": {}, "shapes": {}}


def record(platform, root, names):
    known = load()
    for name in names:
        name, _, picked = name.partition(":")
        data = (pathlib.Path(root) / name).read_bytes()
        known["files"][name] = [platform, len(data), hashlib.sha256(data).hexdigest()]
        if not picked:
            continue
        text = re.sub(r"<clip-path\b.*?/>", "", data.decode("utf-8"), flags=re.DOTALL)
        if picked.startswith("#"):
            outlines = re.findall(rf'id="{picked[1:]}"[^>]*>\s*<path[^>]*? d="([^"]+)"', text)
            del known["files"][name]
        else:
            outlines = re.findall(r'(?:android:pathData|\bd)="([^"]+)"', text)
            if picked != "*":
                outlines = [outlines[number] for number in map(int, picked.split(","))]
        outlines = [outline[:SHAPE_LENGTH] for outline in map(compact, outlines) if len(outline) >= SHAPE_LENGTH]
        if not outlines:
            sys.exit(f"{name}: no outline long enough to recognize")
        known["shapes"].update(dict.fromkeys(outlines, name))
    LIST.write_text(json.dumps(known, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(known['files'])} files, {len(known['shapes'])} outlines")


def check(src, platform):
    known = load()
    covered = ("desktop", "android") if platform == "android" else ("desktop",)
    if sys.platform == "darwin":
        covered += ("mac",)
    found = []
    sizes = {}
    for name, (owner, size, digest) in known["files"].items():
        if owner in covered:
            sizes.setdefault(size, set()).add(digest)
            if owner != "mac" and not (src / name).exists():
                found.append(f"{name}: gone from Chromium; find where the logo moved")
    elsewhere = {name for name, (owner, _, _) in known["files"].items() if owner not in covered}
    for folder in FOLDERS:
        for where, folders, names in os.walk(src / folder):
            relative = pathlib.Path(where).relative_to(src).as_posix()
            if SKIP.search(f"/{relative}/"):
                folders.clear()
                continue
            android = "/android/" in f"/{relative}/" or "/res/" in f"/{relative}/"
            if android and platform != "android":
                continue
            for name in names:
                path = f"{relative}/{name}"
                if path in elsewhere or SKIP.search(path):
                    continue
                file = pathlib.Path(where) / name
                if name.endswith(IMAGES) and file.stat().st_size in sizes:
                    if hashlib.sha256(file.read_bytes()).hexdigest() in sizes[file.stat().st_size]:
                        found.append(f"{path}: Chromium's logo file")
                if name.endswith(VECTORS) or (name.endswith(".xml") and "/drawable" in f"/{relative}"):
                    source_text = file.read_text(encoding="utf-8", errors="replace")
                    if any(not compact(drawn).startswith(ORBIT_GLYPH) for drawn in PRODUCT_ICON.findall(source_text)):
                        found.append(f"{path}: the chrome-product icon is not Orbit's")
                        continue
                    text = compact(source_text)
                    for shape, source in known["shapes"].items():
                        if shape in text:
                            found.append(f"{path}: draws the Chrome logo (as {source})")
                            break
    for line in found:
        print(f"::error::Chrome logo left: {line}")
    if found:
        sys.exit(f"{len(found)} Chrome logos left")
    print(f"no Chrome logo left ({platform}: {sum(map(len, sizes.values()))} files, {len(known['shapes'])} outlines checked)")


if __name__ == "__main__":
    command, *rest = sys.argv[1:]
    if command == "check":
        check(pathlib.Path(rest[0]).resolve(), rest[1])
    else:
        record(rest[0], rest[1], rest[2:])
