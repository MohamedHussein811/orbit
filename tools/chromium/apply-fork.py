#!/usr/bin/env python3
"""Turns an unpacked Chromium source tree into Orbit's.

usage: apply-fork.py <chromium src folder>

The changed files and their hashes go to orbit-fork-files.json in the source folder, which
date-fork.py compares with the saved build.
"""

import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

FORK = pathlib.Path(__file__).resolve().parents[2] / "chromium"
NAME = re.compile(r"Chromium(?!OS| OS| Authors|<ph name=\"END_LINK_CHROMIUM\")")
STRING_FILES = [
    "chrome/app/chromium_strings.grd",
    "components/components_chromium_strings.grd",
    "components/privacy_sandbox_strings.grd",
]
XTB = re.compile(r'<file path="([^"]+\.xtb)"')
TRANSLATION_ID = re.compile(r'<translation id="(\d+)"')
TRANSLATION = re.compile(r'(<translation id=")(\d+)("[^>]*>)(.*?)(</translation>)', re.DOTALL)
TRANSLATION_ELEMENT = re.compile(r'[ \t]*<translation id="(\d+)"[^>]*>.*?</translation>[ \t]*\n?', re.DOTALL)
PART = re.compile(r'<part file="([^"]+\.grdp)"')
# "Chrome" or "Chromium" used as the browser's own name in shared strings. Other products and
# technologies keep their names: Google Chrome (as an import source), Chrome Web Store, ChromeOS,
# Chrome Apps, the Chromium project and its authors.
CHROME = re.compile(
    r"(?<!Google )(?<!Google&nbsp;)\bChrom(?:e|ium)\b"
    r"(?!(?: |&nbsp;)?(?:OS|Web Store|Enterprise|Apps?|apps?|Remote Desktop|Root Store|Cleanup|Authors|project)\b)"
    r'(?!<ph name="END_LINK_CHROMIUM")'
)
CHROME_STRING_FILES = [
    "chrome/app/generated_resources.grd",
    "components/components_strings.grd",
    "extensions/strings/extensions_strings.grd",
]
# "Google Chrome" naming the browser itself: the system's verify-it's-you prompts and the help link.
GOOGLE_CHROME_SELF = re.compile(r"Google(?: |&nbsp;)Chrome(?= (?:is trying|wants|help)\b)")
# Addresses of internal pages as people read them. Links and placeholders keep the real address.
ADDRESS_STRING_FILES = [
    "chrome/app/generated_resources.grd",
    "components/components_strings.grd",
    "components/components_chromium_strings.grd",
    "ui/strings/ui_strings.grd",
]
SHOWN_ADDRESS = re.compile(r"""(<ph\b[^>]*/>|<ph\b.*?</ph>|<!--.*?-->|<[a-z][^>]*>)|(?<!["'])chrome://(?=[a-z])""", re.DOTALL)
ABOUT_VERSION = re.compile(
    r'(<message name="IDS_ABOUT_VERSION_(?:COMPANY_NAME|COPYRIGHT)"[^>]*>)(.*?)(</message>)', re.DOTALL
)
YOU_AND_GOOGLE = re.compile(r"(>\s*)You and Google(\s*</message>)")
# Sentences and clauses about data in a Google account, which Orbit has no sign-in for. Translations
# lose the last sentence too. The clause is only taken out where it is known to end the sentence.
NOT_IN_ACCOUNT = re.compile(r"(\bpasskeys are [^.]*\.) They aren't saved to your Google Account\.")
NOT_IN_ACCOUNT_TRANSLATED = re.compile(r"^(.*?[.。।])\s*[^.。।]*Google[^.。।]*[.。।]?\s*$", re.DOTALL)
EXCEPT_ACCOUNT = re.compile(r", except your Google Account if you're signed in to \w+\.")
EXCEPT_ACCOUNT_AR = re.compile(r"، باستثناء حسابك على Google[^.،]*\.")
DEFAULT_MENU_ITEM = re.compile(
    r'(<message name="IDS_SET_BROWSER_AS_DEFAULT_MENU_ITEM"[^>]*>\s*)Set Orbit as your default browser(\s*</message>)'
)
# The build-type label on Settings > About ("Developer Build" for every non-official build). The
# placeholder stays, empty, so the string keeps its five arguments.
VERSION_CHANNEL = re.compile(
    r'(<message name="IDS_SETTINGS_ABOUT_PAGE_BROWSER_VERSION"[^>]*>.*?</ph>)  \((<ph name="PRODUCT_CHANNEL">.*?</ph>)\) ',
    re.DOTALL,
)
VERSION_CHANNEL_TRANSLATED = re.compile(r'\s*[(（]\s*(<ph name="PRODUCT_CHANNEL" />)\s*[)）],?\s*')
ARABIC = re.compile("[؀-ۿ]")
GET_STARTED_AR = "البدء"
# Orbit says private, not Incognito. Grds with Incognito in user-visible messages.
INCOGNITO_STRING_FILES = [
    "chrome/app/generated_resources.grd",
    "components/components_strings.grd",
    "chrome/app/chromium_strings.grd",
    "ui/strings/ui_strings.grd",
    "components/privacy_sandbox_strings.grd",
]
MESSAGE_BODY = re.compile(r"(<message\b[^>]*>)(.*?)(</message>)", re.DOTALL)
MARKUP = re.compile(r"(<ph\b.*?</ph>|<[^>]+>)", re.DOTALL)
# Words that make "Incognito" an adjective ("Incognito window"); otherwise it names the mode
# ("Allow in Incognito") and becomes "private browsing".
INCOGNITO_NOUNS = (
    r"windows?|tabs?|mode|sessions?|profile|browsing|extension|app|subframe|portal|back/forward|pdf"
    r"|chrome|chromium|orbit|indicator|history|pages?|and"
)
INCOGNITO_PHRASES = [
    (re.compile(r"You([’'])(?:ve gone|re) Incognito"), r"You\1re browsing privately"),
    (re.compile(r"\bGoing Incognito\b"), "Browsing privately"),
    (re.compile(r"\bbrowsing in Incognito\b(?!\s+(?:mode|windows?|tabs?)\b)"), "browsing privately"),
    (re.compile(r"\b([Aa])n (&amp;)?(?=[Ii]ncognito\b)"), lambda m: ("A" if m.group(1) == "A" else "a") + " " + (m.group(2) or "")),
]
# Also with the menu mnemonic inside the word ("inco&gnito").
INCOGNITO_WORD = re.compile(r"(&amp;)?\b([Ii]nco(?:&amp;)?gnito|INCOGNITO)\b(?=(\s+(\S+))?)")


