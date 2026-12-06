import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { classifyWeatherCondition, getAtmosphereState, getConditionGlyph } from '../src/atmosphere.js';
import populateDisplay from '../src/dom.js';
import extractWeatherDetails from '../src/logic.js';
import { initializeTheme, readThemePreference, resolveTheme, THEME_STORAGE_KEY } from '../src/theme.js';

const originalFetch = globalThis.fetch;
const CHROME_BINARY = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find((binary) => existsSync(binary));

const START_EPOCH = 1795705200;
const validWeather = {
  location: {
    name: 'St. John’s',
    country: 'Canada',
    localtime: '2026-11-26 14:00',
    tz_id: 'Africa/Lagos',
  },
  current: {
    temp_c: 12.5,
    feelslike_c: 10.2,
    humidity: 71,
    wind_kph: 14.4,
    is_day: true,
    condition: { text: 'Partly cloudy', code: 1003 },
  },
  hourly: Array.from({ length: 24 }, (_, index) => {
    const localDate = new Date(Date.UTC(2026, 10, 26, 14 + index));
    const date = localDate.toISOString().slice(0, 10);
    const time = `${String(localDate.getUTCHours()).padStart(2, '0')}:00`;
    return {
      time_epoch: START_EPOCH + index * 3600,
      time: `${date} ${time}`,
      temp_c: 12 + index / 2,
      condition: { text: index < 8 ? 'Partly cloudy' : 'Clear', code: index < 8 ? 1003 : 1000 },
      chance_of_rain: index,
    };
  }),
  daily: [
    { date: '2026-11-26', min_temp_c: 24, max_temp_c: 34, condition: { text: 'Partly cloudy', code: 1003 }, chance_of_rain: 20 },
    { date: '2026-11-27', min_temp_c: 23, max_temp_c: 33, condition: { text: 'Cloudy', code: 1006 }, chance_of_rain: 30 },
    { date: '2026-11-28', min_temp_c: 22, max_temp_c: 32, condition: { text: 'Light rain', code: 1183 }, chance_of_rain: 40 },
  ],
};

function makeElement() {
  return {
    attributes: {},
    listeners: {},
    children: [],
    dataset: {},
    hidden: false,
    _textContent: '',
    get textContent() {
      return this._textContent + this.children.map((child) => child.textContent).join('');
    },
    set textContent(value) {
      this._textContent = String(value);
      this.children = [];
    },
    value: '',
    className: '',
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    appendChild(element) {
      this.children.push(element);
      return element;
    },
    replaceChildren(...elements) {
      this._textContent = '';
      this.children = elements;
    },
    addEventListener(name, listener) {
      this.listeners[name] = listener;
    },
    focus() { this.focused = true; },
  };
}

