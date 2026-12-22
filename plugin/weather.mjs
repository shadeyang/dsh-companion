// The city is explicit. No IP geolocation, GPS, requests for device location or chat data.
import { join } from 'node:path'
import { readPreference, writePreference } from './approval-mode.mjs'
const file = (root) => join(root, 'run/weather-city.json')
export function cityName(value) {
  if (typeof value !== 'string') throw Error('BAD_CITY')
  const city = value.trim().replace(/市$/u, '')
  if (city && !/^[\p{L}][\p{L} .'-]{1,39}$/u.test(city)) throw Error('BAD_CITY')
  return city
}
export function weatherCity(root) {
  try {
    return cityName(readPreference(file(root))?.city)
  } catch {
    return ''
  }
}
export function setWeatherCity(root, value) {
  writePreference(file(root), { city: cityName(value) })
}
const conditions = new Map([
  [0, '晴'],
  [1, '晴间多云'],
  [2, '多云'],
  [3, '阴'],
  [45, '雾'],
  [48, '雾'],
  ...[51, 53, 55, 56, 57].map((n) => [n, '毛毛雨']),
  ...[61, 63, 65, 66, 67, 80, 81, 82].map((n) => [n, '有雨']),
  ...[71, 73, 75, 77, 85, 86].map((n) => [n, '有雪']),
  ...[95, 96, 99].map((n) => [n, '雷雨']),
])
export class Weather {
  constructor(request = fetch) {
    this.request = request
  }
  async current(city, signal, now = Date.now()) {
    if (!city || cityName(city) !== city) return
    if (this.cached?.city === city && now >= this.cached.time && now - this.cached.time < 1200000)
      return this.cached.value
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(4800)])
    const get = async (url) => {
      const r = await this.request(url, { signal: timeout, redirect: 'error' })
      if (!r.ok) throw Error('WEATHER_UNAVAILABLE')
      return r.json()
    }
    const search = await get(
      'https://geocoding-api.open-meteo.com/v1/search?count=5&language=zh&name=' +
        encodeURIComponent(city),
    )
    const place =
      search.results?.find(
        (p) => p.name?.replace(/市$/u, '').toLowerCase() === city.toLowerCase(),
      ) || search.results?.[0]
    if (
      !place ||
      !Number.isFinite(place.latitude) ||
      !Number.isFinite(place.longitude) ||
      Math.abs(place.latitude) > 90 ||
      Math.abs(place.longitude) > 180
    )
      throw Error('UNKNOWN_CITY')
    const params = new URLSearchParams({
      latitude: place.latitude.toFixed(2),
      longitude: place.longitude.toFixed(2),
      current: 'temperature_2m,weather_code',
      timeformat: 'unixtime',
    })
    const { current: c } = await get('https://api.open-meteo.com/v1/forecast?' + params)
    if (
      !Number.isFinite(c?.time) ||
      Math.abs(now - c.time * 1000) > 3600000 ||
      !Number.isFinite(c.temperature_2m) ||
      Math.abs(c.temperature_2m) > 90 ||
      !conditions.has(c.weather_code)
    )
      throw Error('INVALID_WEATHER')
    const value = { 摄氏度: Math.round(c.temperature_2m), 天气: conditions.get(c.weather_code) }
    this.cached = { city, time: now, value }
    return value
  }
}
