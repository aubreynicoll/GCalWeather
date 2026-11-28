# GCalWeather ⛅

Put the weather forecast in your Google Calendar, right next to your plans.

GCalWeather is a small Google Apps Script that keeps a dedicated **Weather** calendar up to date with:

- **Daily summaries**: an all-day event at the top of each day with the high and low, conditions, chance of rain and total rainfall, wind, UV index, and sunrise and sunset.
- **Hourly rain blocks**: a one-hour event for every hour with rain in the forecast. Each block shows the chance of rain and the expected volume, and its shade of blue gets darker as the rain gets heavier.

It runs on Google's servers on a timer, so once it's set up there's nothing to keep running. Forecasts come from [Open-Meteo](https://open-meteo.com/), which is free and doesn't need an API key.

## What it looks like

**Daily summary (all-day event)**

```
⛅ 28°/19° Partly cloudy · 70% 4.2 mm
```

```
Conditions: Partly cloudy
High / low: 28°C / 19°C
Rain: 70% chance, 4.2 mm total
Wind: up to 25 km/h NE, gusts 45 km/h
UV: 11 (Extreme)
Sunrise 5:39am · Sunset 7:58pm

Open-Meteo forecast for Sydney
```

**Hourly rain block (1-hour event)**

```
🌧 60% · 1.2 mm
```

Rain blocks are colour-coded by how much rain is forecast for that hour:

| Rain in the hour | Event colour | Shade      |
| ---------------- | ------------ | ---------- |
| under 1 mm       | Lavender     | Pale blue  |
| 1 to 5 mm        | Peacock      | Bright blue |
| 5 mm or more     | Blueberry    | Deep blue  |

## Setup

You need a Google account and about five minutes on a computer.

1. **Create a project.** Go to [script.google.com](https://script.google.com), click **New project**, and rename it to something like *Weather Calendar*.
2. **Add the code.** Replace the contents of `Code.gs` with [`Code.gs`](Code.gs) from this repo, then save.
3. **Set your location.** In Google Maps, right-click your suburb or town and click the coordinates to copy them. In the `CONFIG` block at the top of `Code.gs`, set `LATITUDE`, `LONGITUDE` and `PLACE_NAME`.
4. **Set the time zone.** Open **Project Settings** (the gear icon) and tick *Show "appsscript.json" manifest file in editor*. Open `appsscript.json` and set `"timeZone"` to your [IANA time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), such as `"Australia/Sydney"`. It must match `CONFIG.TIMEZONE`, or daily events can land on the wrong day.
5. **Install it.** Choose `installTrigger` from the function dropdown and click **Run**.
6. **Authorise it.** Google will warn that the app isn't verified. That's expected for a script you're running yourself. Click **Advanced**, then **Go to Weather Calendar (unsafe)**, then **Allow**.

The script creates the **Weather** calendar, fills in the forecast, and refreshes it every 2 hours from then on. The calendar syncs to the Google Calendar app on your phone as well.

> **Using clasp?** This repo includes `appsscript.json`, so you can `clasp create --type standalone` and `clasp push` instead of copying and pasting.

## Configuration

All settings live in the `CONFIG` object at the top of `Code.gs`.

| Setting          | Default            | What it does |
| ---------------- | ------------------ | ------------ |
| `LATITUDE` / `LONGITUDE` | Sydney CBD | Where the forecast is for. |
| `PLACE_NAME`     | `'Sydney'`         | The place name shown in event descriptions. |
| `TIMEZONE`       | `'Australia/Sydney'` | Must match `timeZone` in `appsscript.json`. |
| `DAYS`           | `7`                | How many days ahead to forecast (1 to 16). |
| `DAILY_CALENDAR` | `'Weather'`        | The calendar for daily summaries. It's created if it doesn't exist. |
| `RAIN_CALENDAR`  | `'Weather'`        | The calendar for rain blocks. Set a different name, such as `'Rain'`, to get a calendar you can show or hide separately. |
| `RAIN_MIN_MM`    | `0.1`              | The minimum forecast rain (mm) for an hour to get a block. |
| `RAIN_COLOURS`   | see above          | The volume cut-offs and colours for rain blocks. Google only allows its 11 preset event colours. |
| `REFRESH_HOURS`  | `2`                | How often to refresh. Must be 1, 2, 4, 6, 8 or 12. Run `installTrigger` again after changing it. |

## How it works

On each run, `syncWeather()`:

1. Fetches daily and hourly data from the Open-Meteo forecast API.
2. Works out which events *should* exist: one per day, plus one per future hour with rain at or above `RAIN_MIN_MM`.
3. Compares those against the events it made last time. It finds its own events through a private tag, so it never touches anything else in your calendars. Then it:
   - **edits** events whose title, details or colour have changed,
   - **creates** new ones,
   - **deletes** future events that are no longer forecast (for example, rain that's dropped out of the forecast).

Past events are left alone, so the calendar doubles as a record of what was forecast. New events have no reminders, so you won't get notifications.

Because it only changes what has changed, a refresh usually makes just a handful of edits and stays well within Apps Script's [daily quotas](https://developers.google.com/apps-script/guides/services/quotas).

## Functions

| Function                  | Use it to… |
| ------------------------- | ---------- |
| `installTrigger()`        | Set up (or reset) the refresh timer and run a sync straight away. |
| `syncWeather()`           | Run a sync by hand. The timer calls this. |
| `removeAllWeatherEvents()`| Stop the timer and delete every event this script created. Delete the calendar itself in Google Calendar if you don't want it any more. |

## Troubleshooting

- **"Script time zone is … but CONFIG.TIMEZONE is …"**: set `timeZone` in `appsscript.json` to match `CONFIG.TIMEZONE` (setup step 4).
- **No rain blocks**: either no rain is forecast, or it's all under `RAIN_MIN_MM`. Check Open-Meteo for your coordinates.
- **Events don't appear on your phone**: in the Google Calendar app, go to **Settings → Weather** and make sure **Sync** is on.
- **Want to change the calendar's colour?** In Google Calendar, use the three-dot menu next to **Weather**. Rain blocks keep their own colours.

## Credits

Weather data from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://open-meteo.com/en/license). Weather icons are standard emoji.

## License

[MIT](LICENSE)
