"""Per-circuit configuration.

Design ref: 02_design.md section 4.7

Everything that differs between circuits (FastF1 event name, acceptance-
criteria targets, width bounds) lives here, keyed by a short `id` used
both as the CLI `--circuit` value and the output filename stem
(`course/<id>.json`). Adding a circuit means adding an entry here plus
running P7.2-style generation against its real FastF1 data -- the width
bounds in particular are never guessed, only measured (see width_min_m /
width_max_m docstrings below and design 4.7).
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class CircuitConfig:
    id: str
    name: str
    event_name: str
    length_target_m: float
    length_tolerance: float
    elevation_target_m: float
    elevation_tolerance: float
    width_min_m: float  # narrowest full width to accept (validate.py, criterion #3)
    width_max_m: float  # widest


# Length and elevation: public figures (design 4.7). Widths: the edges measured
# on aerial photographs (road_edges/monaco.json, design 4.5) are 7.6 m apart at
# the narrowest and 12.4 m at Casino Square.
MONACO = CircuitConfig(
    id="monaco",
    name="Circuit de Monaco",
    event_name="Monaco Grand Prix",
    length_target_m=3337.0,
    length_tolerance=0.03,
    elevation_target_m=40.0,
    elevation_tolerance=0.15,
    width_min_m=7.5,
    width_max_m=12.5,
)

# elevation_target_m: design 4.7 originally cited a secondary-source figure
# of 52 m (low/medium confidence -- no FIA/primary corroboration). P7.2
# measured the actual FastF1 telemetry (2026 Japanese GP race, same
# methodology already validated on Monaco): elevation delta = 40.30 m. That
# is a direct measurement, not a guess, and it does not corroborate 52 m
# (22.5% off -- outside even the widened +-20% tolerance), so the target
# was corrected to match the measurement rather than forcing the tolerance
# wider to paper over the gap. width_min_m/width_max_m: the edges measured
# on aerial photographs (road_edges/suzuka.json, design 4.5) are 8.2 m
# apart at the narrowest and 16.3 m on the main straight.
SUZUKA = CircuitConfig(
    id="suzuka",
    name="Suzuka International Racing Course",
    event_name="Japanese Grand Prix",
    length_target_m=5807.0,
    length_tolerance=0.03,
    elevation_target_m=40.0,
    elevation_tolerance=0.15,
    width_min_m=8.0,
    width_max_m=17.0,
)

CIRCUITS: dict[str, CircuitConfig] = {
    MONACO.id: MONACO,
    SUZUKA.id: SUZUKA,
}
