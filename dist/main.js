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

function hasValidWeatherFields(weather) {
  return weather !== null
    && typeof weather === 'object'
    && !Array.isArray(weather)
    && typeof weather.name === 'string'
    && typeof weather.country === 'string'
    && Number.isFinite(weather.temp_c)
    && Number.isFinite(weather.feelslike_c)
    && Number.isFinite(weather.humidity)
    && Number.isFinite(weather.wind_kph);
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

;// ./src/dom.js


function populateDisplay(documentRef = document, lookupWeather = logic) {
  const formElement = documentRef.getElementById('weather-search');
  const displayElement = documentRef.querySelector('.display');
  const emptyStateElement = documentRef.getElementById('empty-state');
  const cityNameElement = documentRef.querySelector('.city-name');
  const countryElement = documentRef.querySelector('.country');
  const tempElement = documentRef.querySelector('.temp');
  const feelsLikeElement = documentRef.querySelector('.feels-like');
  const humidityElement = documentRef.querySelector('.humidity');
  const windElement = documentRef.querySelector('.wind');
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
      statusElement.textContent = 'Enter a city name to search.';
      inputCityElement.focus();
      return;
    }

    isSearching = true;
    statusElement.textContent = 'Searching for weather...';
    submitLabelElement.textContent = 'Searching...';
    submitButtonElement.disabled = true;
    displayElement.hidden = true;
    emptyStateElement.hidden = true;
    cityNameElement.textContent = '';
    countryElement.textContent = '';
    tempElement.textContent = '';
    feelsLikeElement.textContent = '';
    humidityElement.textContent = '';
    windElement.textContent = '';

    try {
      const appDetailsObj = await lookupWeather(inputValue);
      cityNameElement.textContent = appDetailsObj.name;
      countryElement.textContent = appDetailsObj.country;
      tempElement.textContent = `${appDetailsObj.temp_c} °C`;
      feelsLikeElement.textContent = `Feels like: ${appDetailsObj.feelslike_c} °C`;
      humidityElement.textContent = `Humidity: ${appDetailsObj.humidity}%`;
      windElement.textContent = `Wind: ${appDetailsObj.wind_kph} kmph`;
      displayElement.hidden = false;
      emptyStateElement.hidden = true;
      statusElement.textContent = '';
    } catch (error) {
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