function makeDocument() {
  const elements = {
    '.display': makeElement(),
    '.city-name': makeElement(),
    '.country': makeElement(),
    '.temp': makeElement(),
    '.feels-like': makeElement(),
    '.humidity': makeElement(),
    '.wind': makeElement(),
    '.condition': makeElement(),
    '.current-mark': makeElement(),
    '.local-time': makeElement(),
    'hourly-forecast': makeElement(),
    'daily-forecast': makeElement(),
    city: makeElement(),
    'submit-button': makeElement(),
    'submit-label': { ...makeElement(), textContent: 'Explore' },
    'weather-search': makeElement(),
    'empty-state': makeElement(),
    'search-status': { ...makeElement(), dataset: { state: 'idle' } },
  };
  elements['.display'].hidden = true;
  return {
    elements,
    documentElement: { dataset: {}, style: {} },
    querySelector(selector) { return elements[selector]; },
    querySelectorAll() { return []; },
    getElementById(id) { return elements[id]; },
    createElement(tag) {
      assert.ok(['li', 'span', 'time'].includes(tag));
      return makeElement();
    },
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function readBrowserResult(url) {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'atmosphere-chrome-'));
  const chrome = spawn(CHROME_BINARY, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--disable-crash-reporter', '--disable-breakpad', '--no-first-run',
    '--no-default-browser-check', '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let browserSocket;
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let stderr = '';
      const timeout = setTimeout(() => reject(new Error(`Chrome did not start DevTools: ${stderr}`)), 10000);
      chrome.stderr.setEncoding('utf8').on('data', (chunk) => {
        stderr += chunk;
        const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/u);
        if (match) {
          clearTimeout(timeout);
          resolve(match[1]);
        }
      });
      chrome.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
    browserSocket = new WebSocket(endpoint);
    await new Promise((resolve, reject) => {
      browserSocket.addEventListener('open', resolve, { once: true });
      browserSocket.addEventListener('error', reject, { once: true });
    });

    let nextId = 0;
    const pending = new Map();
    browserSocket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (!message.id) return;
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      browserSocket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', {
      width: 320, height: 1200, deviceScaleFactor: 1, mobile: true,
    }, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Page.navigate', { url }, sessionId);

    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const evaluation = await send('Runtime.evaluate', {
        expression: 'document.getElementById("visibility-results")?.textContent || ""',
        returnByValue: true,
      }, sessionId);
      const result = evaluation.result?.value;
      if (result) return JSON.parse(result);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('The built app did not finish its deterministic search in Chrome.');
  } finally {
    browserSocket?.close();
    chrome.kill('SIGTERM');
    await new Promise((resolve) => {
      if (chrome.exitCode !== null) resolve();
      else chrome.once('close', resolve);
    });
    rmSync(profile, { recursive: true, force: true });
  }
}

test('returns the nested Worker forecast after validating all required fields', async () => {
  globalThis.fetch = async () => Response.json(validWeather);

  const weather = await extractWeatherDetails('St. John’s');

  assert.deepEqual(weather, validWeather);
});

test('URL-encodes the city and sends only the city query parameter to the Worker', async () => {
  let requestUrl;
  let requestOptions;
  const city = 'São Tomé & Príncipe';
  globalThis.fetch = async (input, options) => {
    requestUrl = new URL(input);
    requestOptions = options;
    return Response.json(validWeather);
  };

  await extractWeatherDetails(city);

  assert.equal(requestUrl.origin, 'https://project-weather-api.msdanmallan.workers.dev');
  assert.equal(requestUrl.pathname, '/api/weather');
  assert.equal(requestUrl.searchParams.get('city'), city);
  assert.deepEqual([...requestUrl.searchParams.keys()], ['city']);
  assert.equal(requestOptions, undefined);
  assert.equal(requestUrl.href.includes('api.weatherapi.com'), false);
});

test('classifies every WeatherAPI condition code into an atmosphere category', () => {
  const cases = [
    [[1000], 'sunny'],
    [[1003, 1006, 1009, 1012, 1030, 1039, 1042, 1135, 1147], 'cloudy'],
    [[1063, 1069, 1072, 1150, 1153, 1168, 1171, 1180, 1183, 1186, 1189, 1192, 1195,
      1198, 1201, 1204, 1207, 1237, 1240, 1243, 1246, 1249, 1252, 1261, 1264], 'rainy'],
    [[1015, 1018, 1021, 1024, 1027, 1033, 1036, 1045, 1048, 1066, 1087, 1114, 1117, 1210,
      1213, 1216, 1219, 1222, 1225, 1255, 1258, 1273, 1276, 1279, 1282], 'default'],
  ];
  for (const [codes, expected] of cases) {
    for (const code of codes) {
      assert.equal(classifyWeatherCondition({ code, text: 'Unrelated description' }), expected, `code ${code}`);
    }
  }
});

