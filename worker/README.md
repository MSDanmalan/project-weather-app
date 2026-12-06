# Weather API Worker

The Cloudflare Worker provides `GET /api/weather?city=<city>` for the ATMOSPHERE frontend. It requests a three-day forecast from WeatherAPI and returns a validated, normalized response containing current conditions, the next 24 consecutive hourly entries, and three daily entries including today.

## Response contract

The response contains only these fields:

- `location`: `name`, `country`, `localtime`, `tz_id`
- `current`: `temp_c`, `feelslike_c`, `humidity`, `wind_kph`, `is_day`, and `condition` (`text`, `code`)
- `hourly`: 24 entries with `time_epoch`, `time`, `temp_c`, `condition` (`text`, `code`), and `chance_of_rain`
- `daily`: 3 entries with `date`, `min_temp_c`, `max_temp_c`, `condition` (`text`, `code`), and `chance_of_rain`

The hourly window starts at the upstream observation timestamp, uses epoch values for filtering and ordering, and remains consecutive across forecast-day boundaries. Upstream `current.is_day` must be the integer `0` or `1`; the Worker returns it as a boolean.

Abbreviated example (the live response contains 24 hourly entries and 3 daily entries):

```json
{
  "location": {
    "name": "Lagos",
    "country": "Nigeria",
    "localtime": "2026-11-26 14:30",
    "tz_id": "Africa/Lagos"
  },
  "current": {
    "temp_c": 32.5,
    "feelslike_c": 35.1,
    "humidity": 60,
    "wind_kph": 12.6,
    "is_day": true,
    "condition": { "text": "Partly cloudy", "code": 1003 }
  },
  "hourly": [
    {
      "time_epoch": 1795701600,
      "time": "2026-11-26 15:00",
      "temp_c": 33,
      "condition": { "text": "Partly cloudy", "code": 1003 },
      "chance_of_rain": 10
    }
  ],
  "daily": [
    {
      "date": "2026-11-26",
      "min_temp_c": 24,
      "max_temp_c": 34,
      "condition": { "text": "Partly cloudy", "code": 1003 },
      "chance_of_rain": 20
    }
  ]
}
```

## Local development

Install dependencies and set the local secret:

```sh
npm ci
```

Set `WEATHER_API_KEY` in `worker/.dev.vars`; Wrangler exposes it to the local Worker as `env.WEATHER_API_KEY`. Keep `.dev.vars` private; it is excluded by `.gitignore`.

Start the Worker in one terminal:

```sh
npm run worker:dev
```

Wrangler serves it at `http://localhost:8787`. The Worker CORS allowlist contains the production frontend origin, `https://msdanmalan.github.io`, and the local frontend origin, `http://localhost:8080`.

### Connect the local frontend to the local Worker

The frontend selects its Worker URL from the `WEATHER_WORKER_BASE_URL` constant in `src/logic.js`. Its committed value points to the deployed Worker:

```js
const WEATHER_WORKER_BASE_URL = 'https://project-weather-api.msdanmallan.workers.dev';
```

Running `npm run worker:dev` does not change that value or redirect frontend requests. To test against the local Worker, temporarily change it to:

```js
const WEATHER_WORKER_BASE_URL = 'http://localhost:8787';
```

Rebuild and serve the frontend in another terminal:

```sh
npm run build:dev
python3 -m http.server 8080 --directory dist
```

Open `http://localhost:8080`. When finished, restore the constant to the deployed Worker URL shown above and rebuild before publishing. This is a temporary source edit; no separate frontend URL configuration is provided.

For a deployed Worker, configure the credential as a Wrangler secret rather than a plaintext Wrangler variable:

```sh
npx wrangler secret put WEATHER_API_KEY --config worker/wrangler.toml
```

## Commands

```sh
npm test
npm run worker:dev
npm run worker:deploy
```

`worker:deploy` deploys the Worker and should be run only when deployment is intended.

## Validation and security

- Only `GET /api/weather` and valid CORS preflight `OPTIONS /api/weather` requests are accepted.
- `city` must appear once, contain 1–100 supported Unicode letters, numbers, or common city punctuation, and is trimmed with repeated whitespace collapsed.
- The rate limiter allows 30 endpoint requests per minute per client IP. Requests rejected for origin, method, or query validation, as well as preflights, also consume the allowance. Cloudflare rate limiting is approximate and applies per Cloudflare location.
- CORS permits only `https://msdanmalan.github.io` and `http://localhost:8080`.
- The WeatherAPI key is read from `env.WEATHER_API_KEY` on the Worker and is never returned to the browser. Upstream responses are validated and reduced to the documented allowlist.
- Upstream requests time out after five seconds. Provider details and upstream response bodies are not forwarded to clients.
- Provider error code `1006` maps to HTTP `404` with `city_not_found`. Other unsuccessful, malformed, or invalid upstream responses return a generic HTTP `502` `upstream_failure`. Rate-limit rejection returns HTTP `429`; missing Worker configuration or rate-limit service returns HTTP `503`; timeout returns HTTP `504`.
- Successful responses advertise a 60-second cache lifetime and are stored with the Workers Cache API when available. Cache API entries are local to a Cloudflare data center, not globally shared or tiered. Cloudflare does not explicitly guarantee Cache API behavior on `workers.dev`, so caching on that hostname should be treated as best-effort. Errors are not cached.
- Wrangler query-string redaction is enabled so query strings in Cloudflare logs and traces are removed. Do not add custom logging of secrets or full upstream URLs.
