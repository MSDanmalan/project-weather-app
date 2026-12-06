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

export default extractWeatherDetails;