test('uses condition text as a fallback and defaults unknown conditions safely', () => {
  for (const [condition, expected] of [
    [{ text: 'Patchy rain nearby' }, 'rainy'],
    [{ text: 'Freezing rain' }, 'rainy'],
    [{ text: 'Light sleet showers' }, 'rainy'],
    [{ code: 1036, text: 'Smoky haze' }, 'default'],
    [{ text: 'Fog' }, 'cloudy'],
    [{ text: 'Haze' }, 'cloudy'],
    [{ text: 'Sunny intervals' }, 'sunny'],
    [{ text: 'Snow showers' }, 'default'],
    [{ text: 'Thunderstorms with rain' }, 'default'],
    [{ text: 'Hail' }, 'default'],
    [{ code: 9999, text: 'Unknown' }, 'default'],
    [{ text: 'Unrecognized conditions' }, 'default'],
    [null, 'default'],
  ]) {
    assert.equal(classifyWeatherCondition(condition), expected);
  }
});

test('uses the shared classification for glyphs while retaining snow and storm marks', () => {
  for (const [condition, category, glyphStyle] of [
    [{ code: 1000, text: 'Clear' }, 'sunny', 'sun'],
    [{ code: 1003, text: 'Cloudy' }, 'cloudy', 'cloud'],
    [{ code: 1204, text: 'Light sleet' }, 'rainy', 'snow'],
    [{ code: 1252, text: 'Moderate or heavy sleet showers' }, 'rainy', 'snow'],
    [{ code: 1213, text: 'Light snow' }, 'default', 'snow'],
    [{ code: 1276, text: 'Rain with thunder' }, 'default', 'storm'],
    [{ code: 1279, text: 'Patchy light snow with thunder' }, 'default', 'storm'],
    [{ code: 1282, text: 'Moderate or heavy snow with thunder' }, 'default', 'storm'],
    [{ code: 9999, text: 'Unknown' }, 'default', 'default'],
  ]) {
    assert.equal(classifyWeatherCondition(condition), category);
    assert.equal(getConditionGlyph(condition).style, glyphStyle);
    assert.equal(getAtmosphereState({ is_day: true, condition }), category);
  }
  const nightCondition = { code: 1000, text: 'Clear' };
  assert.equal(getAtmosphereState({ is_day: false, condition: nightCondition }), 'night');
  assert.deepEqual(getConditionGlyph(nightCondition), { style: 'sun', glyph: '☼' });
});

test('explicit night takes precedence over condition classification', () => {
  assert.equal(getAtmosphereState({ is_day: false, condition: { code: 1000, text: 'Sunny' } }), 'night');
  assert.equal(getAtmosphereState({ is_day: false, condition: { code: 1183, text: 'Rain' } }), 'night');
  assert.equal(getAtmosphereState({ is_day: true, condition: { code: 1003, text: 'Partly cloudy' } }), 'cloudy');
  assert.equal(getAtmosphereState({ is_day: true, condition: { code: 9999, text: 'Unknown' } }), 'default');
});

test('maps HTTP errors to safe, useful messages', async (t) => {
  for (const [status, message] of [
    [400, 'Check the city name and try again.'],
    [429, 'Too many searches. Please wait a moment and try again.'],
    [502, 'Weather service is temporarily unavailable. Please try again.'],
  ]) {
    await t.test(String(status), async () => {
      globalThis.fetch = async () => new Response('upstream details are private', { status });
      await assert.rejects(extractWeatherDetails('London'), (error) => {
        assert.equal(error.message, message);
        assert.equal(error.message.includes('upstream details'), false);
        return true;
      });
    });
  }
});

