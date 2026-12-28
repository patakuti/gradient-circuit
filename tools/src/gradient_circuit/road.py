"""Where the road's edges are, relative to the racing line.

Design ref: 02_design.md section 4.5.1

Telemetry only says where cars drove. The edges come from
`road_edges/<circuit>.json`: outlines measured on public aerial photographs,
as longitude/latitude, starting beside the start of the course data and
running in driving direction. This module lays the racing line over them and reads
off the distance to each edge.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from importlib import resources

import numpy as np
from scipy.optimize import least_squares
from scipy.spatial import cKDTree

from .centerline import compute_tangent_normal

CAR_HALF_WIDTH_M = 0.95  # web/src/sim/vehicleParams.ts's vehicleHalfWidth

# Cars were on the road, so an edge closer to the racing line than this is
# telemetry smoothing or measurement error.
MIN_HALF_M = 1.1

MAX_HALF_M = 15.0  # no road is wider than this to one side
SAME_STRETCH_M = 150.0  # an edge farther away than this along the lap belongs to another stretch, e.g. over a bridge
ON_VERTEX = 1e-6  # so that rounding can't let a normal slip between two segments
DENSE_STEP_M = 0.5
FIT_STEP = 3  # every n-th sample is plenty for four parameters
FIT_ROBUST_M = 3.0  # offsets beyond this count less
CLEARANCE_WEIGHT = 4.0
MAX_SCALE_ERROR = 0.02


@dataclass(frozen=True)
class RoadEdges:
    left: np.ndarray  # (n, 2) [m], closed outline without the repeated end point; east, north
    right: np.ndarray
    attribution: str


@dataclass(frozen=True)
class Alignment:
    """Similarity transform from course coordinates to the edges' (east, north)."""

    offset: np.ndarray
    rotation: float
    scale: float

    def apply(self, xy: np.ndarray) -> np.ndarray:
        c, s = np.cos(self.rotation), np.sin(self.rotation)
        return self.scale * (xy @ np.array([[c, s], [-s, c]])) + self.offset


def project_lon_lat(lon_lat: np.ndarray, origin: np.ndarray) -> np.ndarray:
    """Meters east/north of `origin` on the WGS84 ellipsoid, for places a few km across."""
    a, e2 = 6378137.0, 0.00669437999014
    lat = np.radians(origin[1])
    w = np.sqrt(1 - e2 * np.sin(lat) ** 2)
    east = np.radians(1) * a * np.cos(lat) / w
    north = np.radians(1) * a * (1 - e2) / w**3
    return (lon_lat - origin) * [east, north]


def load_road_edges(circuit_id: str) -> RoadEdges | None:
    """The measured edges, or None for a circuit nobody has measured."""
    path = resources.files(__package__) / "road_edges" / f"{circuit_id}.json"
    if not path.is_file():
        return None
    doc = json.loads(path.read_text(encoding="utf-8"))
    left, right = np.array(doc["left"]), np.array(doc["right"])
    origin = left.mean(axis=0)
    return RoadEdges(project_lon_lat(left, origin), project_lon_lat(right, origin), doc["attribution"])


def _densify(outline: np.ndarray) -> np.ndarray:
    closed = np.vstack([outline, outline[:1]])
    at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
    s = np.arange(0, at[-1], DENSE_STEP_M)
    return np.column_stack([np.interp(s, at, closed[:, k]) for k in range(2)])


