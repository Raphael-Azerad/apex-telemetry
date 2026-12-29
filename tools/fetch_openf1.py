#!/usr/bin/env python3
"""Fetch a small slice of public OpenF1 data and build APEX's normalized dataset.

Stdlib only. Raw responses are cached in data/raw/ so re-runs do not hit the API.
Source: OpenF1 public API, https://api.openf1.org/v1/ (docs: https://openf1.org/docs/)

Usage: python3 tools/fetch_openf1.py [--session 9586] [--drivers 4,81] [--laps 3]

Each session is written to app/data/session_<key>.js, which registers itself in
window.APEX_SESSIONS[<key>] so several sessions can be loaded with classic <script> tags.
Sessions bundled in 0.2.0:
  python3 tools/fetch_openf1.py --session 9586 --drivers 4,81    # 2024 Monza Q (NOR, PIA)
  python3 tools/fetch_openf1.py --session 9468 --drivers 1,16    # 2024 Sakhir Q (VER, LEC)
  python3 tools/fetch_openf1.py --session 9554 --drivers 63,4    # 2024 Silverstone Q (RUS, NOR)
"""
import argparse, csv, datetime as dt, json, os, sys, time, urllib.parse, urllib.request

BASE = "https://api.openf1.org/v1/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
NORM = os.path.join(ROOT, "data", "normalized")
APPDATA = os.path.join(ROOT, "app", "data")


def get(endpoint, params, cache_name):
    path = os.path.join(RAW, cache_name + ".json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    # OpenF1 uses operators inside keys (date>=...), so build the query by hand.
    q = "&".join(k + "=" + urllib.parse.quote(str(v), safe=":+-.T") for k, v in params)
    url = BASE + endpoint + "?" + q
    print("GET", url)
    req = urllib.request.Request(url, headers={"User-Agent": "apex-telemetry-student-project"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.loads(r.read().decode("utf-8"))
    with open(path, "w") as f:
        json.dump(data, f)
    time.sleep(0.6)  # be polite
    return data


def parse_date(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def iso(d):
    return d.isoformat()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", type=int, default=9586)  # 2024 Italian GP (Monza) qualifying
    ap.add_argument("--drivers", default="4,81")
    ap.add_argument("--laps", type=int, default=3, help="fastest valid laps per driver")
    a = ap.parse_args()
    for d in (RAW, NORM, APPDATA):
        os.makedirs(d, exist_ok=True)

    sess = get("sessions", [("session_key", a.session)], "session_%d" % a.session)
    if not sess:
        sys.exit("Session %d not found" % a.session)
    sess = sess[0]
    meeting = get("meetings", [("meeting_key", sess["meeting_key"])], "meeting_%d" % sess["meeting_key"])
    meeting = meeting[0] if meeting else {}

    drivers_out = []
    for num in [int(x) for x in a.drivers.split(",")]:
        info = get("drivers", [("session_key", a.session), ("driver_number", num)], "driver_%d_%d" % (a.session, num))
        info = info[0] if info else {"driver_number": num}
        laps = get("laps", [("session_key", a.session), ("driver_number", num)], "laps_%d_%d" % (a.session, num))
        valid = [l for l in laps if l.get("lap_duration") and l.get("date_start") and not l.get("is_pit_out_lap")
                 and l.get("duration_sector_1") and l.get("duration_sector_2") and l.get("duration_sector_3")]
        valid.sort(key=lambda l: l["lap_duration"])
        chosen = valid[: a.laps]
        laps_out = []
        for lap in chosen:
            t0 = parse_date(lap["date_start"])
            t1 = t0 + dt.timedelta(seconds=lap["lap_duration"])
            lo, hi = iso(t0 - dt.timedelta(seconds=1.5)), iso(t1 + dt.timedelta(seconds=1.5))
            tag = "%d_%d_L%d" % (a.session, num, lap["lap_number"])
            car = get("car_data", [("session_key", a.session), ("driver_number", num), ("date>", lo), ("date<", hi)], "car_" + tag)
            loc = get("location", [("session_key", a.session), ("driver_number", num), ("date>", lo), ("date<", hi)], "loc_" + tag)
            # Times are stored as seconds relative to the official lap start (date_start).
            carS = [[round((parse_date(c["date"]) - t0).total_seconds(), 4), c.get("speed"), c.get("throttle"), c.get("brake"),
                     c.get("n_gear"), c.get("rpm"), c.get("drs")] for c in car]
            locS = [[round((parse_date(p["date"]) - t0).total_seconds(), 4), p.get("x"), p.get("y"), p.get("z")] for p in loc]
            with open(os.path.join(NORM, "car_%s.csv" % tag), "w", newline="") as f:
                w = csv.writer(f); w.writerow(["t_s", "speed_kmh", "throttle_pct", "brake", "gear", "rpm", "drs"]); w.writerows(carS)
            with open(os.path.join(NORM, "location_%s.csv" % tag), "w", newline="") as f:
                w = csv.writer(f); w.writerow(["t_s", "x", "y", "z"]); w.writerows(locS)
            laps_out.append({
                "lap_number": lap["lap_number"], "lap_duration": lap["lap_duration"], "date_start": lap["date_start"],
                "sectors": [lap["duration_sector_1"], lap["duration_sector_2"], lap["duration_sector_3"]],
                "car": carS, "loc": locS,
            })
        drivers_out.append({
            "number": num, "name": info.get("full_name"), "acronym": info.get("name_acronym"),
            "team": info.get("team_name"), "colour": info.get("team_colour"), "laps": laps_out,
        })

    out = {
        "synthetic": False,
        "meta": {
            "source": "OpenF1 public API",
            "source_url": BASE,
            "docs_url": "https://openf1.org/docs/",
            "retrieved": dt.date.today().isoformat(),
            "session_key": a.session, "session_name": sess.get("session_name"), "year": sess.get("year"),
            "meeting_key": sess.get("meeting_key"), "meeting_name": meeting.get("meeting_name"),
            "circuit": sess.get("circuit_short_name"), "country": sess.get("country_name"),
            "car_fields": ["t_s", "speed_kmh", "throttle_pct", "brake", "gear", "rpm", "drs"],
            "loc_fields": ["t_s", "x", "y", "z"],
            "note": "Times are seconds relative to the lap's official date_start. Public broadcast-derived data (~3.7 Hz car_data, ~4 Hz location), not team telemetry.",
        },
        "drivers": drivers_out,
    }
    js_name = "session_%d.js" % a.session
    with open(os.path.join(APPDATA, js_name), "w") as f:
        f.write("/* Generated by tools/fetch_openf1.py from the OpenF1 public API. Do not edit by hand. */\n")
        f.write("window.APEX_SESSIONS = window.APEX_SESSIONS || {};\n")
        f.write("window.APEX_SESSIONS[%d] = " % a.session)
        json.dump(out, f, separators=(",", ":"))
        f.write(";\n")
    with open(os.path.join(NORM, "laps_%d.json" % a.session), "w") as f:
        json.dump({"meta": out["meta"], "drivers": [{k: v for k, v in d.items() if k != "laps"} | {"laps": [
            {k: v for k, v in l.items() if k not in ("car", "loc")} for l in d["laps"]]} for d in drivers_out]}, f, indent=1)
    print("Wrote app/data/" + js_name)


if __name__ == "__main__":
    main()
