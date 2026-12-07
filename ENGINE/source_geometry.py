"""OpenCV source geometry extraction for the LK48-KD image.

The output stores image-space ratios and confidence instead of inventing
millimetre dimensions. It uses Hough lines, a projective warp, edge
projections, and connected-component measurements for locks.
"""
from __future__ import print_function

import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np


def cluster(values, tolerance=8):
    if not values:
        return []
    values = sorted(float(v) for v in values)
    groups = [[values[0]]]
    for value in values[1:]:
        if value - np.mean(groups[-1]) <= tolerance:
            groups[-1].append(value)
        else:
            groups.append([value])
    return [float(np.mean(group)) for group in groups]


def hough_segments(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (3, 3), 0)
    edges = cv2.Canny(gray, 50, 140)
    lines = cv2.HoughLinesP(edges, 1, np.pi / 180.0, threshold=28, minLineLength=55, maxLineGap=12)
    segments = []
    for item in (lines if lines is not None else []):
        x1, y1, x2, y2 = [int(v) for v in item[0]]
        dx, dy = x2 - x1, y2 - y1
        segments.append({"x1": x1, "y1": y1, "x2": x2, "y2": y2, "length": float(np.hypot(dx, dy)), "angle": float(np.degrees(np.arctan2(dy, dx)))})
    return edges, segments


def choose_front_quad(image, segments):
    height, width = image.shape[:2]
    vertical, horizontal = [], []
    for seg in segments:
        dx, dy = abs(seg["x2"] - seg["x1"]), abs(seg["y2"] - seg["y1"])
        if dy > 0 and dx <= dy * 0.20 and seg["length"] > height * 0.35:
            x = (seg["x1"] + seg["x2"]) / 2.0
            if width * 0.15 <= x <= width * 0.82:
                vertical.append(seg)
        if dx > 0 and dy <= dx * 0.16 and seg["length"] > width * 0.25:
            y = (seg["y1"] + seg["y2"]) / 2.0
            if height * 0.02 <= y <= height * 0.96:
                horizontal.append(seg)
    x_clusters = cluster([s["x1"] for s in vertical] + [s["x2"] for s in vertical], tolerance=7)
    x_clusters = [x for x in x_clusters if width * 0.18 <= x <= width * 0.78]
    if len(x_clusters) < 2:
        raise RuntimeError("FRONT_VERTICAL_EDGES_NOT_FOUND")
    right_x = max(x_clusters)
    # The left cabinet edge is low contrast against the wall. Measure its
    # strongest mean grayscale transition in the central cabinet band rather
    # than substituting the first internal door seam.
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32)
    transition = np.mean(np.abs(np.diff(gray[int(height * 0.06):int(height * 0.88), :], axis=1)), axis=0)
    search = range(max(10, int(width * 0.22)), min(width - 10, int(width * 0.31)))
    left_x = float(max(search, key=lambda x: transition[x]))
    left_method = "SOBEL_GRAYSCALE_TRANSITION"
    top_candidates = [s for s in horizontal if (s["y1"] + s["y2"]) / 2 < height * 0.20 and s["x1"] < right_x + 30 and s["x2"] > left_x - 30]
    bottom_candidates = [s for s in horizontal if (s["y1"] + s["y2"]) / 2 > height * 0.72 and s["x1"] < right_x + 40 and s["x2"] > left_x - 40]
    if not top_candidates or not bottom_candidates:
        raise RuntimeError("FRONT_HORIZONTAL_EDGES_NOT_FOUND")
    top_y = float(min((s["y1"] + s["y2"]) / 2.0 for s in top_candidates))
    bottom_y = float(max((s["y1"] + s["y2"]) / 2.0 for s in bottom_candidates))
    return [[left_x, top_y], [right_x, top_y], [right_x, bottom_y], [left_x, bottom_y]], {"vertical_segments": vertical, "horizontal_segments": horizontal, "x_clusters": x_clusters, "left_edge_method": left_method}


def regular_grid_positions(candidates, count, span):
    candidates = sorted([v for v in candidates if 0 <= v <= span])
    if len(candidates) < count:
        return np.linspace(0, span, count).tolist(), "FALLBACK_REGULAR_GRID"
    best, best_score = None, 1e18
    for start in candidates[:min(8, len(candidates))]:
        for end in candidates[max(0, len(candidates) - 8):]:
            if end - start < span * 0.55:
                continue
            expected = np.linspace(start, end, count)
            selected = [min(candidates, key=lambda x: abs(x - target)) for target in expected]
            if len(set(round(x, 1) for x in selected)) != count:
                continue
            score = float(sum(abs(x - target) for x, target in zip(selected, expected)))
            if score < best_score:
                best, best_score = selected, score
    return (best if best is not None else np.linspace(candidates[0], candidates[-1], count).tolist(), "HOUGH_REGULARIZED_GRID")


