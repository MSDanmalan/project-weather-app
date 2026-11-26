# ATMOSPHERE

**Weather, experienced differently.** An atmospheric editorial weather experience built with JavaScript and Webpack. The frontend retrieves live current conditions through the Cloudflare Worker; it does not call WeatherAPI directly.

## Development

```sh
npm ci
npm run build:dev
npm run build
npm test
```

`npm run build:dev` creates a development build with source maps. `npm run build` creates the production static site in `dist/` without source maps. The output keeps `index.html`, `styles.css`, `main.js`, and `images/` at the root level required by the existing GitHub Pages artifact. `npm test` runs frontend and Worker tests.

## Source layout

```text
src/
  index.html
  index.js
  dom.js
  logic.js
  theme.js
  styles/
    tokens.css
    themes.css
    base.css
    layout.css
  assets/images/
test/
worker/
dist/                 # Generated static deployment output
```

The Webpack configuration emits the HTML, combines the local CSS layers, and bundles application modules. Webpack emits image assets that are referenced by the HTML, CSS, or JavaScript; the preserved photograph remains in `src/assets/images/` but is currently unused, so it is excluded from the production output. Its licensing and attribution have not been verified.

## Weather Worker

The browser calls `https://project-weather-api.msdanmallan.workers.dev/api/weather?city=...`. The Worker reads its WeatherAPI credential from the `WEATHER_API_KEY` environment binding. Keep that credential in Worker configuration only. See [worker/README.md](worker/README.md) for local Worker development and endpoint behavior.

The theme preference defaults to Dark, can be set to Light or System, and explicit choices are stored in local storage. System follows the operating-system color preference.