test('handles invalid JSON and malformed nested Worker responses', async (t) => {
  await t.test('invalid JSON', async () => {
    globalThis.fetch = async () => new Response('{', { status: 200 });
    await assert.rejects(extractWeatherDetails('London'), /invalid response/u);
  });

  const cases = [
    ['null response', null],
    ['array response', [validWeather]],
    ['missing location field', (weather) => { delete weather.location.tz_id; }],
    ['malformed current condition', (weather) => { weather.current.condition.code = '1003'; }],
    ['missing current measurement', (weather) => { delete weather.current.feelslike_c; }],
    ['missing day/night value', (weather) => { delete weather.current.is_day; }],
    ['malformed day/night value', (weather) => { weather.current.is_day = 1; }],
    ['missing hourly entry', (weather) => { weather.hourly.pop(); }],
    ['malformed hourly entry', (weather) => { weather.hourly[4].chance_of_rain = '20'; }],
    ['hourly timeline gap', (weather) => { weather.hourly[4].time_epoch += 60; }],
    ['missing daily entry', (weather) => { weather.daily.pop(); }],
    ['malformed daily entry', (weather) => { weather.daily[1].condition = null; }],
    ['missing daily measurement', (weather) => { delete weather.daily[2].max_temp_c; }],
  ];

  for (const [label, valueOrMutation] of cases) {
    await t.test(label, async () => {
      const weather = typeof valueOrMutation === 'function'
        ? structuredClone(validWeather)
        : valueOrMutation;
      if (typeof valueOrMutation === 'function') valueOrMutation(weather);
      globalThis.fetch = async () => Response.json(weather);
      await assert.rejects(extractWeatherDetails('London'), /invalid response/u);
    });
  }
});

test('validates that the Worker returns all 24 hourly and all three daily records', async () => {
  globalThis.fetch = async () => Response.json(validWeather);
  const weather = await extractWeatherDetails('London');
  assert.equal(weather.hourly.length, 24);
  assert.equal(weather.daily.length, 3);
});

test('maps network failures to a safe message', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('network detail');
  };

  await assert.rejects(extractWeatherDetails('London'), (error) => {
    assert.equal(error.message, 'Unable to connect to the weather service. Check your connection and try again.');
    assert.equal(error.message.includes('network detail'), false);
    return true;
  });
});

test('renders current conditions, all 24 hours, and all three daily forecasts', async () => {
  const documentRef = makeDocument();
  assert.equal(documentRef.elements['empty-state'].hidden, false);
  assert.equal(documentRef.elements['.display'].hidden, true);
  assert.equal(documentRef.elements['search-status'].dataset.state, 'idle');
  const cityInput = documentRef.elements.city;
  cityInput.value = 'London';
  populateDisplay(documentRef, async () => validWeather);
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'neutral');

  let prevented = false;
  await documentRef.elements['weather-search'].listeners.submit({
    preventDefault() { prevented = true; },
  });

  assert.equal(prevented, true);
  assert.equal(documentRef.elements['.city-name'].textContent, 'St. John’s');
  assert.equal(documentRef.elements['.country'].textContent, 'Canada');
  assert.equal(documentRef.elements['.temp'].textContent, '12.5 °C');
  assert.equal(documentRef.elements['.condition'].textContent, 'Partly cloudy');
  assert.equal(documentRef.elements['.local-time'].textContent, 'Local time 2026-11-26 14:00 · Africa/Lagos');
  assert.equal(documentRef.elements['.feels-like'].textContent, 'Feels like: 10.2 °C');
  assert.equal(documentRef.elements['.humidity'].textContent, '71%');
  assert.equal(documentRef.elements['.wind'].textContent, '14.4 km/h');
  assert.equal(documentRef.elements['hourly-forecast'].children.length, 24);
  assert.match(documentRef.elements['hourly-forecast'].children[0].textContent, /14:00/u);
  assert.match(documentRef.elements['hourly-forecast'].children[0].textContent, /0% rain/u);
  assert.equal(documentRef.elements['daily-forecast'].children.length, 3);
  assert.match(documentRef.elements['daily-forecast'].children[0].className, /daily-entry--today/u);
  assert.match(documentRef.elements['daily-forecast'].children[0].textContent, /Today/u);
  assert.match(documentRef.elements['daily-forecast'].children[2].textContent, /32°/u);
  assert.equal(documentRef.elements['.display'].hidden, false);
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  assert.equal(documentRef.elements['search-status'].dataset.state, 'success');
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'cloudy');
  assert.equal(documentRef.elements['search-status'].textContent, 'Weather forecast loaded for St. John’s.');
  assert.equal(documentRef.elements['submit-label'].textContent, 'Explore');
  assert.equal(documentRef.elements['submit-button'].disabled, false);
});

