/**
 * Weather Calendar for Google Calendar
 * ------------------------------------
 * 1. Daily summary: an all-day event each day with high/low, conditions,
 *    rain chance + total, wind, UV, sunrise/sunset.
 * 2. Hourly rain: a 1-hour event for every hour with forecast rain >= RAIN_MIN_MM,
 *    showing chance (%) and volume (mm).
 *
 * Data: Open-Meteo (free, no API key). Events are kept in sync. Changed ones are
 * edited in place, ones no longer forecast are removed, and past events are left
 * alone as a record.
 *
 * SETUP: see the steps at the bottom of this file.
 */

const CONFIG = {
  // ← Put your suburb's coordinates here (right-click a spot in Google Maps to copy them)
  LATITUDE: -33.8688,
  LONGITUDE: 151.2093,
  PLACE_NAME: 'Sydney',

  TIMEZONE: 'Australia/Sydney',
  DAYS: 7,                      // forecast length, 1–16

  DAILY_CALENDAR: 'Weather',
  RAIN_CALENDAR: 'Weather',     // change to e.g. 'Rain' for a separate calendar you can hide/show

  RAIN_MIN_MM: 0.1,             // hour gets a block if forecast rain >= this

  // Rain block colour by volume (mm in the hour). Checked top to bottom, first match wins.
  // Google only allows its 11 preset event colours. The blue ones, lightest to darkest, are:
  // PALE_BLUE ("Lavender"), CYAN ("Peacock") and BLUE ("Blueberry").
  RAIN_COLOURS: [
    { minMm: 5, colour: CalendarApp.EventColor.BLUE },      // heavy: deep blue
    { minMm: 1, colour: CalendarApp.EventColor.CYAN },      // moderate: bright blue
    { minMm: 0, colour: CalendarApp.EventColor.PALE_BLUE }, // light: pale blue
  ],
  REFRESH_HOURS: 2,             // must be 1, 2, 4, 6, 8 or 12
};

const TAG = 'weatherKey';
const HOUR_MS = 60 * 60 * 1000;

