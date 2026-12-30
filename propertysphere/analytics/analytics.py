"""Portfolio metrics and distance search. Reads JSON on stdin, writes JSON."""
import json, math, sys

def distance_km(a, b, c, d):
    p, q = math.radians(a), math.radians(c)
    h = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(d - b) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))

def metrics(x):
    units = x["units"]
    value = sum(u["value"] for u in units)
    return {
        "occupancy_pct": round(100 * x["occupied"] / len(units), 1) if units else 0,
        "gross_yield_pct": round(100 * sum(u["rent"] * 12 for u in units) / value, 2) if value else 0,
        "arrears": sum(d["amount"] for d in x["dues"] if d["overdue"]),
        "maintenance_cost": sum(m["cost"] for m in x["maintenance"]),
        "estimated_value": value,
        "assumptions": "Gross yield at full occupancy, no expenses; value is the owner's recorded figure",
    }

def nearby(x):
    hits = [dict(u, km=round(distance_km(x["lat"], x["lon"], u["lat"], u["lon"]), 1)) for u in x["units"]]
    return sorted((u for u in hits if u["km"] <= x["radius"]), key=lambda u: u["km"])

if __name__ == "__main__":
    data = json.load(sys.stdin)
    json.dump(nearby(data) if "radius" in data else metrics(data), sys.stdout)
