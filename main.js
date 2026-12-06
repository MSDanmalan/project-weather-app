/******/ (() => { // webpackBootstrap
/******/ 	"use strict";

;// ./src/logic.js
const WEATHER_WORKER_BASE_URL = 'https://project-weather-api.msdanmallan.workers.dev';

const ERROR_MESSAGES = {
  invalidCity: 'Check the city name and try again.',
  tooManyRequests: 'Too many searches. Please wait a moment and try again.',
  unavailable: 'Weather service is temporarily unavailable. Please try again.',
  invalidResponse: 'Weather service returned an invalid response. Please try again.',
  network: 'Unable to connect to the weather service. Check your connection and try again.',
};

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasValidCondition(condition) {
  return isRecord(condition)
    && typeof condition.text === 'string'
    && condition.text.trim() !== ''
    && Number.isFinite(condition.code);
}

function hasValidWeatherFields(weather) {
  if (
    !isRecord(weather)
    || !isRecord(weather.location)
    || typeof weather.location.name !== 'string'
    || weather.location.name.trim() === ''
    || typeof weather.location.country !== 'string'
    || typeof weather.location.localtime !== 'string'
    || weather.location.localtime.trim() === ''
    || typeof weather.location.tz_id !== 'string'
    || weather.location.tz_id.trim() === ''
    || !isRecord(weather.current)
    || !Number.isFinite(weather.current.temp_c)
    || !Number.isFinite(weather.current.feelslike_c)
    || !Number.isFinite(weather.current.humidity)
    || !Number.isFinite(weather.current.wind_kph)
    || typeof weather.current.is_day !== 'boolean'
    || !hasValidCondition(weather.current.condition)
    || !Array.isArray(weather.hourly)
    || weather.hourly.length !== 24
    || !Array.isArray(weather.daily)
    || weather.daily.length !== 3
  ) return false;

  const hourlyIsValid = weather.hourly.every((hour, index) => (
    isRecord(hour)
    && Number.isFinite(hour.time_epoch)
    && Number.isFinite(new Date(hour.time_epoch * 1000).getTime())
    && typeof hour.time === 'string'
    && hour.time.trim() !== ''
    && Number.isFinite(hour.temp_c)
    && hasValidCondition(hour.condition)
    && Number.isFinite(hour.chance_of_rain)
    && (index === 0 || hour.time_epoch - weather.hourly[index - 1].time_epoch === 3600)
  ));
  const dailyIsValid = weather.daily.every((day) => (
    isRecord(day)
    && typeof day.date === 'string'
    && day.date.trim() !== ''
    && Number.isFinite(day.min_temp_c)
    && Number.isFinite(day.max_temp_c)
    && hasValidCondition(day.condition)
    && Number.isFinite(day.chance_of_rain)
  ));

  return hourlyIsValid && dailyIsValid;
}

async function extractWeatherDetails(city) {
  if (typeof city !== 'string' || city.trim() === '') {
    throw new Error(ERROR_MESSAGES.invalidCity);
  }

  const url = new URL('/api/weather', WEATHER_WORKER_BASE_URL);
  url.searchParams.set('city', city);

  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(ERROR_MESSAGES.network);
  }

  if (!response.ok) {
    if (response.status === 400) throw new Error(ERROR_MESSAGES.invalidCity);
    if (response.status === 429) throw new Error(ERROR_MESSAGES.tooManyRequests);
    throw new Error(ERROR_MESSAGES.unavailable);
  }

  let weather;
  try {
    weather = await response.json();
  } catch {
    throw new Error(ERROR_MESSAGES.invalidResponse);
  }

  if (!hasValidWeatherFields(weather)) {
    throw new Error(ERROR_MESSAGES.invalidResponse);
  }

  return weather;
}

/* harmony default export */ const logic = (extractWeatherDetails);

;// ./src/atmosphere.js
const CONDITION_CODES = {
  sunny: new Set([1000]),
  cloudy: new Set([1003, 1006, 1009, 1012, 1030, 1039, 1042, 1135, 1147]),
  rainy: new Set([
    1063, 1069, 1072, 1150, 1153, 1168, 1171, 1180, 1183, 1186, 1189, 1192, 1195,
    1198, 1201, 1204, 1207, 1237, 1240, 1243, 1246, 1249, 1252, 1261, 1264,
  ]),
  default: new Set([
    1015, 1018, 1021, 1024, 1027, 1033, 1036, 1045, 1048, 1066, 1087, 1114, 1117,
    1210, 1213, 1216, 1219, 1222, 1225, 1255, 1258, 1273, 1276, 1279, 1282,
  ]),
};

const CATEGORY_GLYPHS = {
  sunny: { style: 'sun', glyph: '☼' },
  cloudy: { style: 'cloud', glyph: '☁' },
  rainy: { style: 'rain', glyph: '⌁' },
  default: { style: 'default', glyph: '◌' },
};

function classifyWeatherCondition(condition) {
  if (Number.isFinite(condition?.code)) {
    const codeCategory = Object.entries(CONDITION_CODES)
      .find(([, codes]) => codes.has(condition.code))?.[0];
    if (codeCategory) return codeCategory;
  }

  const description = typeof condition?.text === 'string' ? condition.text.toLowerCase() : '';
  if (/\b(snow\w*|blizzard\w*|thunder\w*|storm\w*|hail\w*|ice pellets?)\b/u.test(description)) return 'default';
  if (/\b(fog|mist|haze|smog|cloud|overcast)\b/u.test(description)) return 'cloudy';
  if (/\b(rain|drizzle|sleet|shower|freezing rain)\b/u.test(description)) return 'rainy';
  if (/\b(sunny|clear)\b/u.test(description)) return 'sunny';
  return 'default';
}

function getConditionGlyph(condition) {
  const category = classifyWeatherCondition(condition);
  const description = typeof condition?.text === 'string' ? condition.text.toLowerCase() : '';
  if (/\b(thunder\w*|storm\w*)\b/u.test(description)) return { style: 'storm', glyph: 'ϟ' };
  if (/\b(snow|sleet)\b/u.test(description)) return { style: 'snow', glyph: '✳' };

  if (category !== 'default') return CATEGORY_GLYPHS[category];
  if (/\b(hail|ice pellets?)\b/u.test(description)) return { style: 'snow', glyph: '✳' };
  return CATEGORY_GLYPHS.default;
}

function getAtmosphereState(current) {
  if (current?.is_day === false) return 'night';
  return classifyWeatherCondition(current?.condition);
}



;// ./src/dom.js



function createConditionMark(documentRef, condition, className = '') {
  const visual = getConditionGlyph(condition);
  const mark = documentRef.createElement('span');
  mark.className = `weather-mark weather-mark--${visual.style} ${className}`.trim();
  mark.textContent = visual.glyph;
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function appendTextElement(documentRef, parent, tagName, className, text) {
  const element = documentRef.createElement(tagName);
  element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function formatDate(date, options) {
  const dateObject = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(dateObject.getTime())) return date;
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(dateObject);
}

function renderHourlyForecast(documentRef, list, hours, timezone) {
  list.replaceChildren();
  let previousDate = '';
  hours.forEach((hour) => {
    const item = documentRef.createElement('li');
    item.className = 'hourly-entry';
    const [localDate = '', localClock = hour.time] = hour.time.split(' ');
    const time = appendTextElement(documentRef, item, 'time', 'hourly-time', localClock.slice(-5));
    time.setAttribute('datetime', new Date(hour.time_epoch * 1000).toISOString());
    time.setAttribute('aria-label', `${hour.time} ${timezone}`);
    if (localDate !== previousDate) {
      appendTextElement(documentRef, item, 'span', 'hourly-date', formatDate(localDate, { month: 'short', day: 'numeric' }));
      previousDate = localDate;
    }
    item.appendChild(createConditionMark(documentRef, hour.condition, 'hourly-mark'));
    appendTextElement(documentRef, item, 'span', 'hourly-temp', `${hour.temp_c}°`);
    appendTextElement(documentRef, item, 'span', 'hourly-condition', hour.condition.text);
    appendTextElement(documentRef, item, 'span', 'hourly-rain', `${hour.chance_of_rain}% rain`);
    list.appendChild(item);
  });
}

function renderDailyForecast(documentRef, list, days) {
  list.replaceChildren();
  days.forEach((day, index) => {
    const item = documentRef.createElement('li');
    item.className = `daily-entry${index === 0 ? ' daily-entry--today' : ''}`;
    const dateLabel = index === 0 ? 'Today' : formatDate(day.date, { weekday: 'short', month: 'short', day: 'numeric' });
    appendTextElement(documentRef, item, 'time', 'daily-date', dateLabel)
      .setAttribute('datetime', `${day.date}T00:00:00`);
    item.appendChild(createConditionMark(documentRef, day.condition, 'daily-mark'));
    appendTextElement(documentRef, item, 'span', 'daily-condition', day.condition.text);
    appendTextElement(documentRef, item, 'span', 'daily-range', `${day.min_temp_c}° – ${day.max_temp_c}°`);
    appendTextElement(documentRef, item, 'span', 'daily-rain', `${day.chance_of_rain}% rain`);
    list.appendChild(item);
  });
}

function populateDisplay(documentRef = document, lookupWeather = logic) {
  documentRef.documentElement.dataset.atmosphere = 'neutral';
  const formElement = documentRef.getElementById('weather-search');
  const displayElement = documentRef.querySelector('.display');
  const emptyStateElement = documentRef.getElementById('empty-state');
  const cityNameElement = documentRef.querySelector('.city-name');
  const countryElement = documentRef.querySelector('.country');
  const tempElement = documentRef.querySelector('.temp');
  const feelsLikeElement = documentRef.querySelector('.feels-like');
  const humidityElement = documentRef.querySelector('.humidity');
  const windElement = documentRef.querySelector('.wind');
  const conditionElement = documentRef.querySelector('.condition');
  const currentMarkElement = documentRef.querySelector('.current-mark');
  const localTimeElement = documentRef.querySelector('.local-time');
  const hourlyListElement = documentRef.getElementById('hourly-forecast');
  const dailyListElement = documentRef.getElementById('daily-forecast');
  const inputCityElement = documentRef.getElementById('city');
  const submitButtonElement = documentRef.getElementById('submit-button');
  const submitLabelElement = documentRef.getElementById('submit-label');
  const statusElement = documentRef.getElementById('search-status');
  const originalSubmitLabel = submitLabelElement.textContent;
  let isSearching = false;

  formElement.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSearching) return;
    const inputValue = inputCityElement.value.trim();

    if (inputValue === '') {
      statusElement.dataset.state = 'error';
      statusElement.textContent = 'Enter a city name to search.';
      inputCityElement.focus();
      return;
    }

    isSearching = true;
    statusElement.dataset.state = 'loading';
    statusElement.textContent = 'Searching for weather...';
    submitLabelElement.textContent = 'Searching...';
    submitButtonElement.disabled = true;
    documentRef.documentElement.dataset.atmosphere = 'neutral';
    displayElement.hidden = true;
    emptyStateElement.hidden = true;
    cityNameElement.textContent = '';
    countryElement.textContent = '';
    tempElement.textContent = '';
    feelsLikeElement.textContent = '';
    humidityElement.textContent = '';
    windElement.textContent = '';
    conditionElement.textContent = '';
    localTimeElement.textContent = '';
    hourlyListElement.replaceChildren();
    dailyListElement.replaceChildren();

    try {
      const appDetailsObj = await lookupWeather(inputValue);
      cityNameElement.textContent = appDetailsObj.location.name;
      countryElement.textContent = appDetailsObj.location.country;
      tempElement.textContent = `${appDetailsObj.current.temp_c} °C`;
      conditionElement.textContent = appDetailsObj.current.condition.text;
      const currentVisual = getConditionGlyph(appDetailsObj.current.condition);
      currentMarkElement.className = `weather-mark weather-mark--${currentVisual.style} current-mark`;
      currentMarkElement.textContent = currentVisual.glyph;
      feelsLikeElement.textContent = `Feels like: ${appDetailsObj.current.feelslike_c} °C`;
      humidityElement.textContent = `${appDetailsObj.current.humidity}%`;
      windElement.textContent = `${appDetailsObj.current.wind_kph} km/h`;
      localTimeElement.textContent = `Local time ${appDetailsObj.location.localtime} · ${appDetailsObj.location.tz_id}`;
      renderHourlyForecast(documentRef, hourlyListElement, appDetailsObj.hourly, appDetailsObj.location.tz_id);
      renderDailyForecast(documentRef, dailyListElement, appDetailsObj.daily);
      documentRef.documentElement.dataset.atmosphere = getAtmosphereState(appDetailsObj.current);
      displayElement.hidden = false;
      emptyStateElement.hidden = true;
      statusElement.dataset.state = 'success';
      statusElement.textContent = `Weather forecast loaded for ${appDetailsObj.location.name}.`;
    } catch (error) {
      documentRef.documentElement.dataset.atmosphere = 'neutral';
      statusElement.dataset.state = 'error';
      statusElement.textContent = error instanceof Error
        ? error.message
        : 'Unable to retrieve weather. Please try again.';
    } finally {
      isSearching = false;
      submitLabelElement.textContent = originalSubmitLabel;
      submitButtonElement.disabled = false;
    }
  });
}

