import extractWeatherDetails from './logic.js';

function populateDisplay(documentRef = document, lookupWeather = extractWeatherDetails) {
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

export default populateDisplay;
