import extractWeatherDetails from './logic.js';
import { getAtmosphereState, getConditionGlyph } from './atmosphere.js';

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

function populateDisplay(documentRef = document, lookupWeather = extractWeatherDetails) {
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

export default populateDisplay;