/** Main job: run on a timer. */
function syncWeather() {
  if (Session.getScriptTimeZone() !== CONFIG.TIMEZONE) {
    throw new Error(
      `Script time zone is ${Session.getScriptTimeZone()} but CONFIG.TIMEZONE is ${CONFIG.TIMEZONE}. ` +
      'Set "timeZone" in appsscript.json to match (see setup step 4).');
  }

  const data = fetchForecast_();
  const now = new Date();
  const dailyCal = getOrCreateCalendar_(CONFIG.DAILY_CALENDAR);
  const rainCal = getOrCreateCalendar_(CONFIG.RAIN_CALENDAR);

  /** key -> { cal, allDay, date | start/end, title, description } */
  const desired = new Map();

  // ---- Daily summaries ----
  const d = data.daily;
  d.time.forEach((day, i) => {
    const w = describeCode_(d.weather_code[i]);
    const hi = Math.round(d.temperature_2m_max[i]);
    const lo = Math.round(d.temperature_2m_min[i]);
    const rainMm = d.precipitation_sum[i] ?? 0;
    const rainPct = d.precipitation_probability_max[i];

    let title = `${w.emoji} ${hi}°/${lo}° ${w.label}`;
    if (rainMm >= CONFIG.RAIN_MIN_MM) {
      title += ` · ${rainPct != null ? rainPct + '% ' : ''}${fmtMm_(rainMm)}`;
    }

    const lines = [
      `Conditions: ${w.label}`,
      `High / low: ${hi}°C / ${lo}°C`,
      `Rain: ${rainPct != null ? rainPct + '% chance, ' : ''}${fmtMm_(rainMm)} total`,
      `Wind: up to ${Math.round(d.wind_speed_10m_max[i])} km/h ${compass_(d.wind_direction_10m_dominant[i])}, ` +
        `gusts ${Math.round(d.wind_gusts_10m_max[i])} km/h`,
      `UV: ${uvText_(d.uv_index_max[i])}`,
      `Sunrise ${fmtTime_(parseLocal_(d.sunrise[i]))} · Sunset ${fmtTime_(parseLocal_(d.sunset[i]))}`,
      '',
      `Open-Meteo forecast for ${CONFIG.PLACE_NAME}`,
    ];

    desired.set('day:' + day, {
      cal: dailyCal, allDay: true, date: parseLocal_(day),
      title, description: lines.join('\n'),
    });
  });

  // ---- Hourly rain blocks ----
  const h = data.hourly;
  h.time.forEach((t, i) => {
    const mm = h.precipitation[i] ?? 0;
    if (mm < CONFIG.RAIN_MIN_MM) return;
    const start = parseLocal_(t);
    const end = new Date(start.getTime() + HOUR_MS);
    if (end <= now) return; // don't touch hours already gone

    const pct = h.precipitation_probability[i];
    const title = `🌧 ${pct != null ? pct + '% · ' : ''}${fmtMm_(mm)}`;
    const description = [
      pct != null ? `Chance of rain: ${pct}%` : null,
      `Expected rainfall: ${fmtMm_(mm)}`,
      '',
      `Open-Meteo forecast for ${CONFIG.PLACE_NAME}`,
    ].filter(x => x !== null).join('\n');

    const colour = CONFIG.RAIN_COLOURS.find(c => mm >= c.minMm).colour;

    desired.set('rain:' + t, { cal: rainCal, allDay: false, start, end, title, description, colour });
  });

  // ---- Sync with what's already in the calendar(s) ----
  const rangeStart = parseLocal_(d.time[0]);
  const rangeEnd = new Date(parseLocal_(d.time[d.time.length - 1]).getTime() + 26 * HOUR_MS);
  const calendars = [dailyCal, rainCal].filter((c, i, arr) =>
    arr.findIndex(x => x.getId() === c.getId()) === i);

  const seen = new Set();
  let created = 0, updated = 0, deleted = 0;

  calendars.forEach(cal => {
    cal.getEvents(rangeStart, rangeEnd).forEach(ev => {
      const key = ev.getTag(TAG);
      if (!key) return; // not ours, leave it

      const spec = desired.get(key);
      const wanted = spec && spec.cal.getId() === cal.getId() && !seen.has(key);
      if (!wanted) {
        if (ev.getEndTime() > now) { ev.deleteEvent(); deleted++; } // stale future event
        return;
      }
      seen.add(key);
      let changed = false;
      if (ev.getTitle() !== spec.title) { ev.setTitle(spec.title); changed = true; }
      if (ev.getDescription() !== spec.description) { ev.setDescription(spec.description); changed = true; }
      if (spec.colour && ev.getColor() !== String(spec.colour)) { ev.setColor(spec.colour); changed = true; }
      if (changed) updated++;
    });
  });

  desired.forEach((spec, key) => {
    if (seen.has(key)) return;
    const ev = spec.allDay
      ? spec.cal.createAllDayEvent(spec.title, spec.date, { description: spec.description })
      : spec.cal.createEvent(spec.title, spec.start, spec.end, { description: spec.description });
    ev.setTag(TAG, key);
    ev.removeAllReminders();
    if (spec.colour) ev.setColor(spec.colour);
    created++;
  });

  console.log(`Weather sync done: ${created} created, ${updated} updated, ${deleted} removed.`);
}

/** Run this once to set up the timer (and do a first sync). */
function installTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'syncWeather')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncWeather').timeBased().everyHours(CONFIG.REFRESH_HOURS).create();
  syncWeather();
}

/** Optional: removes every event this script created, past and future, plus the timer. */
function removeAllWeatherEvents() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'syncWeather')
    .forEach(t => ScriptApp.deleteTrigger(t));
  const names = [...new Set([CONFIG.DAILY_CALENDAR, CONFIG.RAIN_CALENDAR])];
  const from = new Date(Date.now() - 365 * 24 * HOUR_MS);
  const to = new Date(Date.now() + 30 * 24 * HOUR_MS);
  names.forEach(n => CalendarApp.getCalendarsByName(n).forEach(cal =>
    cal.getEvents(from, to).forEach(ev => { if (ev.getTag(TAG)) ev.deleteEvent(); })));
}

// ---------------------------------------------------------------- helpers

