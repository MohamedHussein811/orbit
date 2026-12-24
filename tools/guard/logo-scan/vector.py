import html

ANDROID = "{http://schemas.android.com/apk/res/android}"


def colour(value):
    if not value or value.startswith(("@", "?")):
        return "#888"
    v = value.lstrip("#")
    if len(v) == 8:
        a = int(v[:2], 16) / 255
        return f"rgba({int(v[2:4], 16)},{int(v[4:6], 16)},{int(v[6:8], 16)},{a:.2f})"
    if len(v) == 3:
        v = "".join(c * 2 for c in v)
    return "#" + v[-6:]


def vector_to_svg(text):
    import xml.etree.ElementTree as ET
    try:
        node = ET.fromstring(text)
    except ET.ParseError:
        return None
    if node.tag != "vector":
        return None
    w = node.get(ANDROID + "viewportWidth", "24")
    h = node.get(ANDROID + "viewportHeight", "24")
    parts = []
    defs = []
    AAPT = "{http://schemas.android.com/aapt}attr"

    def paint(el, attr):
        value = el.get(ANDROID + attr)
        if value:
            return colour(value)
        for a in el.findall(AAPT):
            if a.get("name") == "android:" + attr:
                grad = a.find("gradient")
                if grad is None:
                    continue
                stops = [i.get(ANDROID + "color") for i in grad.findall("item")]
                stops = stops or [grad.get(ANDROID + "startColor"), grad.get(ANDROID + "endColor")]
                gid = f"g{len(defs)}"
                body = "".join(f'<stop offset="{k / max(1, len(stops) - 1):.2f}" stop-color="{colour(c)}"/>' for k, c in enumerate(stops) if c)
                defs.append(f'<linearGradient id="{gid}">{body}</linearGradient>')
                return f"url(#{gid})"
        return None

    def walk(el):
        for child in el:
            if child.tag == "path":
                d = child.get(ANDROID + "pathData", "")
                fill = paint(child, "fillColor")
                stroke = paint(child, "strokeColor")
                sw = child.get(ANDROID + "strokeWidth", "1")
                alpha = child.get(ANDROID + "fillAlpha", "1")
                attrs = f'd="{html.escape(d)}" fill="{fill or "none"}" fill-opacity="{alpha}"'
                if child.get(ANDROID + "fillType") == "evenOdd":
                    attrs += ' fill-rule="evenodd"'
                if stroke:
                    attrs += f' stroke="{stroke}" stroke-width="{sw}"'
                parts.append(f"<path {attrs}/>")
            elif child.tag == "group":
                tx = child.get(ANDROID + "translateX", "0")
                ty = child.get(ANDROID + "translateY", "0")
                sx = child.get(ANDROID + "scaleX", "1")
                sy = child.get(ANDROID + "scaleY", "1")
                px = child.get(ANDROID + "pivotX", "0")
                py = child.get(ANDROID + "pivotY", "0")
                rot = child.get(ANDROID + "rotation", "0")
                clip = child.find("clip-path")
                clip_attr = ""
                if clip is not None:
                    cid = f"c{len(defs)}"
                    defs.append(f'<clipPath id="{cid}"><path d="{html.escape(clip.get(ANDROID + "pathData", ""))}"/></clipPath>')
                    clip_attr = f' clip-path="url(#{cid})"'
                parts.append(f'<g transform="translate({tx} {ty}) translate({px} {py}) rotate({rot}) scale({sx} {sy}) translate(-{px} -{py})"><g{clip_attr}>')
                walk(child)
                parts.append("</g></g>")
            elif child.tag in ("clip-path", AAPT):
                continue
            else:
                walk(child)

    walk(node)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="96" height="96"><defs>{"".join(defs)}</defs>{"".join(parts)}</svg>'
