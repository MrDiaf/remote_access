import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pydantic import ValidationError

from app import gamepad
from app.models import GamepadProfiles


def profiles(**changes) -> dict:
    profile = {"id": "p1", "name": "Shooter", "buttons": [{"code": "KeyQ", "x": 10, "y": 20, "size": "l"}]}
    return {"profiles": [{**profile, **changes}]}


class GamepadTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Path(tmp.name) / "data" / "gamepad.json"
        patch = mock.patch.object(gamepad, "STORE", self.store)
        patch.start()
        self.addCleanup(patch.stop)

    def test_starts_with_default_layouts(self):
        self.assertEqual([profile.name for profile in gamepad.load().profiles], ["Game", "Desktop"])

    def test_saved_layouts_come_back(self):
        saved = gamepad.save(GamepadProfiles.model_validate(profiles()))
        self.assertEqual(gamepad.load(), saved)
        self.assertEqual(saved.profiles[0].buttons[0].code, "KeyQ")

    def test_sideways_places_are_optional_and_kept(self):
        buttons = [{"code": "KeyQ", "x": 10, "y": 20}, {"code": "KeyE", "x": 10, "y": 20, "wide": {"x": 5, "y": 50}}]
        gamepad.save(GamepadProfiles.model_validate(profiles(buttons=buttons)))
        old, placed = gamepad.load().profiles[0].buttons
        self.assertIsNone(old.wide)
        self.assertEqual((placed.x, placed.wide.x, placed.wide.y), (10, 5, 50))

    def test_layouts_saved_before_opacity_get_the_default(self):
        self.assertEqual(GamepadProfiles.model_validate(profiles()).profiles[0].opacity, 40)
        gamepad.save(GamepadProfiles.model_validate(profiles(opacity=75)))
        self.assertEqual(gamepad.load().profiles[0].opacity, 75)

    def test_joysticks_are_kept_next_to_buttons(self):
        stick = {"kind": "joystick", "codes": ["KeyW", "KeyD", "KeyS", "KeyA"], "rotation": 45, "x": 20, "y": 70}
        gamepad.save(GamepadProfiles.model_validate(profiles(buttons=[{"code": "KeyQ", "x": 1, "y": 1}, stick])))
        button, joystick = gamepad.load().profiles[0].buttons
        self.assertEqual((button.kind, button.code), ("button", "KeyQ"))
        self.assertEqual((joystick.kind, joystick.codes, joystick.rotation), ("joystick", stick["codes"], 45))

    def test_touch_areas_are_kept_next_to_buttons(self):
        area = {"kind": "touch", "x": 60, "y": 40, "w": 50, "h": 30, "wide": {"x": 55, "y": 50, "w": 40, "h": 60}}
        gamepad.save(GamepadProfiles.model_validate(profiles(buttons=[{"code": "KeyQ", "x": 1, "y": 1}, area])))
        button, touch = gamepad.load().profiles[0].buttons
        self.assertEqual(button.code, "KeyQ")
        self.assertEqual((touch.kind, touch.w, touch.h, touch.wide.w), ("touch", 50, 30, 40))

    def test_unreadable_file_is_kept(self):
        self.store.parent.mkdir()
        self.store.write_text("{broken")
        self.assertEqual(gamepad.load(), gamepad.DEFAULTS)
        self.assertEqual(self.store.with_suffix(".json.bad").read_text(), "{broken")

    def test_bad_layouts_are_refused(self):
        bad = [
            {"profiles": []},
            {"profiles": profiles()["profiles"] * 2},
            profiles(name="   "),
            profiles(sensitivity=100),
            profiles(opacity=0),
            profiles(opacity=101),
            profiles(buttons=[{"code": "Key Q<", "x": 1, "y": 1}]),
            profiles(buttons=[{"code": "KeyQ", "x": 101, "y": 1}]),
            profiles(buttons=[{"code": "KeyQ", "x": 1, "y": 1, "wide": {"x": 1, "y": -1}}]),
            profiles(buttons=[{"kind": "joystick", "codes": ["KeyW"], "x": 1, "y": 1}]),
            profiles(buttons=[{"kind": "joystick", "codes": ["KeyW"] * 9, "x": 1, "y": 1}]),
            profiles(buttons=[{"kind": "joystick", "codes": ["KeyW", "Key W"], "x": 1, "y": 1}]),
            profiles(buttons=[{"kind": "joystick", "codes": ["KeyW", "KeyS"], "rotation": 360, "x": 1, "y": 1}]),
            profiles(buttons=[{"kind": "joystick", "code": "KeyW", "x": 1, "y": 1}]),
            profiles(buttons=[{"kind": "lever", "code": "KeyW", "x": 1, "y": 1}]),
            profiles(buttons=[{"kind": "touch", "x": 50, "y": 50}]),
            profiles(buttons=[{"kind": "touch", "x": 50, "y": 50, "w": 2, "h": 30}]),
            profiles(buttons=[{"kind": "touch", "x": 50, "y": 50, "w": 30, "h": 101}]),
            profiles(buttons=[{"kind": "touch", "x": 50, "y": 50, "w": 30, "h": 30, "wide": {"x": 1, "y": 1}}]),
            profiles(buttons=[{"x": 50, "y": 50, "w": 30, "h": 30}]),
        ]
        for case in bad:
            with self.subTest(case=case), self.assertRaises(ValidationError):
                GamepadProfiles.model_validate(case)


if __name__ == "__main__":
    unittest.main()