def private_word(text, match, first):
    """The replacement for one Incognito in `text`, a run of message text (`first` when nothing
    comes before it in the message): "Private" as a label, "private" before a noun, "private
    browsing" for the mode, capitalized at the start of a sentence or in Title Case."""
    mnemonic, word, following = match.group(1) or "", match.group(2), match.group(4)
    inner = "&amp;" in word
    word = word.replace("&amp;", "")
    if word == "INCOGNITO":
        return mnemonic + "PRIVATE"
    before = text[: match.start()].rstrip()
    after = text[match.end() :]
    if (before == "" and first or before.endswith(("{", "("))) and re.match(r"\s*(\(#\))?\s*([})]|$)", after):
        return mnemonic + "Private"
    nxt = re.sub(r"^[^\w/]+|[^\w/]+$", "", (following or "").replace("&amp;", ""))
    adjective = bool(nxt) and re.fullmatch(INCOGNITO_NOUNS, nxt, re.IGNORECASE) is not None
    starts = (before == "" and first) or before.endswith((".", "!", "?", ":", "{"))
    phrase = "private" if adjective else "private browsing"
    proper = nxt.lower() in ("chrome", "chromium", "orbit")
    if starts or (adjective and not proper and nxt[0].isupper() and word == "Incognito"):
        phrase = phrase[0].upper() + phrase[1:]
    if inner:
        phrase = phrase[0] + "&amp;" + phrase[1:]
    return mnemonic + phrase


def incognito_english(text):
    def body(m):
        parts = MARKUP.split(m.group(2))
        for i in range(0, len(parts), 2):
            segment = parts[i]
            for pattern, replacement in INCOGNITO_PHRASES:
                segment = pattern.sub(replacement, segment)
            segment = INCOGNITO_WORD.sub(lambda w: private_word(segment, w, i == 0), segment)
            parts[i] = segment
        return m.group(1) + "".join(parts) + m.group(3)

    return MESSAGE_BODY.sub(body, text)


INCOGNITO_AR = re.compile("(ال)?متخف[ٍّ]*(?:ي)?(ة)?")


