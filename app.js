const $ = (sel) => document.querySelector(sel);
const SOURCES = window.SOURCES;
const MAX_MAP_POINTS = 20000;
const state = { records: [], loaded: false };

const map = L.map("map", { preferCanvas: true, worldCopyJump: true }).setView([39.5, -98.35], 4);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 18,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const layer = L.layerGroup().addTo(map);

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function toDate(value) {
  if (!value) return null;
  let text = String(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(text) && !/[zZ]|[+-]\d\d:?\d\d$/.test(text)) text += "Z";
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function defaultDates() {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - 90);
  $("#from").value = isoDate(from);
  $("#to").value = isoDate(to);
}

function buildCities() {
  $("#cities").innerHTML = SOURCES.map((source) => `
    <label class="city">
      <input type="checkbox" value="${source.id}" checked>
      <span class="dot" style="background:${source.color}"></span>
      ${escapeHtml(source.name)}
    </label>`).join("");
  $("#coverage").innerHTML = SOURCES.map((source) => `
    <li><b>${escapeHtml(source.name)}</b> — ${escapeHtml(source.coverage)}
      <a href="${source.source}" target="_blank" rel="noopener">source</a></li>`).join("");
}

async function fetchSocrata(source, from, to) {
  const where = encodeURIComponent(source.where(from, to));
  const url = `${source.endpoint}?$limit=50000&$where=${where}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${source.short}: ${response.status}`);
  return response.json();
}

async function fetchCkan(source, from, to) {
  const url = `https://data.boston.gov/api/3/action/datastore_search_sql?sql=${encodeURIComponent(source.sql(from, to))}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${source.short}: ${response.status}`);
  const data = await response.json();
  if (!data.success) throw new Error(`${source.short}: ${data.error?.message || "query failed"}`);
  return data.result.records;
}

function normalize(source, rows) {
  const out = [];
  for (const row of rows || []) {
    const date = toDate(row[source.fields.date]);
    const lat = Number(row[source.fields.lat]);
    const lng = Number(row[source.fields.lng]);
    if (!date || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      city: source.id,
      cityName: source.name,
      color: source.color,
      date,
      lat,
      lng,
      type: "Rodent complaint",
      original: row[source.fields.original] || "",
      address: row[source.fields.address] || "",
      id: String(row[source.fields.id] ?? ""),
      source: source.source,
    });
  }
  return out;
}

function renderMap(records) {
  layer.clearLayers();
  if (!records.length) return;
  const step = Math.max(1, Math.ceil(records.length / MAX_MAP_POINTS));
  const points = [];
  for (let i = 0; i < records.length; i += step) {
    const record = records[i];
    const marker = L.circleMarker([record.lat, record.lng], {
      radius: 3,
      weight: 0,
      fillColor: record.color,
      fillOpacity: 0.62,
    });
    marker.bindPopup(
      `<div class="popup"><b>${escapeHtml(record.original || record.type)}</b>` +
      `<span>${escapeHtml(record.cityName)} · ${record.date.toLocaleDateString()}</span><br>` +
      `<span>${escapeHtml(record.address)}</span></div>`,
    );
    marker.addTo(layer);
    points.push([record.lat, record.lng]);
  }
  if (points.length) map.fitBounds(L.latLngBounds(points).pad(0.12), { maxZoom: 12 });
  $("#status").textContent = step > 1
    ? `Showing ${points.length.toLocaleString()} of ${records.length.toLocaleString()} points on the map (sampled for speed). CSV includes all.`
    : "";
}

function updateStats(records) {
  $("#stats").hidden = records.length === 0;
  $("#count").textContent = records.length.toLocaleString();
  $("#cityCount").textContent = new Set(records.map((record) => record.city)).size;
  if (records.length) {
    const dates = records.map((record) => record.date.getTime());
    $("#range").textContent = `${new Date(Math.min(...dates)).toLocaleDateString()} – ${new Date(Math.max(...dates)).toLocaleDateString()}`;
  } else {
    $("#range").textContent = "—";
  }
  $("#csv").disabled = records.length === 0;
}

function toCsv(records) {
  const header = ["city", "date", "latitude", "longitude", "standard_type", "original_type", "address", "source", "record_id"];
  const lines = [header.join(",")];
  for (const record of records) {
    const row = [
      record.cityName,
      record.date.toISOString(),
      record.lat,
      record.lng,
      record.type,
      record.original,
      record.address,
      record.source,
      record.id,
    ].map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`);
    lines.push(row.join(","));
  }
  return lines.join("\n");
}

function downloadCsv() {
  const blob = new Blob([toCsv(state.records)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `rat-complaints-${$("#from").value}-to-${$("#to").value}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function load() {
  const from = $("#from").value;
  const to = $("#to").value;
  const selected = [...document.querySelectorAll("#cities input:checked")].map((input) => input.value);
  const status = $("#status");
  status.className = "status";

  if (!from || !to || from > to) {
    status.className = "status error";
    status.textContent = "Choose a valid date range.";
    return;
  }
  if (!selected.length) {
    status.className = "status error";
    status.textContent = "Select at least one city.";
    return;
  }

  status.textContent = "Fetching city 311 data…";
  $("#load").disabled = true;

  const tasks = SOURCES.filter((source) => selected.includes(source.id)).map(async (source) => {
    const rows = source.kind === "ckan" ? await fetchCkan(source, from, to) : await fetchSocrata(source, from, to);
    return { source, records: normalize(source, rows) };
  });
  const settled = await Promise.allSettled(tasks);

  const records = [];
  const errors = [];
  for (const result of settled) {
    if (result.status === "fulfilled") records.push(...result.value.records);
    else errors.push(result.reason?.message || "request failed");
  }

  const seen = new Set();
  state.records = records
    .filter((record) => {
      const key = `${record.city}:${record.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.date - a.date);
  state.loaded = true;

  updateStats(state.records);
  renderMap(state.records);
  $("#load").disabled = false;

  if (errors.length) {
    status.className = "status error";
    status.textContent = `${state.records.length.toLocaleString()} records loaded. Failed: ${errors.join("; ")}`;
  } else {
    status.textContent = `${state.records.length.toLocaleString()} records loaded from ${new Set(state.records.map((record) => record.city)).size} cities.`;
  }
}

buildCities();
defaultDates();
$("#load").addEventListener("click", load);
$("#csv").addEventListener("click", downloadCsv);
load();