test('built app visibility is exclusive at a 320px browser viewport', { skip: !CHROME_BINARY }, async () => {
  const script = `
      <script>
        window.addEventListener('load', async () => {
          const empty = document.querySelector('.empty-state');
          const display = document.querySelector('.display');
          const form = document.getElementById('weather-search');
          const city = document.getElementById('city');
          const weather = ${JSON.stringify(validWeather)};
          const describe = (element) => {
            const rect = element.getBoundingClientRect();
            return {
              hidden: element.hidden,
              hasHiddenAttribute: element.hasAttribute('hidden'),
              display: getComputedStyle(element).display,
              rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            };
          };
          const matchingCssRules = (element) => {
            const matches = [];
            const visit = (rules, conditions = []) => {
              for (const rule of rules) {
                if (rule.selectorText) {
                  try {
                    if (element.matches(rule.selectorText)) {
                      matches.push({
                        selector: rule.selectorText,
                        display: rule.style.getPropertyValue('display'),
                        priority: rule.style.getPropertyPriority('display'),
                        conditions,
                        active: conditions.every((condition) => condition.active),
                      });
                    }
                  } catch {}
                }
                if (rule.cssRules) {
                  let active = true;
                  if (rule.constructor.name === 'CSSMediaRule') active = matchMedia(rule.conditionText).matches;
                  if (rule.constructor.name === 'CSSSupportsRule') active = CSS.supports(rule.conditionText);
                  visit(rule.cssRules, [...conditions, {
                    type: rule.constructor.name,
                    condition: rule.conditionText || rule.name || null,
                    active,
                  }]);
                }
              }
            };
            for (const sheet of document.styleSheets) {
              try { visit(sheet.cssRules); } catch {}
            }
            return matches;
          };
          const status = document.getElementById('search-status');
          const state = () => ({
            empty: describe(empty),
            weather: describe(display),
            status: { state: status.dataset.state, color: getComputedStyle(status).color },
          });
          const waitFor = async (predicate) => {
            for (let attempt = 0; attempt < 100 && !predicate(); attempt += 1) {
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
          };
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d', { willReadFrequently: true });
          const readColor = (value) => {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = value;
            context.fillRect(0, 0, 1, 1);
            return [...context.getImageData(0, 0, 1, 1).data];
          };
          const luminance = ([red, green, blue]) => {
            const linear = [red, green, blue].map((channel) => {
              const value = channel / 255;
              return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
          };
          const contrastRatio = (first, second) => {
            const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
            return (values[0] + 0.05) / (values[1] + 0.05);
          };
          const probe = document.createElement('span');
          probe.style.position = 'fixed';
          probe.style.color = 'var(--color-text)';
          probe.style.backgroundColor = 'var(--atmosphere-glow)';
          document.body.appendChild(probe);
          const contrast = [];
          for (const theme of ['dark', 'light']) {
            document.documentElement.dataset.theme = theme;
            for (const atmosphere of ['sunny', 'cloudy', 'rainy', 'night']) {
              document.documentElement.dataset.atmosphere = atmosphere;
              const styles = getComputedStyle(probe);
              const text = readColor(styles.color);
          probe.style.color = 'var(--color-muted)';
          const muted = readColor(getComputedStyle(probe).color);
          probe.style.color = 'var(--color-text)';
              const glow = readColor(styles.backgroundColor);
              probe.style.backgroundColor = 'var(--color-background)';
              const base = readColor(getComputedStyle(probe).backgroundColor);
              probe.style.backgroundColor = 'var(--atmosphere-glow)';
              const background = glow.slice(0, 3).map((channel, index) => (
                channel * (glow[3] / 255) + base[index] * (1 - glow[3] / 255)
              ));
              contrast.push({
                theme,
                atmosphere,
                text: contrastRatio(text, background),
                muted: contrastRatio(muted, background),
              });
            }
          }
          probe.remove();
          document.documentElement.dataset.theme = 'dark';
          document.documentElement.dataset.atmosphere = 'neutral';
          const states = { viewport: window.innerWidth, initial: state() };
          states.contrast = contrast;
          city.value = 'London';
          let resolveLookup;
          window.fetch = () => new Promise((resolve) => { resolveLookup = resolve; });
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          states.loading = state();
          resolveLookup(new Response(JSON.stringify(weather), { status: 200 }));
          await waitFor(() => document.getElementById('search-status').textContent.startsWith('Weather forecast loaded'));
          states.success = state();
          states.emptyStateRules = matchingCssRules(empty);
          city.value = 'Paris';
          window.fetch = () => Promise.reject(new TypeError('offline'));
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          states.failureLoading = state();
          await waitFor(() => document.getElementById('search-status').textContent !== 'Searching for weather...');
          states.failure = state();
          document.getElementById('visibility-results').textContent = JSON.stringify(states);
        });
      </script>
      <pre id="visibility-results"></pre>
    `;
  const distDirectory = path.resolve('dist');
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const resources = {
      '/': ['index.html', 'text/html; charset=utf-8'],
      '/index.html': ['index.html', 'text/html; charset=utf-8'],
      '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
      '/main.js': ['main.js', 'text/javascript; charset=utf-8'],
    };
    const resource = resources[pathname];
    if (!resource) {
      response.writeHead(404).end();
      return;
    }
    let body = readFileSync(path.join(distDirectory, resource[0]));
    if (resource[0] === 'index.html') {
      body = Buffer.from(body.toString('utf8').replace('</body>', `${script}</body>`));
    }
    response.writeHead(200, { 'Content-Type': resource[1] }).end(body);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const states = await readBrowserResult(`http://127.0.0.1:${port}/`);
    assert.equal(states.viewport, 320);
    const assertVisibility = (actual, visible) => {
      assert.equal(actual.hidden, !visible, JSON.stringify(actual));
      assert.equal(actual.hasHiddenAttribute, !visible, JSON.stringify(actual));
      assert.equal(actual.display === 'none', !visible, JSON.stringify(actual));
      assert.equal(actual.rect.width > 0 && actual.rect.height > 0, visible, JSON.stringify(actual));
    };
    for (const [stateName, visibility] of [
      ['initial', [true, false]],
      ['loading', [false, false]],
      ['success', [false, true]],
      ['failureLoading', [false, false]],
      ['failure', [false, false]],
    ]) {
      assertVisibility(states[stateName].empty, visibility[0]);
      assertVisibility(states[stateName].weather, visibility[1]);
    }
    assert.equal(states.initial.status.state, 'idle');
    assert.equal(states.loading.status.state, 'loading');
    assert.equal(states.success.status.state, 'success');
    assert.equal(states.failure.status.state, 'error');
    assert.notEqual(states.success.status.color, states.failure.status.color);
    for (const combination of states.contrast) {
      assert.ok(combination.text >= 4.5, `${combination.theme}/${combination.atmosphere} text contrast ${combination.text}`);
      assert.ok(combination.muted >= 4.5, `${combination.theme}/${combination.atmosphere} muted text contrast ${combination.muted}`);
    }
    const hiddenRule = states.emptyStateRules.find((rule) => rule.selector === '[hidden]');
    assert.ok(hiddenRule, 'the built stylesheet should apply its global hidden-state rule');
    assert.equal(hiddenRule.display, 'none');
    assert.equal(hiddenRule.priority, 'important');
    assert.equal(hiddenRule.active, true);
    assert.deepEqual(hiddenRule.conditions, []);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test('clears stale weather and announces a rejected lookup without rejecting the click handler', async () => {
  const documentRef = makeDocument();
  const cityInput = documentRef.elements.city;
  let lookups = 0;
  cityInput.value = 'London';
  populateDisplay(documentRef, async () => {
    lookups += 1;
    if (lookups > 1) throw new Error('Weather service is temporarily unavailable.');
    return validWeather;
  });
  const submit = documentRef.elements['weather-search'].listeners.submit;

  await submit({ preventDefault() {} });
  assert.equal(documentRef.elements['.display'].hidden, false);
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'cloudy');
  assert.equal(documentRef.elements['search-status'].dataset.state, 'success');

  cityInput.value = 'Paris';
  await assert.doesNotReject(submit({ preventDefault() {} }));

  assert.equal(documentRef.elements['.display'].hidden, true);
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  for (const selector of ['.city-name', '.country', '.temp', '.condition', '.local-time', '.feels-like', '.humidity', '.wind']) {
    assert.equal(documentRef.elements[selector].textContent, '');
  }
  assert.equal(documentRef.elements['hourly-forecast'].children.length, 0);
  assert.equal(documentRef.elements['daily-forecast'].children.length, 0);
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'neutral');
  assert.equal(documentRef.elements['search-status'].dataset.state, 'error');
  assert.equal(documentRef.elements['search-status'].textContent, 'Weather service is temporarily unavailable.');
  assert.equal(documentRef.elements['submit-label'].textContent, 'Explore');
  assert.equal(documentRef.elements['submit-button'].disabled, false);
});