def align(line_xy: np.ndarray, edges: RoadEdges) -> Alignment:
    """Lay the racing line over the road.

    Minimizes the distance from the middle of the road: cars swing to both
    sides of it, and over a lap that cancels out. Being closer to an edge than
    half a car costs extra. Course axes are assumed to point roughly east and
    north, which FastF1's do.
    """
    trees = [cKDTree(_densify(edge)) for edge in (edges.left, edges.right)]
    points = line_xy[::FIT_STEP]
    center = points.mean(axis=0)

    def unpack(p: np.ndarray) -> Alignment:
        # Rotating about the middle of the course keeps the parameters independent.
        turned = Alignment(np.zeros(2), p[2] / 1e3, 1 + p[3] / 1e3)
        return Alignment(p[:2] - turned.apply(center[None])[0], turned.rotation, turned.scale)

    def residuals(p: np.ndarray, clearance_weight: float) -> np.ndarray:
        placed = unpack(p).apply(points)
        left, right = (tree.query(placed)[0] for tree in trees)
        off_center = (left - right) / 2
        too_close = np.clip(CAR_HALF_WIDTH_M - np.minimum(left, right), 0, None)
        return np.concatenate([off_center, clearance_weight * too_close])

    outline = np.vstack([edges.left, edges.right])
    box = lambda xy: (xy.min(axis=0) + xy.max(axis=0)) / 2  # noqa: E731
    start = np.concatenate([box(outline) - box(line_xy) + center, [0, 0]])
    bounds = ([-np.inf, -np.inf, -200, -1e3 * MAX_SCALE_ERROR], [np.inf, np.inf, 200, 1e3 * MAX_SCALE_ERROR])
    # The distance to the road first (far off, left - right says nothing), then the position within it.
    rough = least_squares(
        lambda p: np.minimum(*(tree.query(unpack(p).apply(points))[0] for tree in trees)),
        start, loss="soft_l1", f_scale=5.0, bounds=bounds,
    )
    fine = least_squares(residuals, rough.x, args=(0.0,), loss="soft_l1", f_scale=FIT_ROBUST_M, bounds=bounds)
    fine = least_squares(residuals, fine.x, args=(CLEARANCE_WEIGHT,), loss="soft_l1", f_scale=FIT_ROBUST_M, bounds=bounds)
    return unpack(fine.x)


def distance_along_normal(points: np.ndarray, normals: np.ndarray, outline: np.ndarray) -> np.ndarray:
    """Signed distance from each point of a closed course to `outline` along
    the point's normal: the nearest crossing on the same stretch of the lap.
    NaN where there is none within MAX_HALF_M."""
    a = outline
    ab = np.roll(outline, -1, axis=0) - a
    along = np.cumsum(np.hypot(*ab.T))
    segment_at = (along - np.hypot(*ab.T) / 2) / along[-1]  # fraction of the lap
    result = np.full(len(points), np.nan)
    for i, (p, n) in enumerate(zip(points, normals)):
        apart = np.abs(segment_at - i / len(points))
        near = np.minimum(apart, 1 - apart) * along[-1] < SAME_STRETCH_M
        ap, seg = a[near] - p, ab[near]
        # Solve p + d n = a + u ab for every segment.
        det = seg[:, 0] * n[1] - seg[:, 1] * n[0]
        with np.errstate(divide="ignore", invalid="ignore"):
            d = (seg[:, 0] * ap[:, 1] - seg[:, 1] * ap[:, 0]) / det
            u = (n[0] * ap[:, 1] - n[1] * ap[:, 0]) / det
        hits = d[(u > -ON_VERTEX) & (u < 1 + ON_VERTEX) & (np.abs(d) <= MAX_HALF_M)]
        if len(hits):
            result[i] = hits[np.argmin(np.abs(hits))]
    return result


def measure_half_widths(xyz: np.ndarray, edges: RoadEdges) -> tuple[np.ndarray, np.ndarray, dict]:
    """(width_left, width_right, stats) for each sample of a closed course."""
    alignment = align(xyz[:, :2], edges)
    placed = alignment.apply(xyz[:, :2])
    _, normal = compute_tangent_normal(np.column_stack([placed, np.zeros(len(placed))]), closed=True)
    normal = normal[:, :2]
    # The normal points left; distances come back in course meters.
    left = distance_along_normal(placed, normal, edges.left) / alignment.scale
    right = -distance_along_normal(placed, normal, edges.right) / alignment.scale
    if np.isnan(left).any() or np.isnan(right).any():
        missing = np.where(np.isnan(left) | np.isnan(right))[0]
        raise ValueError(f"no road edge found beside samples {missing[0]}..{missing[-1]} ({len(missing)} in all)")
    stats = {
        "alignment": alignment,
        "closest_edge": float(min(left.min(), right.min())),
        "raised": float(np.mean((left < MIN_HALF_M) | (right < MIN_HALF_M))),
    }
    return np.maximum(left, MIN_HALF_M), np.maximum(right, MIN_HALF_M), stats
