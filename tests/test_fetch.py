"""Unit tests for tools/fetch_openf1.py helpers and dataset consistency with the raw cache (no network)."""
import json, os, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import fetch_openf1 as F  # noqa: E402


class FetchTests(unittest.TestCase):
    def test_parse_date_handles_offset_and_z(self):
        a = F.parse_date("2024-08-31T15:02:50.589000+00:00")
        b = F.parse_date("2024-08-31T15:02:50.589000Z")
        self.assertEqual(a, b)

    @unittest.skipUnless(all(os.path.exists(os.path.join(ROOT, "data", "normalized", "laps_%d.json" % k)) for k in (9586,9468,9554)), "Requires local OpenF1 sessions")
    def test_dataset_matches_raw_cache(self):
        for key in SESSION_KEYS:
            with self.subTest(session=key):
                self.check_session(key)

    def check_session(self, key):
        with open(os.path.join(ROOT, "app", "data", "session_%d.js" % key)) as f:
            txt = f.read()
        prefix = "window.APEX_SESSIONS[%d] = " % key
        data = json.loads(txt[txt.index(prefix) + len(prefix):].strip().rstrip(";"))
        self.assertFalse(data["synthetic"])
        self.assertEqual(data["meta"]["session_key"], key)
        self.assertTrue(data["meta"]["retrieved"] and data["meta"]["source_url"].startswith("https://api.openf1.org/"))
        meta = data["meta"]
        for d in data["drivers"]:
            with open(os.path.join(RAW_DIR, "laps_%d_%d.json" % (meta["session_key"], d["number"]))) as f:
                raw = {l["lap_number"]: l for l in json.load(f)}
            for lap in d["laps"]:
                r = raw[lap["lap_number"]]
                self.assertAlmostEqual(lap["lap_duration"], r["lap_duration"])
                self.assertEqual(lap["sectors"], [r["duration_sector_1"], r["duration_sector_2"], r["duration_sector_3"]])
                self.assertFalse(r["is_pit_out_lap"])
                # every car sample time is relative to the official lap start
                self.assertTrue(all(-2 < s[0] < lap["lap_duration"] + 2 for s in lap["car"]))


RAW_DIR = os.path.join(ROOT, "data", "raw")
SESSION_KEYS = (9586, 9468, 9554)

if __name__ == "__main__":
    unittest.main()
