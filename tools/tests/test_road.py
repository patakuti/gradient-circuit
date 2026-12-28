"""Unit tests for reading the road's edges off measured outlines (design 4.5.1)."""

from __future__ import annotations

import numpy as np
import pytest

from gradient_circuit.circuits import CIRCUITS
from gradient_circuit.centerline import reparameterize_uniform
from gradient_circuit.road import (
    CAR_HALF_WIDTH_M, MIN_HALF_M, RoadEdges, distance_along_normal, load_road_edges, measure_half_widths,
)


def _oval(n: int = 1600) -> tuple[np.ndarray, np.ndarray]:
    """A counterclockwise ellipse-like center line with (left) normals."""
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    xy = np.column_stack([300 * np.cos(t) + 40 * np.cos(2 * t), 180 * np.sin(t)])
    d = np.roll(xy, -1, axis=0) - np.roll(xy, 1, axis=0)
    d /= np.hypot(*d.T)[:, None]
    return xy, np.column_stack([-d[:, 1], d[:, 0]])


def _with_z(xy: np.ndarray) -> np.ndarray:
    return np.column_stack([xy, np.zeros(len(xy))])


def test_racing_line_off_the_middle_gets_unequal_halves():
    middle, normal = _oval()
    swing = 3.0 * np.sin(np.linspace(0, 2 * np.pi * 9, len(middle), endpoint=False))
    line = middle + normal * swing[:, None]
    edges = RoadEdges(middle + normal * 6, middle - normal * 6, "")
    # Course coordinates have their own origin and a slight rotation.
    a = 0.02
    moved = line @ np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]]) + [500, -200]
    left, right, stats = measure_half_widths(_with_z(moved), edges)
    assert left + right == pytest.approx(12.0, abs=0.3)
    assert left == pytest.approx(6 - swing, abs=0.3)
    assert stats["raised"] == 0


def test_edge_is_never_closer_than_half_a_car():
    middle, normal = _oval()
    line = middle + normal * (5.8 * np.exp(-(((np.arange(len(middle)) - 400) / 60) ** 2)))[:, None]
    left, _, stats = measure_half_widths(_with_z(line), RoadEdges(middle + normal * 6, middle - normal * 6, ""))
    assert left.min() == MIN_HALF_M > CAR_HALF_WIDTH_M
    assert stats["raised"] > 0


def test_road_crossing_over_is_not_mistaken_for_the_edge():
    # A figure eight: at the crossing the other road's edges are the closest.
    t = np.linspace(0, 2 * np.pi, 2400, endpoint=False)
    _, xy = reparameterize_uniform(np.column_stack([400 * np.sin(t), 200 * np.sin(2 * t), 0 * t]))
    xy = xy[:, :2]
    d = np.roll(xy, -1, axis=0) - np.roll(xy, 1, axis=0)
    d /= np.hypot(*d.T)[:, None]
    normal = np.column_stack([-d[:, 1], d[:, 0]])
    assert distance_along_normal(xy, normal, xy + normal * 5) == pytest.approx(5.0, abs=0.05)


@pytest.mark.parametrize("circuit_id", sorted(CIRCUITS))
def test_measured_outlines_are_closed_and_start_together(circuit_id):
    edges = load_road_edges(circuit_id)
    if edges is None:
        pytest.skip("not measured yet")
    for outline in (edges.left, edges.right):
        steps = np.hypot(*(np.roll(outline, -1, axis=0) - outline).T)
        assert steps.max() < 40
    assert np.hypot(*(edges.left[0] - edges.right[0])) < 20
    assert edges.attribution
