# US Rat Map

A consolidated, filterable map of **rat complaints from US city 311 systems**:
New York City, Chicago and Boston.

**Live:** https://aikyaam.github.io/rat-map/

Built for [poidh bounty #1570](https://poidh.xyz/base/bounty/1570).

## What it does

- Fetches rodent complaints directly from each city's public 311 API.
- Standardizes date, coordinates, type and source, while keeping the city's
  original classification (`original_type`).
- Maps every geolocated complaint (canvas renderer, sampled above 20k points for speed).
- Filters by city and a custom start/end date.
- Exports the current selection as CSV with latitude and longitude.
- Keeps a repeatable snapshot process in `refresh.py`.

## Cities and coverage

| City | Dataset | Filter | Notes |
|---|---|---|---|
| New York City | [311 Service Requests](https://data.cityofnewyork.us/Social-Services/311-Service-Requests-from-2010-to-Present/erm2-nwe9) | `complaint_type='Rodent'` | DOHMH rodent complaints, 2010–present |
| Chicago | [311 Service Requests](https://data.cityofchicago.org/Service-Requests/311-Service-Requests/v6vf-nfxy) | `sr_type like '%Rodent%'` | Rodent baiting / rat complaints |
| Boston | [311 Service Requests](https://data.boston.gov/dataset/311-service-requests) | `service_name='Rat Activity'` | Current 311 system |

All three expose CORS-enabled public JSON, so the app reads them directly in the
browser — no backend and no API key.

## Run locally

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

## Repeatable fetch (snapshot)

```bash
python3 refresh.py            # last 365 days
python3 refresh.py 2025-01-01 # from a date to today
```

Writes `data/snapshot.json` and `data/snapshot.csv` using the same filters.

## Adding a city

Add an entry to `sources.js` with the endpoint, filter, field mapping and source
link. Socrata and CKAN (Boston) adapters are included.

## Limits

- Rows without coordinates are dropped (they cannot be mapped or exported with lat/lng).
- Chicago/NYC queries are capped at 50,000 rows per request; the UI reports if a
  range is truncated.
- Boston's "Rat Activity" is in the current 311 system; older years may live in
  separate resources.
- Complaint volume reflects reporting behavior, not the rat population.
- Map points above 20,000 are sampled for rendering; the CSV is complete.

## License

MIT
