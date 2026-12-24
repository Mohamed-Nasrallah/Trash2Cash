"""
Detect and track small objects that touch or approach a circle in a video.

Usage:
    python vision/track_circle_catchers.py --input input.mp4 --output annotated.mp4
    python vision/track_circle_catchers.py --input input.mp4 --output annotated.mp4 --calibrate-only

The script uses only OpenCV:
  - Hough circles to find the target circle.
  - Background subtraction and contour filtering for small moving objects.
  - Lightweight centroid matching to keep stable IDs across frames.
"""

from __future__ import annotations

import argparse
import math
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


@dataclass
class Track:
    track_id: int
    bbox: tuple[int, int, int, int]
    center: tuple[int, int]
    missed: int = 0


class CentroidTracker:
    def __init__(self, max_distance: int = 55, max_missed: int = 12) -> None:
        self.max_distance = max_distance
        self.max_missed = max_missed
        self.next_id = 1
        self.tracks: dict[int, Track] = {}

    def update(self, detections: list[tuple[int, int, int, int]]) -> list[Track]:
        centers = [bbox_center(box) for box in detections]
        unmatched_tracks = set(self.tracks)
        unmatched_detections = set(range(len(detections)))
        matches: list[tuple[int, int]] = []

        pairs: list[tuple[float, int, int]] = []
        for track_id, track in self.tracks.items():
            for det_index, center in enumerate(centers):
                pairs.append((distance(track.center, center), track_id, det_index))

        for dist, track_id, det_index in sorted(pairs):
            if dist > self.max_distance:
                continue
            if track_id not in unmatched_tracks or det_index not in unmatched_detections:
                continue
            matches.append((track_id, det_index))
            unmatched_tracks.remove(track_id)
            unmatched_detections.remove(det_index)

        for track_id, det_index in matches:
            self.tracks[track_id] = Track(
                track_id=track_id,
                bbox=detections[det_index],
                center=centers[det_index],
                missed=0,
            )

        for track_id in list(unmatched_tracks):
            track = self.tracks[track_id]
            track.missed += 1
            if track.missed > self.max_missed:
                del self.tracks[track_id]

        for det_index in unmatched_detections:
            track_id = self.next_id
            self.next_id += 1
            self.tracks[track_id] = Track(
                track_id=track_id,
                bbox=detections[det_index],
                center=centers[det_index],
                missed=0,
            )

        return [track for track in self.tracks.values() if track.missed == 0]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Draw bounding boxes around small objects that catch/touch a circle."
    )
    parser.add_argument("--input", required=True, help="Input video path.")
    parser.add_argument("--output", required=True, help="Annotated output video path.")
    parser.add_argument(
        "--circle-roi",
        default=None,
        help="Optional circle search ROI as x,y,w,h if auto-detection sees wrong circles.",
    )
    parser.add_argument(
        "--circle",
        default=None,
        help="Optional fixed circle as x,y,r. Use this when the circle is stationary.",
    )
    parser.add_argument(
        "--min-area",
        type=int,
        default=None,
        help="Minimum small-object area. Default is estimated from video size.",
    )
    parser.add_argument(
        "--max-area",
        type=int,
        default=None,
        help="Maximum small-object area. Default is estimated from video size.",
    )
    parser.add_argument(
        "--touch-margin",
        type=int,
        default=None,
        help="Extra pixels around the circle counted as touching/catching. Default uses circle size.",
    )
    parser.add_argument(
        "--calibrate-only",
        action="store_true",
        help="Inspect the video and print suggested --circle, --min-area, and --touch-margin values.",
    )
    parser.add_argument(
        "--detect-all",
        action="store_true",
        help="Draw every small moving object, not only objects near the circle.",
    )
    parser.add_argument(
        "--inside-circle",
        action="store_true",
        help="Track objects anywhere inside/touching the circle. Default tracks only the circle boundary.",
    )
    parser.add_argument(
        "--show",
        action="store_true",
        help="Preview while processing. Press q to stop.",
    )
    return parser.parse_args()


def parse_triplet(value: str, name: str) -> tuple[int, int, int]:
    try:
        parts = tuple(int(part.strip()) for part in value.split(","))
    except ValueError as exc:
        raise SystemExit(f"{name} must contain integers: {value}") from exc
    if len(parts) != 3:
        raise SystemExit(f"{name} must be formatted as x,y,r: {value}")
    return parts


def parse_quad(value: str, name: str) -> tuple[int, int, int, int]:
    try:
        parts = tuple(int(part.strip()) for part in value.split(","))
    except ValueError as exc:
        raise SystemExit(f"{name} must contain integers: {value}") from exc
    if len(parts) != 4:
        raise SystemExit(f"{name} must be formatted as x,y,w,h: {value}")
    return parts


