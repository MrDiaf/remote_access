"""Button layouts for the phone's Gameboy mode, saved for every browser."""

from __future__ import annotations

import json
import logging

from .config import DATA_DIR
from .models import GamepadButton, GamepadProfile, GamepadProfiles


log = logging.getLogger(__name__)

STORE = DATA_DIR / "gamepad.json"


def _buttons(*items: tuple[str, float, float, str]) -> list[GamepadButton]:
    return [GamepadButton(code=code, x=x, y=y, size=size) for code, x, y, size in items]


# Used until the user saves their own.
DEFAULTS = GamepadProfiles(
    profiles=[
        GamepadProfile(
            id="game",
            name="Game",
            buttons=_buttons(
                ("Escape", 10, 8, "s"), ("Tab", 26, 8, "s"), ("KeyQ", 74, 8, "s"), ("KeyE", 90, 8, "s"),
                ("KeyW", 26, 58, "m"), ("KeyA", 10, 73, "m"), ("KeyS", 26, 73, "m"), ("KeyD", 42, 73, "m"),
                ("ShiftLeft", 10, 91, "m"), ("Space", 42, 91, "m"),
                ("KeyR", 74, 60, "s"), ("KeyF", 90, 60, "s"),
                ("MouseRight", 70, 85, "m"), ("MouseLeft", 89, 80, "l"),
            ),
        ),
        GamepadProfile(
            id="desktop",
            name="Desktop",
            buttons=_buttons(
                ("Escape", 10, 8, "s"), ("Tab", 26, 8, "s"), ("Backspace", 74, 8, "s"), ("Enter", 90, 8, "s"),
                ("ControlLeft", 10, 90, "m"), ("AltLeft", 27, 90, "m"),
                ("MouseRight", 72, 90, "m"), ("MouseLeft", 89, 90, "m"),
            ),
        ),
    ]
)


def load() -> GamepadProfiles:
    try:
        return GamepadProfiles.model_validate(json.loads(STORE.read_text()))
    except FileNotFoundError:
        return DEFAULTS
    except (OSError, ValueError):
        # Keep the unreadable file for inspection instead of overwriting it.
        log.exception("Cannot read %s; using the default layouts", STORE)
        STORE.replace(STORE.with_suffix(".json.bad"))
        return DEFAULTS


def save(profiles: GamepadProfiles) -> GamepadProfiles:
    STORE.parent.mkdir(parents=True, exist_ok=True)
    temporary = STORE.with_suffix(".json.tmp")
    temporary.write_text(profiles.model_dump_json(indent=1))
    temporary.replace(STORE)
    return profiles
