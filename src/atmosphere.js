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

export { classifyWeatherCondition, getAtmosphereState, getConditionGlyph };
