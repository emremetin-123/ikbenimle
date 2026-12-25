const { z } = require('zod');
const { AppError } = require('../core/http');

const CACHE_TTL_MS = 15 * 60_000;
const DEFAULT_LOCATION = { city: 'Bursa', latitude: 40.195, longitude: 29.06 };

const geocodingResponseSchema = z.object({
    results: z.array(z.object({
        latitude: z.number(),
        longitude: z.number(),
        country_code: z.string().optional()
    })).min(1)
});

const weatherResponseSchema = z.object({
    current: z.object({
        time: z.string(),
        temperature_2m: z.number(),
        weather_code: z.number().int()
    }),
    daily: z.object({
        temperature_2m_max: z.array(z.number()).min(1),
        temperature_2m_min: z.array(z.number()).min(1)
    })
});

const createWeatherService = ({
    fetchImpl = global.fetch,
    cacheTtlMs = CACHE_TTL_MS,
    now = () => Date.now(),
    location = {
        city: process.env.WEATHER_CITY,
        latitude: process.env.WEATHER_LATITUDE,
        longitude: process.env.WEATHER_LONGITUDE
    }
} = {}) => {
    let cachedWeather = null;
    let resolvedLocation = null;

    const requestJson = async (url) => {
        try {
            const response = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
            if (response.ok) return await response.json();
        } catch {
            // Ağ ve ayrıştırma hataları aynı kullanıcı yanıtını üretir.
        }
        throw new AppError(502, 'WEATHER_UNAVAILABLE', 'Hava durumu bilgisi alınamadı.');
    };

    const resolveLocation = async () => {
        if (resolvedLocation) return resolvedLocation;
        const city = String(location.city || '').trim() || DEFAULT_LOCATION.city;
        if (location.latitude && location.longitude) {
            resolvedLocation = {
                city,
                latitude: Number(location.latitude),
                longitude: Number(location.longitude)
            };
        } else if (city === DEFAULT_LOCATION.city) {
            resolvedLocation = DEFAULT_LOCATION;
        } else {
            const params = new URLSearchParams({ name: city, count: '10', language: 'tr' });
            const parsed = geocodingResponseSchema.safeParse(
                await requestJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`)
            );
            if (!parsed.success) {
                throw new AppError(502, 'WEATHER_LOCATION_NOT_FOUND', 'Hava durumu için şehir bulunamadı.');
            }
            const match = parsed.data.results.find(item => item.country_code === 'TR')
                || parsed.data.results[0];
            resolvedLocation = { city, latitude: match.latitude, longitude: match.longitude };
        }
        return resolvedLocation;
    };

    const getTodayWeather = async () => {
        const currentTime = now();
        if (cachedWeather && cachedWeather.expiresAt > currentTime) {
            return cachedWeather.value;
        }

        const { city, latitude, longitude } = await resolveLocation();
        const params = new URLSearchParams({
            latitude: String(latitude),
            longitude: String(longitude),
            current: 'temperature_2m,weather_code',
            daily: 'temperature_2m_max,temperature_2m_min',
            timezone: 'Europe/Istanbul',
            forecast_days: '1'
        });

        const parsed = weatherResponseSchema.safeParse(
            await requestJson(`https://api.open-meteo.com/v1/forecast?${params}`)
        );
        if (!parsed.success) {
            throw new AppError(502, 'WEATHER_INVALID_RESPONSE', 'Hava durumu servisi geçersiz yanıt verdi.');
        }

        const value = {
            city,
            temperature: Math.round(parsed.data.current.temperature_2m),
            weather_code: parsed.data.current.weather_code,
            temperature_max: Math.round(parsed.data.daily.temperature_2m_max[0]),
            temperature_min: Math.round(parsed.data.daily.temperature_2m_min[0]),
            observed_at: parsed.data.current.time
        };
        cachedWeather = { value, expiresAt: currentTime + cacheTtlMs };
        return value;
    };

    return { getTodayWeather };
};

module.exports = {
    DEFAULT_LOCATION,
    createWeatherService
};
