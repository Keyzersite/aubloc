#!/usr/bin/env python3
"""Envoie à AuBloc les avions captés par l'antenne (readsb, tar1090 ou dump1090). Aucune dépendance."""
import json, math, os, sys, time, urllib.request, urllib.error

URL = os.environ.get("AUBLOC_URL", "").rstrip("/")
KEY = os.environ.get("AUBLOC_CLE", "")
SRC = os.environ.get("AUBLOC_SOURCE", "/run/readsb/aircraft.json")
KEEP = ("hex", "flight", "r", "t", "lat", "lon", "alt_baro", "gs", "track", "true_heading", "baro_rate", "squawk", "seen", "seen_pos")


def read():
    if SRC.startswith("http"):
        with urllib.request.urlopen(SRC, timeout=5) as f:
            return json.load(f)
    with open(SRC) as f:
        return json.load(f)


def km(a, b, c, d):
    x = math.radians(d - b) * math.cos(math.radians((a + c) / 2))
    return 6371 * math.hypot(x, math.radians(c - a))


def pick(data, lat, lon):
    late = max(0.0, time.time() - data.get("now", time.time()))
    out = []
    for a in data.get("aircraft", []):
        if "lat" not in a or "lon" not in a or a.get("seen_pos", 99) + late > 30:
            continue
        if lat is not None and km(lat, lon, a["lat"], a["lon"]) > 110:
            continue
        b = {k: a[k] for k in KEEP if k in a}
        b["seen_pos"] = round(a.get("seen_pos", 0) + late, 1)
        out.append(b)
    return out[:250]


def main():
    if not URL.startswith("http") or not KEY:
        sys.exit("Renseigne AUBLOC_URL et AUBLOC_CLE.")
    lat = lon = None
    wait, once = 5, "--essai" in sys.argv
    while True:
        try:
            body = json.dumps({"aircraft": pick(read(), lat, lon)}).encode()
            req = urllib.request.Request(URL + "/api/rx", body, {"Content-Type": "application/json", "X-Antenna": KEY, "User-Agent": "AuBloc-antenne/1.0"})
            with urllib.request.urlopen(req, timeout=10) as f:
                r = json.load(f)
            lat, lon, wait = r.get("lat"), r.get("lon"), max(2, r.get("next", 15))
            if once:
                print("OK,", len(json.loads(body)["aircraft"]), "avions envoyés")
        except urllib.error.HTTPError as e:
            print("Refus du serveur :", e.code, "(clé incorrecte)" if e.code == 401 else "", flush=True)
            wait = 60
        except Exception as e:
            print("Erreur :", e, flush=True)
            wait = 20
        if once:
            return
        time.sleep(wait)


if __name__ == "__main__":
    main()