def incognito_translation(text):
    """Arabic says خاص (private) for متخفٍ / المتخفي (incognito), with or without diacritics;
    other languages keep their word."""
    return INCOGNITO_AR.sub(lambda m: (m.group(1) or "") + "خاص" + (m.group(2) or ""), text)


def rename_incognito(src, files, enabled=()):
    sys.path.insert(0, str(src / "tools" / "grit"))
    changed = []
    for relative in files:
        changed += rename_messages(src, relative, incognito_english, incognito_translation, enabled)
    return changed


def copy_overlay(src):
    base = FORK / "overlay"
    changed = []
    for path in sorted(base.rglob("*")):
        if path.is_file():
            target = src / path.relative_to(base)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
            changed.append(target)
    return changed


def orbit_version(src):
    """Puts Orbit's release number in the version's second part (157.<release>.8103.38), so each
    Orbit release is newer than the one before, also on the same Chromium, and installers and the
    updater treat it as an update."""
    release = (FORK / "ORBIT_RELEASE").read_text().strip()
    if not release.isdigit():
        raise SystemExit("chromium/ORBIT_RELEASE must be a whole number")
    path = src / "chrome" / "VERSION"
    text = path.read_text()
    updated = re.sub(r"^MINOR=\d+$", f"MINOR={int(release)}", text, flags=re.M)
    if updated != text:
        path.write_text(updated)
    return [path]


def apply_patches(src):
    changed = []
    for name in (FORK / "patches" / "series").read_text().split():
        patch = FORK / "patches" / name
        print(f"applying {name}")
        subprocess.run(
            ["patch", "-p1", "--forward", "--batch", "--no-backup-if-mismatch", "-i", str(patch)],
            cwd=src,
            check=True,
        )
        for line in patch.read_text().splitlines():
            if line.startswith("+++ b/"):
                changed.append(src / line[len("+++ b/"):].split("\t")[0])
    return changed


def message_ids(grd, enabled=()):
    from grit import grd_reader
    from grit.node import message

    sources = [grd, *grd_parts(grd)]
    conditions = " ".join(
        expr for path in sources for expr in re.findall(r'<if expr="([^"]*)"', path.read_text(encoding="utf-8"))
    )
    defines = {name: name in enabled for name in re.findall(r"[A-Za-z_]\w*", conditions)}
    root = grd_reader.Parse(str(grd), dir=str(grd.parent), debug=False, defines=defines)
    return [
        node.GetCliques()[0].GetId()
        for node in root.Preorder()
        if isinstance(node, message.MessageNode)
    ]


def drop_repeated_translations(text):
    """Keeps the first translation of each message id. Renaming can make two messages identical,
    which gives them one id, and grit refuses a translation file that repeats an id."""
    seen = set()

    def keep(match):
        if match.group(1) in seen:
            return ""
        seen.add(match.group(1))
        return match.group(0)

    return TRANSLATION_ELEMENT.sub(keep, text)


def rewrite(path, edit):
    before = path.read_bytes().decode("utf-8")
    after = edit(before)
    if after == before:
        return False
    path.write_bytes(after.encode("utf-8"))
    return True


def brand_strings(src):
    sys.path.insert(0, str(src / "tools" / "grit"))
    changed = []
    for relative in STRING_FILES:
        grd = src / relative
        old_ids = message_ids(grd)
        for path in [grd, *grd_parts(grd)]:
            if rewrite(path, lambda text: NAME.sub("Orbit", text)):
                changed.append(path)
        new_ids = message_ids(grd)
        if len(old_ids) != len(new_ids):
            sys.exit(f"{relative}: message count changed from {len(old_ids)} to {len(new_ids)}")
        renamed = {old: new for old, new in zip(old_ids, new_ids) if old != new}
        print(f"{relative}: {len(renamed)} of {len(new_ids)} messages renamed")

        def edit(text):
            text = TRANSLATION_ID.sub(
                lambda m: f'<translation id="{renamed.get(m.group(1), m.group(1))}"', text
            )
            return drop_repeated_translations(NAME.sub("Orbit", text))

        xtbs = XTB.findall(grd.read_text(encoding="utf-8"))
        if not xtbs:
            sys.exit(f"{relative}: no translation files listed")
        for xtb in xtbs:
            path = grd.parent / xtb
            if rewrite(path, edit):
                changed.append(path)
    return changed


def grd_parts(grd):
    """The part files a grd includes, including parts of parts."""
    found = []
    pending = [grd]
    while pending:
        current = pending.pop()
        for part in PART.findall(current.read_text(encoding="utf-8")):
            path = current.parent / part
            if path not in found:
                found.append(path)
                pending.append(path)
    return found


