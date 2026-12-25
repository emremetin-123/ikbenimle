const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeatherService } = require('../services/weatherService');

test('Bursa hava durumu yanitini normalize eder ve onbellekten sunar', async () => {
    let requestCount = 0;
    const service = createWeatherService({
        fetchImpl: async () => {
            requestCount += 1;
            return {
                ok: true,
                json: async () => ({
                    current: {
                        time: '2026-07-30T12:00',
                        temperature_2m: 29.6,
                        weather_code: 1
                    },
                    daily: {
                        temperature_2m_max: [30.4],
                        temperature_2m_min: [15.7]
                    }
                })
            };
        },
        now: () => 1_000,
        location: {}
    });

    const first = await service.getTodayWeather();
    const second = await service.getTodayWeather();

    assert.deepEqual(first, {
        city: 'Bursa',
        temperature: 30,
        weather_code: 1,
        temperature_max: 30,
        temperature_min: 16,
        observed_at: '2026-07-30T12:00'
    });
    assert.deepEqual(second, first);
    assert.equal(requestCount, 1);
});

test('Hava durumu ayarlanan sehrin koordinatini bir kez arar', async () => {
    const urls = [];
    let time = 1_000;
    const service = createWeatherService({
        cacheTtlMs: 10,
        now: () => time,
        location: { city: 'Van' },
        fetchImpl: async (url) => {
            urls.push(new URL(url));
            const geocoding = url.startsWith('https://geocoding-api.');
            return {
                ok: true,
                json: async () => (geocoding
                    ? { results: [
                        { latitude: 1, longitude: 2, country_code: 'US' },
                        { latitude: 38.5, longitude: 43.4, country_code: 'TR' }
                    ] }
                    : {
                        current: { time: '2026-07-30T12:00', temperature_2m: 20, weather_code: 0 },
                        daily: { temperature_2m_max: [25], temperature_2m_min: [10] }
                    })
            };
        }
    });

    assert.equal((await service.getTodayWeather()).city, 'Van');
    time += 11;
    await service.getTodayWeather();
    assert.deepEqual(urls.map(url => url.hostname), [
        'geocoding-api.open-meteo.com', 'api.open-meteo.com', 'api.open-meteo.com'
    ]);
    assert.equal(urls[1].searchParams.get('latitude'), '38.5');
    assert.equal(urls[1].searchParams.get('longitude'), '43.4');
});
