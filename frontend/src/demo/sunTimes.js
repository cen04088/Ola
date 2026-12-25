// 날짜와 좌표로 일출·일몰(KST)을 계산한다. (NOAA 근사식, 오차 약 1~2분)
const RAD = Math.PI / 180;

export function sunTimes(date, lat, lng) {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const day = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000;
  const g = (2 * Math.PI / 365) * (day - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const hourAngle = Math.acos(
    Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl),
  ) / RAD;
  const toKst = (utcMinutes) => {
    const m = (Math.round(utcMinutes) + 540 + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  return {
    sunrise: toKst(720 - 4 * (lng + hourAngle) - eqTime),
    sunset: toKst(720 - 4 * (lng - hourAngle) - eqTime),
  };
}
