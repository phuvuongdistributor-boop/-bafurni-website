"""Extract the locked LK48-KD front geometry directly from the owner SVG.

The SVG is treated as the authoritative front-elevation template.  No image
processing or inferred dimensions are used for the face layout.
"""
from __future__ import print_function

import argparse
import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image, ImageDraw


NUMBER = re.compile(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?")


def f(attrs, key, default=0.0):
    value = attrs.get(key, default)
    match = NUMBER.search(str(value))
    return float(match.group(0)) if match else float(default)


def color(value, fallback):
    value = (value or fallback).strip()
    if value.startswith("#"):
        raw = value[1:]
        if len(raw) == 3:
            raw = "".join(ch * 2 for ch in raw)
        return "#" + raw[:6]
    return fallback


def rect_record(element):
    attrs = element.attrib
    return {
        "x": f(attrs, "x"), "y": f(attrs, "y"),
        "width": f(attrs, "width"), "height": f(attrs, "height"),
        "rx": f(attrs, "rx"),
        "fill": color(attrs.get("fill"), "#d9dde1"),
        "stroke": color(attrs.get("stroke"), "#646d76"),
        "stroke_width": f(attrs, "stroke-width", 0),
    }


def circle_record(element):
    attrs = element.attrib
    return {
        "cx": f(attrs, "cx"), "cy": f(attrs, "cy"), "r": f(attrs, "r"),
        "fill": color(attrs.get("fill"), "#555e67"),
        "stroke": color(attrs.get("stroke"), "none"),
        "stroke_width": f(attrs, "stroke-width", 0),
    }


def parse_svg(path):
    root = ET.parse(str(path)).getroot()
    view_box = [float(v) for v in NUMBER.findall(root.attrib.get("viewBox", "0 0 340 300"))]
    rects = [rect_record(e) for e in root.iter() if e.tag.rsplit("}", 1)[-1] == "rect"]
    circles = [circle_record(e) for e in root.iter() if e.tag.rsplit("}", 1)[-1] == "circle"]

    outer = max(rects, key=lambda r: r["width"] * r["height"])
    upper = [r for r in rects if r["width"] == 26.0 and r["height"] == 22.0]
    lower = [r for r in rects if r["width"] in (81.0,) and r["height"] == 46.0]
    handles = [r for r in rects if r["width"] == 3.0 and r["height"] == 14.0]

    upper.sort(key=lambda r: (r["y"], r["x"]))
    lower.sort(key=lambda r: r["x"])
    handles.sort(key=lambda r: r["x"])
    circles.sort(key=lambda c: (c["cy"], c["cx"]))

    if len(upper) != 48 or len(circles) != 48 or len(lower) != 2 or len(handles) != 2:
        raise ValueError("Unexpected locked SVG geometry: upper=%d locks=%d lower=%d handles=%d" % (len(upper), len(circles), len(lower), len(handles)))

    outer_x, outer_y = outer["x"], outer["y"]
    outer_w, outer_h = outer["width"], outer["height"]
    xs = sorted(set([r["x"] for r in upper] + [r["x"] + r["width"] for r in upper]))
    ys = sorted(set([r["y"] for r in upper] + [r["y"] + r["height"] for r in upper]))

    def norm_x(value):
        return (value - outer_x) / outer_w

    def norm_y(value):
        return (value - outer_y) / outer_h

    data = {
        "asset_type": "LOCKED_SVG_FRONT_GEOMETRY",
        "sku": "LK48-KD",
        "source_svg": str(path),
        "viewbox": view_box,
        "outer": outer,
        "upper_grid": {
            "columns": 6, "rows": 8,
            "vertical_lines_svg": xs,
            "horizontal_lines_svg": ys,
            "rects": upper,
        },
        "locks": circles,
        "lower_doors": lower,
        "handles": handles,
        "ratios": {
            "outer_width_over_height": outer_w / outer_h,
            "upper_height_over_total": (211.0 - 20.0) / outer_h,
            "lower_height_over_total": 46.0 / outer_h,
            "upper_cell_width_over_outer_width": 26.0 / outer_w,
            "upper_cell_height_over_outer_height": 22.0 / outer_h,
            "lower_door_width_over_outer_width": 81.0 / outer_w,
            "lower_door_height_over_outer_height": 46.0 / outer_h,
        },
        "normalized": {
            "outer": {"x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0},
            "upper_rects": [dict(r, x=norm_x(r["x"]), y=norm_y(r["y"]), width=r["width"] / outer_w, height=r["height"] / outer_h) for r in upper],
            "locks": [dict(c, cx=norm_x(c["cx"]), cy=norm_y(c["cy"]), r=c["r"] / outer_w) for c in circles],
            "lower_doors": [dict(r, x=norm_x(r["x"]), y=norm_y(r["y"]), width=r["width"] / outer_w, height=r["height"] / outer_h) for r in lower],
            "handles": [dict(r, x=norm_x(r["x"]), y=norm_y(r["y"]), width=r["width"] / outer_w, height=r["height"] / outer_h) for r in handles],
        },
        "locked_rules": [
            "The SVG coordinates are authoritative for the front elevation.",
            "No inferred absolute millimetre dimensions are present.",
            "No top cap, plinth, decorative ledge, extra lock or extra handle is permitted.",
            "Front faces of doors and frame are coplanar in the Blender scene.",
        ],
    }
    return data


def hex_rgb(value):
    raw = value.lstrip("#")
    return tuple(int(raw[i:i + 2], 16) for i in (0, 2, 4))


def render_reference(data, output, size=1200):
    image = Image.new("RGB", (size, size), "white")
    draw = ImageDraw.Draw(image)
    outer = data["outer"]
    scale = min(900.0 / outer["width"], 1080.0 / outer["height"])
    ox = (size - outer["width"] * scale) / 2.0
    oy = (size - outer["height"] * scale) / 2.0

    def box(r):
        return tuple(round(v) for v in (
            ox + (r["x"] - outer["x"]) * scale,
            oy + (r["y"] - outer["y"]) * scale,
            ox + (r["x"] + r["width"] - outer["x"]) * scale,
            oy + (r["y"] + r["height"] - outer["y"]) * scale,
        ))

    draw.rectangle(box(outer), fill=hex_rgb(outer["fill"]), outline=hex_rgb(outer["stroke"]), width=max(1, round(outer["stroke_width"] * scale)))
    for r in data["upper_grid"]["rects"] + data["lower_doors"]:
        draw.rectangle(box(r), fill=hex_rgb(r["fill"]), outline=hex_rgb(r["stroke"]), width=max(1, round(r["stroke_width"] * scale)))
    for r in data["handles"]:
        draw.rectangle(box(r), fill=hex_rgb(r["fill"]), outline=hex_rgb(r["stroke"]) if r["stroke"] != "none" else None, width=max(1, round(r["stroke_width"] * scale)))
    for c in data["locks"]:
        cx = ox + (c["cx"] - outer["x"]) * scale
        cy = oy + (c["cy"] - outer["y"]) * scale
        rr = c["r"] * scale
        draw.ellipse((round(cx - rr), round(cy - rr), round(cx + rr), round(cy + rr)), fill=hex_rgb(c["fill"]))
    image.save(str(output), format="PNG")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--svg", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    data = parse_svg(args.svg)
    (args.output / "SVG_GEOMETRY.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    render_reference(data, args.output / "SVG_REFERENCE.png")
    print(json.dumps({"upper": len(data["upper_grid"]["rects"]), "locks": len(data["locks"]), "lower": len(data["lower_doors"]), "handles": len(data["handles"]), "svg_geometry": str(args.output / "SVG_GEOMETRY.json")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