def rename_messages(src, relative, english, translation, enabled=()):
    """Edits the messages of a grd and its parts with `english`, then applies `translation` to the
    translations of exactly the messages whose English text changed, under their new ids.
    `enabled` names the grd conditions that are true in the build."""
    grd = src / relative
    changed = []
    old_ids = message_ids(grd, enabled)
    for path in [grd, *grd_parts(grd)]:
        if rewrite(path, english):
            changed.append(path)
    new_ids = message_ids(grd, enabled)
    if len(old_ids) != len(new_ids):
        sys.exit(f"{relative}: message count changed from {len(old_ids)} to {len(new_ids)}")
    renamed = {old: new for old, new in zip(old_ids, new_ids) if old != new}
    print(f"{relative}: {len(renamed)} of {len(new_ids)} messages renamed")

    def edit(text):
        def one(m):
            if m.group(2) not in renamed:
                return m.group(0)
            return m.group(1) + renamed[m.group(2)] + m.group(3) + translation(m.group(4)) + m.group(5)

        return drop_repeated_translations(TRANSLATION.sub(one, text))

    xtbs = XTB.findall(grd.read_text(encoding="utf-8"))
    if not xtbs:
        sys.exit(f"{relative}: no translation files listed")
    for xtb in xtbs:
        path = grd.parent / xtb
        if rewrite(path, edit):
            changed.append(path)
    return changed


def about_version_names(src):
    """NovaTech as the company on orbit://version, with the Chromium Authors kept in the
    copyright line."""
    sys.path.insert(0, str(src / "tools" / "grit"))

    def english(text):
        def one(m):
            body = m.group(2)
            if m.group(1).find("COPYRIGHT") >= 0:
                body = body.replace("The Chromium Authors", "NovaTech and The Chromium Authors")
            else:
                body = body.replace("The Chromium Authors", "NovaTech")
            return m.group(1) + body + m.group(3)

        return ABOUT_VERSION.sub(one, text)

    def translation(text):
        if 'name="YEAR"' in text:
            return 'Copyright <ph name="YEAR" /> NovaTech and The Chromium Authors. All rights reserved.'
        return "NovaTech"

    return rename_messages(src, "chrome/app/chromium_strings.grd", english, translation)


def rename_chrome(src):
    """Renames "Chrome" used as the browser's name in shared strings, and the Settings section
    "You and Google" to "Get Started" (the profile, import, default browser and startup)."""
    sys.path.insert(0, str(src / "tools" / "grit"))
    changed = []
    for relative in CHROME_STRING_FILES:
        changed += rename_messages(
            src,
            relative,
            lambda text: YOU_AND_GOOGLE.sub(r"\1Get Started\2", text),
            lambda text: GET_STARTED_AR if ARABIC.search(text) else text.replace("Google", "Orbit"),
        )
        changed += rename_messages(
            src,
            relative,
            lambda text: CHROME.sub("Orbit", text),
            lambda text: CHROME.sub("Orbit", text),
        )
        changed += rename_messages(
            src,
            relative,
            lambda text: GOOGLE_CHROME_SELF.sub("Orbit", text),
            lambda text: re.sub(r"Google(?: |&nbsp;| )Chrome", "Orbit", text),
        )
    return changed


def orbit_addresses(text):
    return SHOWN_ADDRESS.sub(lambda m: m.group(1) or "orbit://", text)


def rename_addresses(src):
    """Shows the addresses of internal pages as orbit:// in texts."""
    sys.path.insert(0, str(src / "tools" / "grit"))
    changed = []
    for relative in ADDRESS_STRING_FILES:
        changed += rename_messages(src, relative, orbit_addresses, orbit_addresses)
    return changed


def without_google_account(src):
    """Settings texts without their mention of a Google account."""
    sys.path.insert(0, str(src / "tools" / "grit"))
    return rename_messages(
        src,
        "chrome/app/generated_resources.grd",
        lambda text: NOT_IN_ACCOUNT.sub(r"\1", text),
        lambda text: NOT_IN_ACCOUNT_TRANSLATED.sub(r"\1", text),
    ) + rename_messages(
        src,
        "chrome/app/chromium_strings.grd",
        lambda text: EXCEPT_ACCOUNT.sub(".", text),
        lambda text: EXCEPT_ACCOUNT_AR.sub(".", text),
    )