test('updates atmosphere for a later successful search and resets to neutral while loading', async () => {
  const documentRef = makeDocument();
  documentRef.elements.city.value = 'London';
  let nextLookup;
  populateDisplay(documentRef, async () => {
    if (nextLookup) return nextLookup();
    return validWeather;
  });
  const submit = documentRef.elements['weather-search'].listeners.submit;

  await submit({ preventDefault() {} });
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'cloudy');
  documentRef.elements.city.value = 'Oslo';
  let resolveLookup;
  const pending = new Promise((resolve) => { resolveLookup = resolve; });
  nextLookup = () => pending;
  const secondSearch = submit({ preventDefault() {} });
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'neutral');
  resolveLookup({
    ...structuredClone(validWeather),
    current: { ...validWeather.current, is_day: false, condition: { code: 1000, text: 'Sunny' } },
  });
  await secondSearch;
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'night');
});

test('announces loading and prevents duplicate submissions while a lookup is pending', async () => {
  const documentRef = makeDocument();
  documentRef.elements.city.value = '  London  ';
  let resolveLookup;
  let lookupCount = 0;
  const pendingLookup = new Promise((resolve) => { resolveLookup = resolve; });
  populateDisplay(documentRef, (city) => {
    lookupCount += 1;
    assert.equal(city, 'London');
    return pendingLookup;
  });
  const submit = documentRef.elements['weather-search'].listeners.submit;

  const firstSubmission = submit({ preventDefault() {} });
  assert.equal(documentRef.elements['search-status'].textContent, 'Searching for weather...');
  assert.equal(documentRef.elements['search-status'].dataset.state, 'loading');
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  assert.equal(documentRef.elements['.display'].hidden, true);
  assert.equal(documentRef.elements['submit-label'].textContent, 'Searching...');
  assert.equal(documentRef.elements['submit-button'].disabled, true);
  await submit({ preventDefault() {} });
  assert.equal(lookupCount, 1);

  resolveLookup(validWeather);
  await firstSubmission;
  assert.equal(documentRef.elements['search-status'].textContent, 'Weather forecast loaded for St. John’s.');
  assert.equal(documentRef.elements['search-status'].dataset.state, 'success');
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  assert.equal(documentRef.elements['.display'].hidden, false);
  assert.equal(documentRef.elements['submit-label'].textContent, 'Explore');
  assert.equal(documentRef.elements['submit-button'].disabled, false);
});