/* harmony default export */ const dom = (populateDisplay);

;// ./src/theme.js
const THEME_STORAGE_KEY = 'atmosphere-theme';
const THEME_PREFERENCES = ['dark', 'light', 'system'];

function resolveTheme(preference, systemPrefersDark) {
  if (!THEME_PREFERENCES.includes(preference)) return 'dark';
  return preference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : preference;
}

function readThemePreference(windowRef) {
  try {
    const preference = windowRef.localStorage.getItem(THEME_STORAGE_KEY);
    return THEME_PREFERENCES.includes(preference) ? preference : 'dark';
  } catch {
    return 'dark';
  }
}

function initializeTheme(documentRef = document, windowRef = window) {
  const initialPreference = documentRef.documentElement.dataset.themePreference;
  let preference = THEME_PREFERENCES.includes(initialPreference)
    ? initialPreference
    : readThemePreference(windowRef);
  const media = typeof windowRef.matchMedia === 'function'
    ? windowRef.matchMedia('(prefers-color-scheme: dark)')
    : { matches: true };
  const controls = [...documentRef.querySelectorAll('input[name="theme"]')];

  function applyTheme() {
    const resolved = resolveTheme(preference, media.matches);
    documentRef.documentElement.dataset.theme = resolved;
    documentRef.documentElement.style.colorScheme = resolved;
    const themeColor = documentRef.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = resolved === 'dark' ? '#0A111E' : '#F5F7FB';
  }

  controls.forEach((control) => {
    control.checked = control.value === preference;
    control.addEventListener('change', () => {
      if (!control.checked) return;
      try { windowRef.localStorage.setItem(THEME_STORAGE_KEY, control.value); } catch { /* storage may be unavailable */ }
      preference = control.value;
      documentRef.documentElement.dataset.themePreference = preference;
      applyTheme();
    });
  });

  if (typeof media.addEventListener === 'function') media.addEventListener('change', applyTheme);
  else if (typeof media.addListener === 'function') media.addListener(applyTheme);
  applyTheme();
  return { get preference() { return preference; }, applyTheme };
}

;// ./src/index.js



initializeTheme();
dom();

/******/ })()
;