def estimate_object_area_limits(
    width: int,
    height: int,
    min_area: int | None,
    max_area: int | None,
) -> tuple[int, int]:
    frame_area = width * height
    estimated_min = max(8, frame_area // 90000)
    estimated_max = max(estimated_min + 20, frame_area // 350)
    return min_area or estimated_min, max_area or estimated_max


def estimate_touch_margin(circle: tuple[int, int, int] | None, requested: int | None) -> int:
    if requested is not None:
        return requested
    if circle is None:
        return 14
    return max(8, int(circle[2] * 0.22))


def bbox_center(box: tuple[int, int, int, int]) -> tuple[int, int]:
    x, y, w, h = box
    return x + w // 2, y + h // 2


def distance(a: tuple[int, int], b: tuple[int, int]) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def clamp_bbox(
    box: tuple[int, int, int, int], frame_shape: tuple[int, int, int]
) -> tuple[int, int, int, int]:
    x, y, w, h = box
    frame_h, frame_w = frame_shape[:2]
    x = max(0, min(x, frame_w - 1))
    y = max(0, min(y, frame_h - 1))
    w = max(1, min(w, frame_w - x))
    h = max(1, min(h, frame_h - y))
    return x, y, w, h


def detect_circle(
    frame: np.ndarray,
    previous: tuple[int, int, int] | None,
    roi: tuple[int, int, int, int] | None,
) -> tuple[int, int, int] | None:
    search = frame
    offset_x = 0
    offset_y = 0
    if roi is not None:
        x, y, w, h = clamp_bbox(roi, frame.shape)
        search = frame[y : y + h, x : x + w]
        offset_x = x
        offset_y = y

    gray = cv2.cvtColor(search, cv2.COLOR_BGR2GRAY)
    gray = cv2.medianBlur(gray, 5)

    min_dim = min(gray.shape[:2])
    min_radius = max(6, min_dim // 40)
    max_radius = max(min_radius + 2, min_dim // 3)
    circles = cv2.HoughCircles(
        gray,
        cv2.HOUGH_GRADIENT,
        dp=1.2,
        minDist=max(24, min_dim // 6),
        param1=90,
        param2=24,
        minRadius=min_radius,
        maxRadius=max_radius,
    )

    if circles is None:
        return previous

    candidates = np.round(circles[0]).astype(int)
    candidates[:, 0] += offset_x
    candidates[:, 1] += offset_y

    if previous is None:
        frame_center = (frame.shape[1] // 2, frame.shape[0] // 2)
        chosen = min(candidates, key=lambda c: distance((c[0], c[1]), frame_center))
    else:
        chosen = min(candidates, key=lambda c: distance((c[0], c[1]), previous[:2]))

    return int(chosen[0]), int(chosen[1]), int(chosen[2])


def circle_intersects_bbox(
    circle: tuple[int, int, int], box: tuple[int, int, int, int], margin: int
) -> bool:
    cx, cy, radius = circle
    x, y, w, h = box
    closest_x = min(max(cx, x), x + w)
    closest_y = min(max(cy, y), y + h)
    return distance((cx, cy), (closest_x, closest_y)) <= radius + margin


def bbox_touches_circle_boundary(
    circle: tuple[int, int, int], box: tuple[int, int, int, int], margin: int
) -> bool:
    cx, cy, radius = circle
    x, y, w, h = box
    corners = [
        (x, y),
        (x + w, y),
        (x, y + h),
        (x + w, y + h),
        bbox_center(box),
    ]
    distances = [distance((cx, cy), point) for point in corners]
    return min(distances) - margin <= radius <= max(distances) + margin


def find_small_moving_objects(
    frame: np.ndarray,
    foreground_mask: np.ndarray,
    min_area: int,
    max_area: int,
) -> list[tuple[int, int, int, int]]:
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    mask = cv2.morphologyEx(foreground_mask, cv2.MORPH_OPEN, kernel, iterations=1)
    mask = cv2.dilate(mask, kernel, iterations=2)

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes: list[tuple[int, int, int, int]] = []

    frame_area = frame.shape[0] * frame.shape[1]
    max_reasonable_area = min(max_area, frame_area // 12)

    for contour in contours:
        area = cv2.contourArea(contour)
        if area < min_area or area > max_reasonable_area:
            continue
        x, y, w, h = cv2.boundingRect(contour)
        if w < 3 or h < 3:
            continue
        if max(w, h) / max(1, min(w, h)) > 6:
            continue
        boxes.append((x, y, w, h))

    return boxes


def sample_video_settings(
    cap: cv2.VideoCapture,
    width: int,
    height: int,
    fixed_circle: tuple[int, int, int] | None,
    circle_roi: tuple[int, int, int, int] | None,
    min_area: int,
    max_area: int,
    max_frames: int = 90,
) -> tuple[tuple[int, int, int] | None, list[tuple[int, int, int, int]]]:
    circle = fixed_circle
    bg = cv2.createBackgroundSubtractorMOG2(
        history=max(60, max_frames),
        varThreshold=22,
        detectShadows=False,
    )
    boxes: list[tuple[int, int, int, int]] = []

    original_pos = cap.get(cv2.CAP_PROP_POS_FRAMES)
    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)

    for frame_index in range(max_frames):
        ok, frame = cap.read()
        if not ok:
            break
        if fixed_circle is None and (frame_index % 5 == 0 or circle is None):
            circle = detect_circle(frame, circle, circle_roi)
        mask = bg.apply(frame)
        boxes.extend(find_small_moving_objects(frame, mask, min_area, max_area))

    cap.set(cv2.CAP_PROP_POS_FRAMES, original_pos)
    return circle, boxes


def print_calibration(
    circle: tuple[int, int, int] | None,
    boxes: list[tuple[int, int, int, int]],
    min_area: int,
    max_area: int,
    touch_margin: int,
) -> None:
    print("Suggested settings:")
    if circle is None:
        print("  --circle: not found automatically; use --circle x,y,r after checking one frame")
    else:
        print(f"  --circle {circle[0]},{circle[1]},{circle[2]}")
    print(f"  --min-area {min_area}")
    print(f"  --max-area {max_area}")
    print(f"  --touch-margin {touch_margin}")
    print(f"  moving boxes sampled: {len(boxes)}")


def draw_label(
    frame: np.ndarray,
    text: str,
    origin: tuple[int, int],
    color: tuple[int, int, int],
) -> None:
    x, y = origin
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.5
    thickness = 1
    (text_w, text_h), baseline = cv2.getTextSize(text, font, scale, thickness)
    top = max(0, y - text_h - baseline - 5)
    cv2.rectangle(frame, (x, top), (x + text_w + 6, top + text_h + baseline + 4), color, -1)
    cv2.putText(frame, text, (x + 3, top + text_h + 1), font, scale, (0, 0, 0), thickness, cv2.LINE_AA)


def process_video(args: argparse.Namespace) -> None:
    input_path = Path(args.input)
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        raise SystemExit(f"Could not open input video: {input_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    writer = cv2.VideoWriter(
        str(output_path),
        cv2.VideoWriter_fourcc(*"mp4v"),
        fps,
        (width, height),
    )
    if not writer.isOpened():
        cap.release()
        raise SystemExit(f"Could not create output video: {output_path}")

    fixed_circle = parse_triplet(args.circle, "--circle") if args.circle else None
    circle_roi = parse_quad(args.circle_roi, "--circle-roi") if args.circle_roi else None
    min_area, max_area = estimate_object_area_limits(
        width,
        height,
        args.min_area,
        args.max_area,
    )
    sampled_circle, sampled_boxes = sample_video_settings(
        cap,
        width,
        height,
        fixed_circle,
        circle_roi,
        min_area,
        max_area,
    )
    touch_margin = estimate_touch_margin(sampled_circle, args.touch_margin)

    if args.calibrate_only:
        print_calibration(sampled_circle, sampled_boxes, min_area, max_area, touch_margin)
        cap.release()
        writer.release()
        output_path.unlink(missing_ok=True)
        return

    print_calibration(sampled_circle, sampled_boxes, min_area, max_area, touch_margin)

    circle = fixed_circle or sampled_circle
    bg = cv2.createBackgroundSubtractorMOG2(
        history=350,
        varThreshold=22,
        detectShadows=False,
    )
    tracker = CentroidTracker()
    frame_index = 0

    while True:
        ok, frame = cap.read()
        if not ok:
            break

        if fixed_circle is None and (frame_index % 5 == 0 or circle is None):
            circle = detect_circle(frame, circle, circle_roi)

        mask = bg.apply(frame)
        boxes = find_small_moving_objects(frame, mask, min_area, max_area)

        if circle is not None and not args.detect_all:
            touches_target = circle_intersects_bbox if args.inside_circle else bbox_touches_circle_boundary
            boxes = [
                box
                for box in boxes
                if touches_target(circle, box, max(touch_margin, circle[2] // 3))
            ]

        tracks = tracker.update(boxes)

        if circle is not None:
            cx, cy, radius = circle
            cv2.circle(frame, (cx, cy), radius, (0, 220, 255), 2)
            cv2.circle(frame, (cx, cy), 2, (0, 220, 255), -1)
            draw_label(frame, "target circle", (max(0, cx - radius), max(18, cy - radius - 4)), (0, 220, 255))

        for track in tracks:
            x, y, w, h = track.bbox
            if circle is None:
                touching = False
            elif args.inside_circle:
                touching = circle_intersects_bbox(circle, track.bbox, touch_margin)
            else:
                touching = bbox_touches_circle_boundary(circle, track.bbox, touch_margin)
            color = (0, 255, 0) if touching else (255, 140, 0)
            label = f"catcher #{track.track_id}" if touching else f"object #{track.track_id}"
            cv2.rectangle(frame, (x, y), (x + w, y + h), color, 2)
            cv2.circle(frame, track.center, 2, color, -1)
            draw_label(frame, label, (x, max(18, y - 4)), color)

        writer.write(frame)

        if args.show:
            cv2.imshow("circle catcher tracking", frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break

        frame_index += 1

    cap.release()
    writer.release()
    if args.show:
        cv2.destroyAllWindows()

    print(f"Wrote annotated video: {output_path}")


def main() -> None:
    process_video(parse_args())


if __name__ == "__main__":
    main()
