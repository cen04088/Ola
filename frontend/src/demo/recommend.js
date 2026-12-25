// backend/recommendations/mountain_recommend.py의 산 추천 로직을 옮긴 것.
// 산사태 예보는 실시간 API가 필요해 데모에서는 반영하지 않는다(예보 없음으로 처리).
const WEIGHTS = { weather: 0.32, sunset: 0.23, duration: 0.24, distance: 0.18 };

export function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = (v) => v * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

function parseTime(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function durationScore(m, desired) {
  if (desired < m.walk_time_min) return Math.max(0, 1 - (m.walk_time_min - desired) / 120);
  if (desired > m.walk_time_max) return Math.max(0, 1 - (desired - m.walk_time_max) / 180);
  return 1;
}

function distanceScore(d, maxKm) {
  let base;
  if (d <= 30) base = 1;
  else if (d <= 80) base = 1 - (d - 30) / 50 * 0.15;
  else if (d <= 150) base = 0.85 - (d - 80) / 70 * 0.20;
  else if (d <= 300) base = 0.65 - (d - 150) / 150 * 0.25;
  else base = Math.max(0.2, 0.40 - (d - 300) / 200 * 0.20);
  if (maxKm && d > maxKm) {
    base = Math.max(0, base - Math.min((d - maxKm) / Math.max(maxKm, 30), 1.5) * 0.55);
  }
  return base;
}

export function weatherScore(w) {
  if (!w) return 0.7;
  const rain = Number(w.rainfall_mm) || 0;
  const wind = Number(w.wind_speed_ms) || 0;
  const temp = Number(w.temperature_c) || 15;
  const humidity = Number(w.humidity_pct) || 50;
  const pm25 = Number(w.pm25_ugm3) || 0;
  let score = 1;

  if (rain >= 20) score -= 0.6;
  else if (rain >= 10) score -= 0.4;
  else if (rain > 0) score -= 0.15;

  if (wind >= 12) score -= 0.35;
  else if (wind >= 8) score -= 0.2;
  else if (wind >= 5) score -= 0.1;

  if (temp <= -5 || temp >= 38) score -= 0.3;
  else if (temp <= 0 || temp >= 35) score -= 0.15;

  if (temp >= 25 && humidity >= 60) {
    const di = discomfortIndex(temp, humidity);
    if (di >= 80) score -= 0.12;
    else if (di >= 75) score -= 0.06;
    else if (di >= 68) score -= 0.02;
  }

  if (pm25 >= 75) score -= 0.18;
  else if (pm25 >= 35) score -= 0.09;
  else if (pm25 >= 15) score -= 0.04;

  score -= { low: 0, medium: 0.1, high: 0.25, very_high: 0.45 }[w.wildfire_risk || 'low'] ?? 0;
  return Math.max(0, score);
}

export function discomfortIndex(temp, humidity) {
  return 0.81 * temp + 0.01 * humidity * (0.99 * temp - 14.99) + 46.3;
}

function sunsetScore(m, departure, sunset) {
  const sunsetMin = parseTime(sunset);
  if (sunsetMin == null) return [0.7, null];
  const now = new Date();
  const start = parseTime(departure) ?? now.getHours() * 60 + now.getMinutes();
  const margin = sunsetMin - (start + (m.walk_time_max ?? 180));
  if (margin > 90) return [1, margin];
  if (margin > 60) return [0.9, margin];
  if (margin > 30) return [0.75, margin];
  if (margin > 0) return [0.5, margin];
  if (margin > -60) return [0.2, margin];
  return [0, margin];
}

function sunsetNote(margin) {
  if (margin == null) return null;
  const h = Math.floor(Math.abs(margin) / 60);
  const min = Math.abs(margin) % 60;
  if (margin >= 0) return h ? `일몰 ${h}시간 ${min}분 전 하산 완료 예상` : `일몰 ${min}분 전 하산 완료 예상`;
  return h ? `⚠️ 일몰 후 ${h}시간 ${min}분 초과 예상` : `⚠️ 일몰 ${min}분 후 하산 완료 예상`;
}

function grade(score, weather) {
  if (weather < 0.2) return ['비추천', 'danger'];
  if (score >= 72) return weather < 0.45 ? ['주의', 'caution'] : ['추천', 'safe'];
  if (score >= 42) return ['주의', 'caution'];
  return ['비추천', 'danger'];
}

export function recommendMountains(mountains, { profile = {}, location, weather, sun_times: sun } = {}) {
  const desired = Number(profile.desiredHikingMinutes ?? 180);
  const maxKm = Number(profile.maxDistanceKm ?? 200);
  const difficulty = profile.difficultyFilter || 'all';
  const wScore = weatherScore(weather);

  const results = mountains
    .filter((m) => difficulty === 'all' || m.difficulty === difficulty)
    .map((m) => {
      const km = location?.lat ? haversineKm(location.lat, location.lng, m.lat, m.lng) : null;
      const [sun_, margin] = sunsetScore(m, profile.departureTime, sun?.sunset);
      const duration = durationScore(m, desired);
      const distance = km == null ? 0.5 : distanceScore(km, maxKm);
      const score = Math.round((wScore * WEIGHTS.weather + sun_ * WEIGHTS.sunset
        + duration * WEIGHTS.duration + distance * WEIGHTS.distance) * 100);
      const [label, cls] = grade(score, wScore);
      return {
        ...m,
        safety_score: score,
        safety_label: label,
        safety_class: cls,
        distance_from_user_km: km == null ? null : Math.round(km),
        sunset_note: sunsetNote(margin),
        landslide_risk: 'low',
        score_breakdown: { weather: wScore, sunset: sun_, duration, distance, landslide: 1 },
      };
    })
    .sort((a, b) => b.safety_score - a.safety_score);

  return {
    mountains: results.filter((m) => m.safety_class === 'safe').slice(0, 6),
    alternatives: results.filter((m) => m.safety_class !== 'safe').slice(0, 3),
    total: results.length,
  };
}