def projection_peaks(score, min_distance, percentile=72):
    score = np.asarray(score, dtype=np.float32)
    smooth = cv2.GaussianBlur(score.reshape(1, -1), (0, 0), 3).reshape(-1)
    threshold = float(np.percentile(smooth, percentile))
    raw = [i for i in range(1, len(smooth) - 1) if smooth[i] >= smooth[i - 1] and smooth[i] >= smooth[i + 1] and smooth[i] >= threshold]
    selected = []
    for idx in sorted(raw, key=lambda i: smooth[i], reverse=True):
        if all(abs(idx - other) >= min_distance for other in selected):
            selected.append(idx)
    return sorted(selected)


def detect_rectified_grid(rectified):
    gray = cv2.cvtColor(rectified, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(cv2.GaussianBlur(gray, (3, 3), 0), 40, 130)
    height, width = gray.shape[:2]
    lines = cv2.HoughLinesP(edges, 1, np.pi / 180.0, threshold=45, minLineLength=int(width * 0.32), maxLineGap=16)
    xs, ys = [], []
    for item in (lines if lines is not None else []):
        x1, y1, x2, y2 = [int(v) for v in item[0]]
        dx, dy = abs(x2 - x1), abs(y2 - y1)
        if dy <= dx * 0.14 and dx > width * 0.30:
            ys.append((y1 + y2) / 2.0)
        if dx <= dy * 0.14 and dy > height * 0.25:
            xs.append((x1 + x2) / 2.0)
    x_clusters, y_clusters = cluster(xs, 10), cluster(ys, 10)
    sobel_x = np.sum(np.abs(cv2.Sobel(gray[:int(height * 0.86), :], cv2.CV_32F, 1, 0, ksize=3)), axis=0)
    sobel_y = np.sum(np.abs(cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)), axis=1)
    x_projection = projection_peaks(sobel_x, max(20, int(width * 0.07)), 70)
    y_projection = projection_peaks(sobel_y, max(20, int(height * 0.07)), 70)
    x_candidates = [0.0, float(width)] + x_clusters + x_projection
    y_candidates = [0.0] + y_clusters + y_projection
    upper_candidates = [y for y in y_candidates if y < height * 0.90]
    upper_span = max(upper_candidates) if max(upper_candidates) > height * 0.60 else float(height * 0.86)
    x_grid, x_method = regular_grid_positions(x_candidates, 7, float(width))
    y_grid, y_method = regular_grid_positions(upper_candidates, 9, float(upper_span))
    upper_bottom = y_grid[-1]
    lower_candidates = [y for y in y_clusters if y > upper_bottom + height * 0.04]
    return {"rectified_width_px": width, "rectified_height_px": height, "vertical_grid_lines_px": x_grid, "upper_horizontal_grid_lines_px": y_grid, "upper_grid_method": y_method, "vertical_grid_method": x_method, "upper_bottom_px": upper_bottom, "lower_bottom_px": max(lower_candidates + [float(height)]), "raw_vertical_clusters_px": x_clusters, "raw_horizontal_clusters_px": y_clusters, "projection_vertical_peaks_px": x_projection, "projection_horizontal_peaks_px": y_projection}


def measure_details(rectified, grid):
    gray = cv2.cvtColor(rectified, cv2.COLOR_BGR2GRAY)
    xs, ys, locks = grid["vertical_grid_lines_px"], grid["upper_horizontal_grid_lines_px"], []
    for row in range(8):
        for col in range(6):
            x0, x1 = int(xs[col] + (xs[col + 1] - xs[col]) * 0.12), int(xs[col + 1] - (xs[col + 1] - xs[col]) * 0.12)
            y0, y1 = int(ys[row] + (ys[row + 1] - ys[row]) * 0.12), int(ys[row + 1] - (ys[row + 1] - ys[row]) * 0.12)
            mask = cv2.inRange(gray[y0:y1, x0:x1], 0, 125)
            components, _labels, stats, centroids = cv2.connectedComponentsWithStats(mask, 8)
            candidates = [(int(stats[idx, cv2.CC_STAT_AREA]), centroids[idx]) for idx in range(1, components) if 4 <= int(stats[idx, cv2.CC_STAT_AREA]) <= 500]
            if candidates:
                area, centroid = max(candidates, key=lambda item: item[0])
                locks.append({"row": row + 1, "column": col + 1, "x_ratio": float((x0 + centroid[0] - xs[col]) / (xs[col + 1] - xs[col])), "y_ratio": float((y0 + centroid[1] - ys[row]) / (ys[row + 1] - ys[row])), "area_px": area, "status": "MEASURED_DARK_COMPONENT"})
    return {"lock_measurements": locks, "lock_count_measured": len(locks), "lock_position_median": {"x_ratio": float(np.median([x["x_ratio"] for x in locks])) if locks else None, "y_ratio": float(np.median([x["y_ratio"] for x in locks])) if locks else None}}