function fetchForecast_() {
  const params = {
    latitude: CONFIG.LATITUDE,
    longitude: CONFIG.LONGITUDE,
    timezone: CONFIG.TIMEZONE,
    forecast_days: CONFIG.DAYS,
    wind_speed_unit: 'kmh',
    daily: [
      'weather_code', 'temperature_2m_max', 'temperature_2m_min',
      'precipitation_sum', 'precipitation_probability_max',
      'wind_speed_10m_max', 'wind_gusts_10m_max', 'wind_direction_10m_dominant',
      'uv_index_max', 'sunrise', 'sunset',
    ].join(','),
    hourly: 'precipitation,precipitation_probability',
  };
  const qs = Object.keys(params).map(k => k + '=' + encodeURIComponent(params[k])).join('&');
  const res = UrlFetchApp.fetch('https://api.open-meteo.com/v1/forecast?' + qs, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error(`Open-Meteo error ${res.getResponseCode()}: ${res.getContentText()}`);
  }
  return JSON.parse(res.getContentText());
}

function getOrCreateCalendar_(name) {
  return CalendarApp.getCalendarsByName(name)[0] ||
    CalendarApp.createCalendar(name, { timeZone: CONFIG.TIMEZONE });
}

/** Open-Meteo returns local times like "2026-11-29" or "2026-11-29T14:00". */
function parseLocal_(s) {
  return Utilities.parseDate(s, CONFIG.TIMEZONE, s.length === 10 ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm");
}

function fmtTime_(date) {
  return Utilities.formatDate(date, CONFIG.TIMEZONE, 'h:mma').toLowerCase();
}

function fmtMm_(mm) {
  return `${mm.toFixed(1)} mm`;
}

function compass_(deg) {
  if (deg == null) return '';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}

function uvText_(uv) {
  if (uv == null) return 'n/a';
  const r = Math.round(uv);
  const cat = r <= 2 ? 'Low' : r <= 5 ? 'Moderate' : r <= 7 ? 'High' : r <= 10 ? 'Very high' : 'Extreme';
  return `${r} (${cat})`;
}

/** WMO weather codes → emoji + label */
function describeCode_(code) {
  const map = {
    0: ['☀️', 'Clear'], 1: ['🌤️', 'Mostly clear'], 2: ['⛅', 'Partly cloudy'], 3: ['☁️', 'Overcast'],
    45: ['🌫️', 'Fog'], 48: ['🌫️', 'Freezing fog'],
    51: ['🌦️', 'Light drizzle'], 53: ['🌦️', 'Drizzle'], 55: ['🌦️', 'Heavy drizzle'],
    56: ['🌧️', 'Freezing drizzle'], 57: ['🌧️', 'Freezing drizzle'],
    61: ['🌧️', 'Light rain'], 63: ['🌧️', 'Rain'], 65: ['🌧️', 'Heavy rain'],
    66: ['🌧️', 'Freezing rain'], 67: ['🌧️', 'Freezing rain'],
    71: ['🌨️', 'Light snow'], 73: ['🌨️', 'Snow'], 75: ['❄️', 'Heavy snow'], 77: ['🌨️', 'Snow grains'],
    80: ['🌦️', 'Light showers'], 81: ['🌧️', 'Showers'], 82: ['⛈️', 'Heavy showers'],
    85: ['🌨️', 'Snow showers'], 86: ['🌨️', 'Heavy snow showers'],
    95: ['⛈️', 'Thunderstorm'], 96: ['⛈️', 'Thunderstorm, hail'], 99: ['⛈️', 'Severe thunderstorm, hail'],
  };
  const [emoji, label] = map[code] || ['🌡️', 'Unknown'];
  return { emoji, label };
}

/*
 * SETUP
 * 1. Go to https://script.google.com → New project. Name it "Weather Calendar".
 * 2. Replace everything in Code.gs with this file.
 * 3. Set LATITUDE / LONGITUDE / PLACE_NAME at the top for your suburb.
 * 4. Project Settings (gear icon) → tick "Show appsscript.json manifest file in editor".
 *    Open appsscript.json and set:  "timeZone": "Australia/Sydney"
 * 5. Back in Code.gs, choose installTrigger in the function dropdown → Run.
 *    Approve the permissions (Calendar + external requests). It will create the
 *    "Weather" calendar, fill it in, and refresh every REFRESH_HOURS hours.
 */
