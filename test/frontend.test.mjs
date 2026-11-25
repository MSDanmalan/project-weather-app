import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import populateDisplay from '../src/dom.js';
import extractWeatherDetails from '../src/logic.js';
import { initializeTheme, readThemePreference, resolveTheme, THEME_STORAGE_KEY } from '../src/theme.js';

const originalFetch = globalThis.fetch;

const validWeather = {
  name: 'St. John’s',
  country: 'Canada',
  temp_c: 12.5,
  feelslike_c: 10.2,
  humidity: 71,
  wind_kph: 14.4,
};

function makeElement() {
  return {
    attributes: {},
    listeners: {},
    hidden: false,
    textContent: '',
    value: '',
    setAttribute(name, value) {
      this.attributes[name] = value;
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
    city: makeElement(),
    'submit-button': makeElement(),
    'submit-label': { ...makeElement(), textContent: 'Explore' },
    'weather-search': makeElement(),
    'empty-state': makeElement(),
    'search-status': makeElement(),
  };
  elements['.display'].hidden = true;
  return {
    elements,
    documentElement: { dataset: {}, style: {} },
    querySelector(selector) { return elements[selector]; },
    querySelectorAll() { return []; },
    getElementById(id) { return elements[id]; },
    createElement(tag) {
      assert.equal(tag, 'p');
      return makeElement();
    },
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('returns the flat Worker response after validating all fields', async () => {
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

test('handles invalid JSON and malformed Worker responses', async (t) => {
  await t.test('invalid JSON', async () => {
    globalThis.fetch = async () => new Response('{', { status: 200 });
    await assert.rejects(extractWeatherDetails('London'), /invalid response/u);
  });

  for (const [label, weather] of [
    ['null response', null],
    ['missing field', { ...validWeather, wind_kph: undefined }],
    ['wrong field type', { ...validWeather, humidity: '71' }],
    ['array response', [validWeather]],
  ]) {
    await t.test(label, async () => {
      globalThis.fetch = async () => Response.json(weather);
      await assert.rejects(extractWeatherDetails('London'), /invalid response/u);
    });
  }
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

test('renders successful weather using the existing display fields', async () => {
  const documentRef = makeDocument();
  assert.equal(documentRef.elements['empty-state'].hidden, false);
  assert.equal(documentRef.elements['.display'].hidden, true);
  const cityInput = documentRef.elements.city;
  cityInput.value = 'London';
  populateDisplay(documentRef, async () => validWeather);

  let prevented = false;
  await documentRef.elements['weather-search'].listeners.submit({
    preventDefault() { prevented = true; },
  });

  assert.equal(prevented, true);
  assert.equal(documentRef.elements['.city-name'].textContent, 'St. John’s');
  assert.equal(documentRef.elements['.country'].textContent, 'Canada');
  assert.equal(documentRef.elements['.temp'].textContent, '12.5 °C');
  assert.equal(documentRef.elements['.feels-like'].textContent, 'Feels like: 10.2 °C');
  assert.equal(documentRef.elements['.humidity'].textContent, 'Humidity: 71%');
  assert.equal(documentRef.elements['.wind'].textContent, 'Wind: 14.4 kmph');
  assert.equal(documentRef.elements['.display'].hidden, false);
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  assert.equal(documentRef.elements['search-status'].textContent, '');
  assert.equal(documentRef.elements['submit-label'].textContent, 'Explore');
  assert.equal(documentRef.elements['submit-button'].disabled, false);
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

  cityInput.value = 'Paris';
  await assert.doesNotReject(submit({ preventDefault() {} }));

  assert.equal(documentRef.elements['.display'].hidden, true);
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  for (const selector of ['.city-name', '.country', '.temp', '.feels-like', '.humidity', '.wind']) {
    assert.equal(documentRef.elements[selector].textContent, '');
  }
  assert.equal(documentRef.elements['search-status'].textContent, 'Weather service is temporarily unavailable.');
  assert.equal(documentRef.elements['submit-label'].textContent, 'Explore');
  assert.equal(documentRef.elements['submit-button'].disabled, false);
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
  assert.equal(documentRef.elements['empty-state'].hidden, true);
  assert.equal(documentRef.elements['.display'].hidden, true);
  assert.equal(documentRef.elements['submit-label'].textContent, 'Searching...');
  assert.equal(documentRef.elements['submit-button'].disabled, true);
  await submit({ preventDefault() {} });
  assert.equal(lookupCount, 1);

  resolveLookup(validWeather);
  await firstSubmission;
  assert.equal(documentRef.elements['search-status'].textContent, '');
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
  assert.equal(documentRef.elements.city.focused, true);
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