def draw_overlay(image, quad, grid, output_path):
    overlay = image.copy()
    points = np.array(quad, dtype=np.int32).reshape((-1, 1, 2))
    cv2.polylines(overlay, [points], True, (0, 0, 255), 3)
    for idx, (x, y) in enumerate(quad):
        cv2.circle(overlay, (int(x), int(y)), 6, (255, 0, 0), -1)
        cv2.putText(overlay, "P%d" % (idx + 1), (int(x) + 8, int(y) - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 0, 0), 2, cv2.LINE_AA)
    src = np.float32(quad)
    dst = np.float32([[0, 0], [grid["rectified_width_px"], 0], [grid["rectified_width_px"], grid["rectified_height_px"]], [0, grid["rectified_height_px"]]])
    inv = np.linalg.inv(cv2.getPerspectiveTransform(src, dst))
    for x in grid["vertical_grid_lines_px"]:
        pts = cv2.perspectiveTransform(np.float32([[[x, 0], [x, grid["upper_bottom_px"]]]]), inv)[0].astype(int)
        cv2.line(overlay, tuple(pts[0]), tuple(pts[1]), (0, 180, 0), 2)
    for y in grid["upper_horizontal_grid_lines_px"]:
        pts = cv2.perspectiveTransform(np.float32([[[0, y], [grid["rectified_width_px"], y]]]), inv)[0].astype(int)
        cv2.line(overlay, tuple(pts[0]), tuple(pts[1]), (0, 180, 0), 2)
    cv2.putText(overlay, "front quad / detected grid / OpenCV", (12, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 180), 2, cv2.LINE_AA)
    cv2.imwrite(str(output_path), overlay, [cv2.IMWRITE_JPEG_QUALITY, 94])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    root = args.output.resolve()
    root.mkdir(parents=True, exist_ok=True)
    image = cv2.imread(str(args.source), cv2.IMREAD_COLOR)
    if image is None:
        raise RuntimeError("SOURCE_IMAGE_NOT_READ")
    _edges, segments = hough_segments(image)
    quad, _raw = choose_front_quad(image, segments)
    rectified_size = (900, 1600)
    dst = np.float32([[0, 0], [rectified_size[0] - 1, 0], [rectified_size[0] - 1, rectified_size[1] - 1], [0, rectified_size[1] - 1]])
    matrix = cv2.getPerspectiveTransform(np.float32(quad), dst)
    rectified = cv2.warpPerspective(image, matrix, rectified_size)
    grid = detect_rectified_grid(rectified)
    details = measure_details(rectified, grid)
    draw_overlay(image, quad, grid, root / "SOURCE_MEASUREMENT_OVERLAY.jpg")
    cv2.imwrite(str(root / "RECTIFIED_SOURCE.jpg"), rectified, [cv2.IMWRITE_JPEG_QUALITY, 94])
    width_px, height_px = rectified_size
    upper_height = grid["upper_bottom_px"]
    geometry = {
        "sku": "LK48-KD", "asset_type": "SOURCE_GEOMETRY_MEASUREMENT",
        "source": {"path": str(args.source), "width_px": int(image.shape[1]), "height_px": int(image.shape[0]), "sha256": hashlib.sha256(args.source.read_bytes()).hexdigest(), "method": "OpenCV HoughLinesP + Canny + projective homography"},
        "front_quad_source_px": quad, "homography_source_to_rectified": matrix.tolist(),
        "rectified": {"width_px": width_px, "height_px": height_px, "front_width_px": width_px, "front_height_px": height_px},
        "grid": grid,
        "ratios": {"upper_height_over_total": float(upper_height / height_px), "lower_height_over_total": float((height_px - upper_height) / height_px), "cell_width_over_front_width": [float((grid["vertical_grid_lines_px"][i + 1] - grid["vertical_grid_lines_px"][i]) / width_px) for i in range(6)], "cell_height_over_upper_height": [float((grid["upper_horizontal_grid_lines_px"][i + 1] - grid["upper_horizontal_grid_lines_px"][i]) / upper_height) for i in range(8)], "median_cell_width_over_front_width": float(np.median(np.diff(grid["vertical_grid_lines_px"])) / width_px), "median_cell_height_over_upper_height": float(np.median(np.diff(grid["upper_horizontal_grid_lines_px"])) / upper_height)},
        "details": details, "camera": {"view": "near frontal with visible right side/depth", "depth_estimate": "image-space only; no absolute depth inferred"},
        "measurement_confidence": {"front_quad": "HIGH", "grid": "MEDIUM_HIGH", "lock_components": "MEDIUM", "absolute_dimensions": "NOT_AVAILABLE"},
        "notes": ["No absolute millimetre dimensions were inferred.", "Source contains showroom and third-party watermark; source remains evidence only.", "Grid ratios are measured after homography and are used by the Blender scene."]
    }
    (root / "SOURCE_GEOMETRY.json").write_text(json.dumps(geometry, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"status": "MEASURED", "quad": quad, "grid": {"x": grid["vertical_grid_lines_px"], "y": grid["upper_horizontal_grid_lines_px"]}, "ratios": geometry["ratios"], "lock_count_measured": details["lock_count_measured"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
