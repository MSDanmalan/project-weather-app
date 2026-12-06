# ATMOSPHERE

**Weather, experienced differently.**

ATMOSPHERE is a responsive weather experience that pairs live conditions and forecasts with a visual atmosphere shaped by the weather.

**Live demo:** [msdanmalan.github.io/project-weather-app](https://msdanmalan.github.io/project-weather-app/)

## Features

- Search for a city and retrieve live weather.
- View current temperature, feels-like temperature, humidity, wind speed, and condition.
- Explore the next 24 hours and a three-day daily forecast.
- See the searched location's local time.
- Experience weather-responsive sunny, cloudy, rainy, and night treatments, with a neutral default.
- Choose Dark, Light, or System appearance. Explicit selections are persisted; System follows the device preference.
- Use a responsive layout with a skip link, labeled controls, live search status announcements, keyboard-accessible hourly scrolling, and reduced-motion support.

## Screenshots

![Dark theme, sunny conditions, and the full forecast](docs/screenshots/atmosphere-dark-sunny-desktop.png)

*Dark theme with current conditions, the 24-hour timeline, and three-day forecast.*

![Light theme with rainy conditions](docs/screenshots/atmosphere-light-rainy-desktop.png)

*Light theme with a rainy weather atmosphere.*

![ATMOSPHERE at a 320px mobile viewport](docs/screenshots/atmosphere-dark-sunny-mobile.png)

*Compact mobile layout with current conditions and daily forecast rows.*

## Technology

- HTML, CSS, and JavaScript ES modules
- Webpack
- Node.js built-in test runner
- Cloudflare Workers
- WeatherAPI

## Architecture

```text
Browser → Cloudflare Worker → WeatherAPI
```

The browser sends city searches only to the Cloudflare Worker and never receives the WeatherAPI API key. The Worker reads the key from its `WEATHER_API_KEY` environment binding, validates and normalizes the upstream forecast, and returns an allowlisted response. Before rendering, the frontend validates the Worker response against the expected location, current conditions, hourly, and daily fields.

## Project structure

```text
src/                  Frontend HTML, JavaScript modules, styles, and source assets
test/                 Frontend and Worker tests
worker/               Cloudflare Worker and its configuration
dist/                 Generated static site output
webpack.config.js     Webpack build configuration
```

Webpack writes the static site to `dist/`. The production build includes referenced image assets; the photograph currently in `src/assets/images/` is unused and is not emitted.

## Getting started

```bash
npm ci
npm run build:dev
npm test
npm run build
```

`npm run build:dev` creates a development build. `npm test` runs the frontend and Worker tests with Node's built-in test runner. `npm run build` creates the production static site in `dist/`.

## Local development

To build and serve the frontend locally, run:

```bash
npm run build:dev
python3 -m http.server 8080 --directory dist
```

Open `http://localhost:8080`. By default, the frontend sends weather requests to the deployed Worker URL defined by `WEATHER_WORKER_BASE_URL` in `src/logic.js`.

To test the frontend against a local Worker, first put `WEATHER_API_KEY` in `worker/.dev.vars` and start Wrangler in a separate terminal. Then temporarily change `WEATHER_WORKER_BASE_URL` in `src/logic.js` to `http://localhost:8787`, rebuild with `npm run build:dev`, and serve `dist/` with the command above. The local Worker allows the frontend origin `http://localhost:8080`.

When finished, restore `WEATHER_WORKER_BASE_URL` to `https://project-weather-api.msdanmallan.workers.dev` in `src/logic.js` and rebuild before publishing. Starting the local Worker alone does not redirect the frontend to it.

### Start the local Worker

Create `worker/.dev.vars` with a local `WEATHER_API_KEY` value, then start the Worker:

```dotenv
WEATHER_API_KEY=your-weatherapi-key
```

```bash
npm run worker:dev
```

The local Worker listens on `http://localhost:8787`. The Worker CORS allowlist also includes the production GitHub Pages origin, `https://msdanmalan.github.io`.

## Deployment

The frontend is hosted on GitHub Pages, with the static production output published through the `gh-pages` branch. The weather API runs on Cloudflare Workers. The repository provides `npm run worker:deploy` for deploying the Worker; it does not provide a GitHub Pages deployment script.

## Security

- The WeatherAPI key stays in the Worker environment binding and is never sent to the browser.
- City input is trimmed, normalized, and validated before an upstream request.
- The Worker restricts CORS to the GitHub Pages site and local development origin.
- A Cloudflare rate limiter allows up to 30 endpoint requests per minute per client IP; Cloudflare applies this approximately per location.
- Upstream requests have a five-second timeout. Provider details are not forwarded in error responses.
