"""Test the release-selection policy independently of the network and build."""
import importlib.util
import io
import json
import pathlib
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "stage_photo_parity", pathlib.Path(__file__).with_name("stage-photo-parity.py")
)
parity = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parity)


def release(version, *, draft=False, prerelease=False, windows=True):
    return {
        "tag_name": f"starry-wolf-{version}",
        "draft": draft,
        "prerelease": prerelease,
        "assets": [{"name": f"Starry-Wolf-{version}-win-x64-portable.zip"}] if windows else [],
    }


class ReleaseParityTests(unittest.TestCase):
    def setUp(self):
        pin = patch.dict(parity.lock, release="starry-wolf-0.2.33")
        pin.start()
        self.addCleanup(pin.stop)

    def gate(self, *releases):
        with patch.object(parity.urllib.request, "urlopen", return_value=io.BytesIO(json.dumps(releases).encode())):
            parity.release_gate()

    def test_latest_windows_release_wins_independent_of_order(self):
        self.gate(release("0.2.28"), release("0.2.33"), release("0.2.9"))

    def test_future_windows_release_blocks_stale_pin(self):
        with self.assertRaisesRegex(SystemExit, "parity pin is stale"):
            self.gate(release("0.2.33"), release("0.2.34"))

    def test_unpublished_and_non_windows_are_not_windows_upgrades(self):
        self.gate(
            release("0.2.35", draft=True),
            release("0.2.34", prerelease=True),
            release("0.2.36", windows=False),
            release("0.2.33"),
        )

    def test_missing_windows_release_never_passes(self):
        with self.assertRaisesRegex(SystemExit, "parity pin is stale"):
            self.gate(release("0.2.33", windows=False))

    def test_network_error_never_passes(self):
        with patch.object(parity.urllib.request, "urlopen", side_effect=TimeoutError):
            with self.assertRaises(TimeoutError):
                parity.release_gate()


if __name__ == "__main__":
    unittest.main()
