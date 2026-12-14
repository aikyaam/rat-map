#!/usr/bin/env python3
"""Snapshot the same 311 sources the app reads live.

Usage:
    python3 refresh.py                 # last 365 days
    python3 refresh.py 2025-01-01      # from a date to today

Writes data/snapshot.json and data/snapshot.csv.
This is the repeatable fetch process; the web app queries the live APIs directly.
"""

from __future__ import annotations

import csv
import json
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

UA = {"User-Agent": "rat-map/1.0 (+https://github.com/aikyaam/rat-map)"}
NYC = "https://data.cityofnewyork.us/resource/erm2-nwe9.json"
CHI = "https://data.cityofchicago.org/resource/v6vf-nfxy.json"
BOS_RESOURCE = "254adca6-64ab-4c5c-9fc0-a6da622be185"
BOS_SQL = "https://data.boston.gov/api/3/action/datastore_search_sql"


def get_json(url: str):
    request = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def socrata(endpoint: str, where: str):
    url = f"{endpoint}?$limit=50000&$where={urllib.parse.quote(where)}"
    return get_json(url)


def boston(start: str, end: str):
    sql = (
        f'SELECT case_id, open_date, latitude, longitude, service_name, full_address '
        f'FROM "{BOS_RESOURCE}" WHERE service_name = \'Rat Activity\' '
        f"AND open_date >= '{start}T00:00:00' AND open_date <= '{end}T23:59:59' LIMIT 50000"
    )
    payload = get_json(f"{BOS_SQL}?sql={urllib.parse.quote(sql)}")
    return payload["result"]["records"]


def normalize(city: str, rows, mapping: dict):
    out = []
    for row in rows:
        lat, lng = row.get(mapping["lat"]), row.get(mapping["lng"])
        try:
            lat, lng = float(lat), float(lng)
        except (TypeError, ValueError):
            continue
        raw_date = row.get(mapping["date"])
        if not raw_date:
            continue
        text = str(raw_date)
        if "T" in text and not text.endswith("Z"):
            text += "Z"
        try:
            when = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            continue
        out.append(
            {
                "city": city,
                "date": when.isoformat(),
                "latitude": lat,
                "longitude": lng,
                "standard_type": "Rodent complaint",
                "original_type": row.get(mapping["original"], ""),
                "address": row.get(mapping["address"], ""),
                "record_id": str(row.get(mapping["id"], "")),
            }
        )
    return out


def main() -> int:
    start = sys.argv[1] if len(sys.argv) > 1 else (date.today() - timedelta(days=365)).isoformat()
    end = date.today().isoformat()

    rows = []
    rows += normalize(
        "New York City",
        socrata(NYC, f"complaint_type='Rodent' AND created_date between '{start}T00:00:00' and '{end}T23:59:59'"),
        {"date": "created_date", "lat": "latitude", "lng": "longitude", "original": "descriptor", "address": "incident_address", "id": "unique_key"},
    )
    rows += normalize(
        "Chicago",
        socrata(CHI, f"sr_type like '%Rodent%' AND created_date between '{start}T00:00:00' and '{end}T23:59:59'"),
        {"date": "created_date", "lat": "latitude", "lng": "longitude", "original": "sr_type", "address": "street_address", "id": "sr_number"},
    )
    rows += normalize(
        "Boston",
        boston(start, end),
        {"date": "open_date", "lat": "latitude", "lng": "longitude", "original": "service_name", "address": "full_address", "id": "case_id"},
    )

    out = Path(__file__).parent / "data"
    out.mkdir(exist_ok=True)
    (out / "snapshot.json").write_text(json.dumps(rows, indent=2), encoding="utf-8")

    with (out / "snapshot.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()) if rows else ["city"])
        writer.writeheader()
        writer.writerows(rows)

    print(f"wrote {len(rows):,} records to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
