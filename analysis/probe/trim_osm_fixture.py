"""Trim a raw course dump (from osm_course_dump.py, saved on the osm-dump
branch) into a test fixture: only what the hole maps read, tags cut down,
coordinates to 7 decimals. Woods far from the course are left out.
Usage: python trim_osm_fixture.py osm-keperra.json webapp/tests/fixtures/keperra-osm.json"""
import json, sys

KEEP_TAGS = ("golf", "ref", "par", "name", "natural", "landuse", "leisure", "type")
GOLF = {"green", "hole", "bunker", "fairway", "tee", "water_hazard", "lateral_water_hazard"}
src, dst = sys.argv[1], sys.argv[2]
d = json.load(open(src))
b = d["course"][0]["bounds"]
pad = 0.003
box = (b["minlat"] - pad, b["minlon"] - pad, b["maxlat"] + pad, b["maxlon"] + pad)
near = lambda g: g and box[0] <= g["lat"] <= box[2] and box[1] <= g["lon"] <= box[3]
pt = lambda g: {"lat": round(g["lat"], 7), "lon": round(g["lon"], 7)}

def wanted(t):
    return (t.get("golf") in GOLF or t.get("leisure") == "golf_course" or t.get("landuse") == "forest"
            or t.get("natural") in ("wood", "tree_row", "tree"))

out = []
for e in d["elements"]:
    t = e.get("tags", {})
    if not wanted(t):
        continue
    x = {"type": e["type"], "id": e["id"], "tags": {k: v for k, v in t.items() if k in KEEP_TAGS}}
    if e["type"] == "node":
        x.update(pt(e))
    elif e["type"] == "way":
        x["geometry"] = [pt(g) for g in e.get("geometry", []) if g]
    else:
        # Keep whole member ways that come near the course (so rings still close
        # when every member of a ring is near); others are dropped.
        x["members"] = [{"type": m["type"], "role": m.get("role", ""), "geometry": [pt(g) for g in m.get("geometry", []) if g]}
                        for m in e.get("members", []) if m["type"] == "way" and any(near(g) for g in m.get("geometry", []) if g)]
    out.append(x)
json.dump({"note": "Trimmed from OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright",
           "source": "osm-dump branch, " + src, "elements": out}, open(dst, "w"), separators=(",", ":"))
print(len(out), "elements")