test('announces whitespace-only input, restores focus, and skips the Worker lookup', async () => {
  const documentRef = makeDocument();
  documentRef.elements.city.value = '   \t  ';
  let lookupCount = 0;
  populateDisplay(documentRef, async () => {
    lookupCount += 1;
    return validWeather;
  });

  await documentRef.elements['weather-search'].listeners.submit({ preventDefault() {} });

  assert.equal(lookupCount, 0);
  assert.equal(documentRef.elements['search-status'].textContent, 'Enter a city name to search.');
  assert.equal(documentRef.elements['search-status'].dataset.state, 'error');
  assert.equal(documentRef.elements.city.focused, true);
});

test('preserves a displayed forecast and atmosphere when a later search is empty', async () => {
  const documentRef = makeDocument();
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return Response.json(validWeather);
  };
  populateDisplay(documentRef);
  const submit = documentRef.elements['weather-search'].listeners.submit;
  documentRef.elements.city.value = 'London';

  await submit({ preventDefault() {} });
  assert.equal(requestCount, 1);
  assert.equal(documentRef.documentElement.dataset.atmosphere, 'cloudy');

  const displayedForecast = () => ({
    atmosphere: documentRef.documentElement.dataset.atmosphere,
    displayHidden: documentRef.elements['.display'].hidden,
    emptyStateHidden: documentRef.elements['empty-state'].hidden,
    current: ['.city-name', '.country', '.temp', '.condition', '.local-time', '.feels-like', '.humidity', '.wind']
      .map((selector) => documentRef.elements[selector].textContent),
    hourly: documentRef.elements['hourly-forecast'].children.map((hour) => hour.textContent),
    daily: documentRef.elements['daily-forecast'].children.map((day) => day.textContent),
  });
  const beforeEmptySubmission = displayedForecast();

  documentRef.elements.city.value = '  \t  ';
  await submit({ preventDefault() {} });

  assert.equal(documentRef.elements['search-status'].textContent, 'Enter a city name to search.');
  assert.equal(documentRef.elements['search-status'].dataset.state, 'error');
  assert.equal(documentRef.elements.city.focused, true);
  assert.equal(requestCount, 1);
  assert.deepEqual(displayedForecast(), beforeEmptySubmission);
});