def png_width(path):
    return int.from_bytes(path.read_bytes()[16:20], "big")


def mac_icons(src):
    theme = src / "chrome/app/theme/chromium/mac"
    with tempfile.TemporaryDirectory() as work:
        work = pathlib.Path(work)
        catalog = work / "Assets.xcassets"
        pictures = sorted((theme / "Assets.xcassets").rglob("*.png"))
        for png in pictures:
            shutil.copyfile(FORK / "mac-icons" / f"icon_{png_width(png)}.png", png)
        shutil.copytree(theme / "Assets.xcassets", catalog)
        # macOS 26 draws app icons from the Icon Composer file; earlier releases use the bitmaps
        # in the catalog. The arguments follow Chromium's tools/mac/icons/compile_car.py.
        icon = work / "AppIcon.icon"
        shutil.copytree(FORK / "mac-icons" / "AppIcon.icon", icon)
        shutil.rmtree(theme / "AppIcon.icon", ignore_errors=True)
        shutil.copytree(icon, theme / "AppIcon.icon")
        compiled = work / "compiled"
        compiled.mkdir()
        subprocess.run(
            [
                "xcrun", "actool",
                "--output-format=xml1", "--notices", "--warnings", "--errors",
                "--platform=macosx", "--target-device=mac",
                "--lightweight-asset-runtime-mode=enabled",
                "--enable-icon-stack-fallback-generation=disabled",
                "--include-all-app-icons",
                "--app-icon=AppIcon",
                "--minimum-deployment-target=12.0",
                f"--output-partial-info-plist={work / 'partial.plist'}",
                f"--compile={compiled}",
                str(catalog),
                str(icon),
            ],
            check=True,
        )
        shutil.copyfile(compiled / "Assets.car", theme / "Assets.car")
    return pictures + [theme / "Assets.car"] + sorted(path for path in (theme / "AppIcon.icon").rglob("*") if path.is_file())


def default_menu_item(src):
    """The menu row that sets Orbit as the default browser reads "Make Orbit default". Translations
    keep their text (the same request in their words) under the new message id."""
    grd = src / "chrome/app/chromium_strings.grd"
    if not DEFAULT_MENU_ITEM.search(grd.read_text(encoding="utf-8")):
        sys.exit("chromium_strings.grd: IDS_SET_BROWSER_AS_DEFAULT_MENU_ITEM not found")
    return rename_messages(
        src,
        "chrome/app/chromium_strings.grd",
        lambda text: DEFAULT_MENU_ITEM.sub(r"\1Make Orbit default\2", text),
        lambda text: text,
    )


def about_version_label(src):
    """Settings > About shows the version without Chromium's build-type label. version_ui.cc passes
    an empty label (orbit-settings.patch)."""
    sys.path.insert(0, str(src / "tools" / "grit"))
    found = []

    def english(text):
        result, count = VERSION_CHANNEL.subn(r"\1 \2", text)
        found.append(count)
        return result

    def translation(text):
        result, count = VERSION_CHANNEL_TRANSLATED.subn(r" \1", text)
        if count != 1:
            sys.exit(f"IDS_SETTINGS_ABOUT_PAGE_BROWSER_VERSION translation not recognized: {text}")
        return result

    changed = rename_messages(src, "chrome/app/generated_resources.grd", english, translation)
    if sum(found) != 1:
        sys.exit(f"IDS_SETTINGS_ABOUT_PAGE_BROWSER_VERSION found {sum(found)} times")
    return changed


def main():
    src = pathlib.Path(sys.argv[1]).resolve()
    changed = copy_overlay(src) + orbit_version(src) + apply_patches(src) + brand_strings(src) + about_version_names(src) + default_menu_item(src) + about_version_label(src) + rename_chrome(src) + rename_addresses(src) + without_google_account(src)
    changed += rename_incognito(src, INCOGNITO_STRING_FILES)
    if sys.platform == "darwin":
        changed += mac_icons(src)
    hashes = {
        path.relative_to(src).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(set(changed))
    }
    (src / "orbit-fork-files.json").write_text(json.dumps(hashes, indent=1, sort_keys=True))
    print(f"{len(hashes)} files changed")
    guard = FORK.parent / "tools" / "guard" / "chrome-logos.py"
    subprocess.run([sys.executable, "-I", str(guard), "check", str(src), "desktop"], check=True)


if __name__ == "__main__":
    main()