test('resolves dark, light, and system preferences with dark as the invalid-value default', () => {
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('other', false), 'dark');
});

test('reads and persists explicit theme preferences safely', () => {
  assert.equal(THEME_STORAGE_KEY, 'atmosphere-theme');
  assert.equal(readThemePreference({ localStorage: { getItem: () => 'light' } }), 'light');
  assert.equal(readThemePreference({ localStorage: { getItem: () => 'invalid' } }), 'dark');
  assert.equal(readThemePreference({ localStorage: { getItem: () => { throw new Error('storage disabled'); } } }), 'dark');
});

test('continues theme and weather UI initialization when accessing localStorage throws', () => {
  const documentRef = makeDocument();
  const windowRef = {
    get localStorage() { throw new Error('storage access blocked'); },
    matchMedia: () => ({ matches: true, addEventListener() {} }),
  };

  assert.doesNotThrow(() => initializeTheme(documentRef, windowRef));
  assert.equal(documentRef.documentElement.dataset.theme, 'dark');
  populateDisplay(documentRef, async () => validWeather);
  assert.equal(typeof documentRef.elements['weather-search'].listeners.submit, 'function');
});

test('system appearance follows operating-system changes until a preference is selected', () => {
  const listeners = {};
  const media = {
    matches: true,
    addEventListener(name, callback) { listeners[name] = callback; },
  };
  const controls = ['dark', 'light', 'system'].map((value) => ({
    value, checked: false, addEventListener(name, callback) { listeners[value] = callback; },
  }));
  const values = new Map([[THEME_STORAGE_KEY, 'system']]);
  const documentRef = {
    documentElement: { dataset: {}, style: {} },
    querySelectorAll: () => controls,
    querySelector: () => null,
  };
  const windowRef = {
    localStorage: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) },
    matchMedia: () => media,
  };

  initializeTheme(documentRef, windowRef);
  assert.equal(documentRef.documentElement.dataset.theme, 'dark');
  media.matches = false;
  listeners.change();
  assert.equal(documentRef.documentElement.dataset.theme, 'light');
  controls[1].checked = true;
  listeners.light();
  media.matches = true;
  listeners.change();
  assert.equal(documentRef.documentElement.dataset.theme, 'light');
  assert.equal(values.get(THEME_STORAGE_KEY), 'light');
});
