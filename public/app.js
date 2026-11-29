'use strict';

const API_URL   = '/api/weather';
const WS_URL    = `ws://${location.host}/ws/sensors`;
const POLL_MS   = 5 * 60 * 1000;

let timeOffset = 0; // ms difference: server clock vs TV clock

const DAY_NAMES   = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
                     'July', 'August', 'September', 'October', 'November', 'December'];

const AQI_LEVELS = [
    { max: 50,       label: 'Good',         bg: '#4caf50', fg: '#000' },
    { max: 100,      label: 'Moderate',     bg: '#ffeb3b', fg: '#000' },
    { max: 150,      label: 'USG',          bg: '#ff9800', fg: '#000' },
    { max: 200,      label: 'Unhealthy',    bg: '#f44336', fg: '#fff' },
    { max: 300,      label: 'V.Unhealthy',  bg: '#9c27b0', fg: '#fff' },
    { max: Infinity, label: 'Hazardous',    bg: '#7b1fa2', fg: '#fff' },
];

function aqiInfo(value) {
    return AQI_LEVELS.find(l => value <= l.max) || AQI_LEVELS[AQI_LEVELS.length - 1];
}

function $(id) {
    return document.getElementById(id);
}

// ── Clock ────────────────────────────────────────────────────────────────────

function updateClock() {
    const now  = new Date(Date.now() + timeOffset);
    let   h    = now.getHours();
    const m    = String(now.getMinutes()).padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    $('clock').textContent      = `${h}:${m}`;
    $('clock-ampm').textContent = ampm;
    $('header-date').textContent =
        `${DAY_NAMES[now.getDay()]}, ${MONTH_NAMES[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
}

// ── Sparkline ─────────────────────────────────────────────────────────────────

function buildSparkline(temps, tGlobalMin, tGlobalMax, nowHour) {
    if (!temps || temps.length < 2) return '';
    const W = 100, H = 36;
    const TOP = 2, BOT = 34;
    const n      = temps.length;
    const xStep  = W / (n - 1);
    const tMin   = (tGlobalMin != null) ? tGlobalMin : Math.min(...temps);
    const tMax   = (tGlobalMax != null) ? tGlobalMax : Math.max(...temps);
    const tRange = tMax - tMin || 1;

    const tempPts = temps.map((t, i) => {
        const x = (i * xStep).toFixed(1);
        const y = (TOP + (BOT - TOP) * (1 - (t - tMin) / tRange)).toFixed(1);
        return `${x},${y}`;
    }).join(' ');

    let nowLine = '';
    if (nowHour != null && nowHour >= 0 && nowHour <= n - 1) {
        const nx = (nowHour / (n - 1) * W).toFixed(1);
        nowLine = `<line x1="${nx}" y1="${TOP}" x2="${nx}" y2="${BOT}" stroke="rgba(255,255,255,0.6)" stroke-width="0.75" stroke-dasharray="2,1.5"/>`;
    }

    return `<p class='fc-sparkline-label'>TEMPERATURE</p><svg class="fc-sparkline" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${tempPts}" fill="none" stroke="#ffb74d" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>${nowLine}</svg>`;
}

function buildPrecipSparkline(precips, nowHour) {
    if (!precips || precips.length < 1) return '';
    const W = 100, H = 20;
    const TOP = 2;
    const n     = precips.length;
    const xStep = W / n;
    const gap   = 0.5;

    const bars = precips.map((p, i) => {
        const barH = ((p / 99)+ 0.01) * (H - TOP); // ensure even 0% shows a tiny bar, and 100% doesn't exceed the viewBox
        // if (barH < 0.5) return '';
        const x = (i * xStep).toFixed(1);
        const y = (H - barH).toFixed(1);
        const w = Math.max(xStep - gap, 0.5).toFixed(1);
        let outHTML = `<line x1="${x}" y1="${y}" x2="${(parseFloat(x) + parseFloat(w)).toFixed(1)}" y2="${y}" stroke="rgba(79,195,247,0.9)" stroke-width="0.75"/>`;
        if (barH >= 0.75) {
            outHTML += `<rect x="${x}" y="${y}" width="${w}" height="${barH.toFixed(1)}" fill="rgba(79,195,247,0.6)"/>`;
        }
        return outHTML;
    }).join('');

    let nowLine = '';
    if (nowHour != null && nowHour >= 0 && nowHour <= n) {
        const nx = (nowHour / n * W).toFixed(1);
        nowLine = `<line x1="${nx}" y1="${TOP}" x2="${nx}" y2="${H}" stroke="rgba(255,255,255,0.6)" stroke-width="0.75" stroke-dasharray="2,1.5"/>`;
    }

    return `<p class='fc-sparkline-label'>PRECIPITATION</p><svg class="fc-precip-sparkline" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}${nowLine}</svg>`;
}

function buildPressureSparkline(pressures, pGlobalMin, pGlobalMax, nowHour) {
    if (!pressures || pressures.length < 2) return '';
    const W = 100, H = 20;
    const TOP = 2, BOT = 18;
    const n      = pressures.length;
    const xStep  = W / (n - 1);
    const pMin   = (pGlobalMin != null) ? pGlobalMin : Math.min(...pressures);
    const pMax   = (pGlobalMax != null) ? pGlobalMax : Math.max(...pressures);
    const pRange = pMax - pMin || 1;
    const localMin = Math.min(...pressures);
    const localMax = Math.max(...pressures);
    const pts = pressures.map((p, i) => {
        const x = (i * xStep).toFixed(1);
        const y = (TOP + (BOT - TOP) * (1 - (p - pMin) / pRange)).toFixed(1);
        return `${x},${y}`;
    }).join(' ');

    let nowLine = '';
    if (nowHour != null && nowHour >= 0 && nowHour <= n - 1) {
        const nx = (nowHour / (n - 1) * W).toFixed(1);
        nowLine = `<line x1="${nx}" y1="${TOP}" x2="${nx}" y2="${BOT}" stroke="rgba(255,255,255,0.6)" stroke-width="0.75" stroke-dasharray="2,1.5"/>`;
    }

    // NOTE: I know the ± range in the is a range and not a deviation from a mean, but intuitively I will know this conveys a range not a variance.
    return `<p class='fc-sparkline-label'>PRESSURE (±${Math.round((localMax - localMin))} hPa)</p><svg class="fc-pressure-sparkline" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#ce93d8" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>${nowLine}</svg>`;
}

// ── Render helpers ───────────────────────────────────────────────────────────

function renderCurrent(weather, aqi) {
    if (!weather) return;
    $('temperature').textContent = Math.round(weather.temperature);
    $('humidity').textContent    = `${weather.humidity}%`;
    $('wind-speed').textContent  = `${Math.round(weather.wind_speed)} mph`;
    $('pressure').textContent    = `${Math.round(weather.pressure)} hPa`;
    $('precip-prob').textContent = `${weather.precipitation_probability}%`;
    $('cloud-cover').textContent = `${weather.cloud_cover}%`;
    $('uv-index').textContent    = weather.uv_index;

    if (aqi) {
        $('pm25').textContent = `${aqi.pm2_5} µg/m³`;
        const info  = aqiInfo(aqi.us_aqi);
        const badge = $('aqi-badge');
        badge.textContent        = `AQI ${aqi.us_aqi} · ${info.label}`;
        badge.style.background   = info.bg;
        badge.style.color        = info.fg;
    }
}

function renderForecast(forecast, yesterdayPressure) {
    if (!forecast || !forecast.days) return;
    const today = new Date(Date.now() + timeOffset).toISOString().slice(0, 10);

    const allTemps     = forecast.days.reduce((a, d) => a.concat((d.hourly && d.hourly.temperature) || []), []).filter(v => v != null);
    const allPressures = forecast.days.reduce((a, d) => a.concat((d.hourly && d.hourly.pressure)    || []), []).filter(v => v != null);
    const tGlobalMin   = allTemps.length     ? Math.min(...allTemps)     : null;
    const tGlobalMax   = allTemps.length     ? Math.max(...allTemps)     : null;
    const pGlobalMin   = allPressures.length ? Math.min(...allPressures) : null;
    const pGlobalMax   = allPressures.length ? Math.max(...allPressures) : null;
    const nowDate      = new Date(Date.now() + timeOffset);
    const nowHour      = nowDate.getHours() + nowDate.getMinutes() / 60;

    $('forecast-cards').innerHTML = forecast.days.map((day, i) => {
        const d          = new Date(day.date + 'T12:00:00');
        const dayName    = i === 0 ? 'Today' : DAY_NAMES[d.getDay()];
        const isToday    = day.date === today;
        const dayNowHour = isToday ? nowHour : null;

        const precip = day.precip_prob != null ? `${day.precip_prob}%` : '--';
        const wind   = day.wind_max   != null ? `${Math.round(day.wind_max)} mph` : '--';

        let pressureHtml;
        if (i === 0) {
            if (yesterdayPressure != null && day.pressure_mean != null) {
                const delta = Math.round(day.pressure_mean) - Math.round(yesterdayPressure);
                if (delta === 0)     pressureHtml = `<span class="fc-pressure-flat">+0 hPa</span>`;
                else if (delta > 0)  pressureHtml = `<span class="fc-pressure-up">+${delta} hPa</span>`;
                else                 pressureHtml = `<span class="fc-pressure-down">${delta} hPa</span>`;
            } else {
                pressureHtml = day.pressure_mean != null ? `${Math.round(day.pressure_mean)} hPa` : '--';
            }
        } else if (day.pressure_mean == null) {
            pressureHtml = '--';
        } else {
            const prev  = forecast.days[i - 1].pressure_mean;
            const delta = prev != null ? Math.round(day.pressure_mean) - Math.round(prev) : null;
            if (delta == null) {
                pressureHtml = '--';
            } else if (delta === 0) {
                pressureHtml = `<span class="fc-pressure-flat">+0 hPa</span>`;
            } else if (delta > 0) {
                pressureHtml = `<span class="fc-pressure-up">+${delta} hPa</span>`;
            } else {
                pressureHtml = `<span class="fc-pressure-down">${delta} hPa</span>`;
            }
        }

        const tempSparkline = buildSparkline(
            day.hourly && day.hourly.temperature,
            tGlobalMin, tGlobalMax, dayNowHour
        );
        const precipSparkline = buildPrecipSparkline(
            day.hourly && day.hourly.precip_prob, dayNowHour
        );
        const pressureSparkline = buildPressureSparkline(
            day.hourly && day.hourly.pressure,
            pGlobalMin, pGlobalMax, dayNowHour
        );
        return `<div class="fc-card${isToday ? ' fc-card--today' : ''}">
            <div class="fc-day">${dayName}</div>
            <div class="fc-temps">
                <span class="fc-high">${Math.round(day.temp_max)}°</span>
                <span class="fc-low">${Math.round(day.temp_min)}°</span>
            </div>
            <dl class="fc-stats">
                <dt>Precip</dt><dd>${precip}</dd>
                <dt>Wind</dt><dd>${wind}</dd>
                <dt>Pressure</dt><dd>${pressureHtml}</dd>
            </dl>
            ${tempSparkline}
            ${precipSparkline}
            ${pressureSparkline}
        </div>`;
    }).join('');
}

// ── Data fetching ────────────────────────────────────────────────────────────

async function poll() {
    try {
        const res = await fetch(API_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.serverTime) {
            timeOffset = new Date(data.serverTime).getTime() - Date.now();
        }
        renderCurrent(data.weather, data.aqi);
        renderForecast(data.forecast, data.weather && data.weather.yesterday_pressure);
        updateRadarVisibility(data.weather, data.forecast);
        $('last-updated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (e) {
        console.error('Weather fetch failed:', e);
    }
}

// ── Sensor WebSocket ─────────────────────────────────────────────────────

const SENSOR_STALE_MS = 5 * 60 * 1000;
const sensorLastSeen  = {}; // cardId → timestamp

let sensorWS = null;

function sortSensorCards() {
    const container = $('sensor-cards');
    Array.from(container.children)
        .sort((a, b) => {
            const nameA = (a.querySelector('.sensor-name') || {}).textContent || '';
            const nameB = (b.querySelector('.sensor-name') || {}).textContent || '';
            return nameA.localeCompare(nameB);
        })
        .forEach(card => container.appendChild(card));
}

function valueHtml(median, rawRange) {
    var fixed = median.toFixed(1);
    if (rawRange >= 0.5) {
        return fixed.slice(0, -1) + '<span class="range-uncertain">?</span>';
    }
    return fixed;
}

function batteryIcon(pct) {
    var p   = Math.max(0, Math.min(100, pct));
    var fw  = (14 * p / 100).toFixed(1);
    var col = p >= 30 ? '#1a5e1c' : p >= 15 ? '#d29c4b' : '#c23b31';
    return '<svg class="batt-icon" viewBox="0 0 22 9" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="0.5" y="0.5" width="16" height="8" rx="2" ry="2" fill="none" stroke="#555" stroke-width="1"/>' +
        '<rect x="16" y="2.5" width="2.5" height="4" rx="1" fill="#555"/>' +
        '<rect x="1.5" y="1.5" width="' + fw + '" height="6" rx="1" fill="' + col + '"/>' +
        '</svg>';
}

function handleSensorMessage(data) {
    if (!data.topic || !data.fields) return;
    const cardId = 'sc-' + data.topic.replace(/[^a-zA-Z0-9]/g, '-');
    let card = document.getElementById(cardId);
    const isNew = !card;
    if (isNew) {
        card = document.createElement('div');
        card.className = 'sensor-card';
        card.id = cardId;
        $('sensor-cards').appendChild(card);
        assignSensorColor(data.topic);
        fetchSensorTrend(data.topic);
    }
    sensorLastSeen[cardId] = Date.now();
    card.classList.remove('sensor-card--stale');
    const f         = data.fields;
    const t         = f.temperature;
    const h         = f.humidity;
    const b         = f.battery;
    const tRangeRaw = t.max - t.min;
    const hRangeRaw = h.max - h.min;
    const color     = sensorColors[data.topic];
    card.innerHTML =
        `<div class="sensor-name"><span class="sensor-color-dot" style="background:${color}"></span>${data.friendly_name}</div>` +
        `<div class="sensor-row">` +
        `<span class="sensor-val">${valueHtml(t.median, tRangeRaw)}°</span>` +
        `<span class="sensor-val">${valueHtml(h.median, hRangeRaw)}%</span>` +
        batteryIcon(b.median) +
        `</div>`;
    if (isNew) sortSensorCards();
}

// ── Sensor Trend Chart ───────────────────────────────────────────────────

const SENSOR_COLORS = [
    '#4fc3f7',  // cyan
    '#ff8a65',  // orange
    '#a5d6a7',  // green
    '#ce93d8',  // purple
    '#fff176',  // yellow
    '#ef9a9a',  // red
    '#80cbc4',  // teal
];

const sensorColors    = {};  // topic → color
const sensorTrendData = {};  // topic → [{ ts, median }]
let   colorIndex      = 0;

const TREND_MS = 48 * 60 * 60 * 1000;

function assignSensorColor(topic) {
    if (!sensorColors[topic]) {
        sensorColors[topic] = SENSOR_COLORS[colorIndex % SENSOR_COLORS.length];
        colorIndex++;
    }
    return sensorColors[topic];
}

function parseTrendCSV(text) {
    return text.trim().split('\n')
        .map(function (line) {
            var parts     = line.split(',');
            var medianStr = parts[0];
            var tsStr     = parts[3];
            var ts        = new Date(tsStr).getTime();
            if (isNaN(ts)) return null;
            var median = medianStr === 'null' ? null : parseFloat(medianStr);
            return { ts: ts, median: isNaN(median) ? null : median };
        })
        .filter(Boolean);
}

async function fetchSensorTrend(topic) {
    try {
        const res = await fetch('/api/sensor/' + topic + '/temperature');
        if (!res.ok) return;
        const text = await res.text();
        sensorTrendData[topic] = parseTrendCSV(text);
        renderSensorTrendChart();
    } catch (e) {
        console.error('Trend fetch failed:', topic, e);
    }
}

function renderSensorTrendChart() {
    const wrap = $('sensor-trend-wrap');
    if (!wrap) return;

    const W = 600, H = 120;
    const PT = 8, PR = 8, PB = 8, PL = 8;
    const now  = Date.now() + timeOffset;
    const tMin = now - TREND_MS;

    // Compute global Y range across all sensors
    let yMin = Infinity, yMax = -Infinity;
    Object.values(sensorTrendData).forEach(function (rows) {
        rows.forEach(function (r) {
            if (r.median !== null) {
                if (r.median < yMin) yMin = r.median;
                if (r.median > yMax) yMax = r.median;
            }
        });
    });

    if (!isFinite(yMin)) { wrap.innerHTML = ''; return; }

    const yPad  = Math.max((yMax - yMin) * 0.12, 1);
    const yLow  = yMin - yPad;
    const yHigh = yMax + yPad;

    const sx = function (x) { return PL + (x - tMin) / (now - tMin) * (W - PL - PR); };
    const sy = function (y) { return PT + (1 - (y - yLow) / (yHigh - yLow)) * (H - PT - PB); };

    const parts = [];
    parts.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">');

    // Vertical grid lines every 6 hours
    for (let h = 0; h <= 48; h += 6) {
        const x = sx(now - h * 3600000).toFixed(1);
        parts.push('<line x1="' + x + '" y1="' + PT + '" x2="' + x + '" y2="' + (H - PB) + '" stroke="#2a2a2a" stroke-width="1"/>');
    }

    // One set of polyline segments per sensor
    Object.keys(sensorTrendData).forEach(function (topic) {
        const rows  = sensorTrendData[topic];
        const color = sensorColors[topic] || '#888888';
        const inWin = rows.filter(function (r) { return r.ts >= tMin && r.ts <= now; });

        let seg     = [];
        let wasNull = false;
        const breakMarkers = [];  // SVG coords {x,y} where continuity broke or resumed

        function flush(dueToBreak) {
            if (seg.length >= 2) {
                const pts = seg.map(function (r) {
                    return sx(r.ts).toFixed(1) + ',' + sy(r.median).toFixed(1);
                }).join(' ');
                var d = 'M ' + pts.split(' ').join(' L ');
                // parts.push('<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" opacity="0.9"/>');
                parts.push('<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.5"/>');
            }
            if (dueToBreak && seg.length >= 1) {
                const last = seg[seg.length - 1];
                breakMarkers.push({ x: sx(last.ts), y: sy(last.median) });
            }
            seg = [];
        }

        inWin.forEach(function (r) {
            if (r.median === null) {
                flush(true);
                wasNull = true;
            } else {
                if (wasNull) {
                    breakMarkers.push({ x: sx(r.ts), y: sy(r.median) });
                    wasNull = false;
                }
                seg.push(r);
            }
        });
        flush(false);

        // Draw break markers as small × crosses
        const S = 3;
        breakMarkers.forEach(function (m) {
            const x = m.x.toFixed(1), y = m.y.toFixed(1);
            const x0 = (m.x - S).toFixed(1), x1 = (m.x + S).toFixed(1);
            const y0 = (m.y - S).toFixed(1), y1 = (m.y + S).toFixed(1);
            parts.push('<line x1="' + x0 + '" y1="' + y0 + '" x2="' + x1 + '" y2="' + y1 + '" stroke="' + color + '" stroke-width="1.5" stroke-linecap="round"/>');
            parts.push('<line x1="' + x1 + '" y1="' + y0 + '" x2="' + x0 + '" y2="' + y1 + '" stroke="' + color + '" stroke-width="1.5" stroke-linecap="round"/>');
        });
    });

    parts.push('</svg>');

    // Time labels (X-axis) — every 6 h, pinned to bottom of wrap
    var timeLabelHtml = '';
    for (var hh = 6; hh <= 42; hh += 6) {
        var ts   = now - hh * 3600000;
        var d    = new Date(ts);
        var hr   = d.getHours();
        var ampm = hr >= 12 ? 'pm' : 'am';
        hr = hr % 12 || 12;
        var xPct = (sx(ts) / W * 100).toFixed(1);
        timeLabelHtml += '<span class="trend-xlabel" style="left:' + xPct + '%">' + hr + ampm + '</span>';
    }

    // Y-axis labels — min, mid, max in °F
    var yMid = (yMin + yMax) / 2;
    var yAxisPts = [
        { temp: yMax, y: sy(yMax) },
        { temp: yMid, y: sy(yMid) },
        { temp: yMin, y: sy(yMin) },
    ];
    var yLabelHtml = yAxisPts.map(function (item) {
        var yPct = (item.y / H * 100).toFixed(1);
        return '<span class="trend-ylabel" style="top:' + yPct + '%">' + Math.round(item.temp) + '°F</span>';
    }).join('');

    wrap.innerHTML = parts.join('') + timeLabelHtml + yLabelHtml;
}

function checkSensorStaleness() {
    const now = Date.now();
    Object.keys(sensorLastSeen).forEach(function (cardId) {
        var card = document.getElementById(cardId);
        if (!card) return;
        if (now - sensorLastSeen[cardId] >= SENSOR_STALE_MS) {
            card.classList.add('sensor-card--stale');
        }
    });
}

async function loadSensors() {
    try {
        const res = await fetch('/api/sensors');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        Object.values(data).forEach(handleSensorMessage);
    } catch (e) {
        console.error('Sensor initial load failed:', e);
    }
}

function connectSensorWS() {
    if (sensorWS && sensorWS.readyState < 2) return;
    sensorWS = new WebSocket(WS_URL);
    sensorWS.addEventListener('message', function (evt) {
        try {
            handleSensorMessage(JSON.parse(evt.data));
        } catch (e) {
            console.error('Sensor WS parse error:', e);
        }
    });
    sensorWS.addEventListener('close', function () {
        setTimeout(connectSensorWS, 5000);
    });
    sensorWS.addEventListener('error', function () {
        // close event will fire and trigger reconnect
    });
}

// ── Radar ─────────────────────────────────────────────────────────────────────
//
// Lat/lon are read from Node-RED global context via /api/radar/config.
// Set global.latitude and global.longitude in Node-RED (e.g. via the
// Context editor or an inject node on deploy).
//
const RADAR_ZOOM         = 7;     // (7 county-level; 6 = wide regional)
const RADAR_TILE_PX      = 512;   // RainViewer tile size (do not change)
const RADAR_FRAME_MS     = 600;   // ms per animation frame
const RADAR_LOOP_PAUSE_MS = 1200; // hold on last frame before restarting
const RADAR_REFRESH_MS   = 10 * 60 * 1000;

// Radar is only shown when precip chance in the current hour or the next
// RADAR_LOOKAHEAD_HOURS hours reaches RADAR_PRECIP_THRESHOLD (%).
const RADAR_PRECIP_THRESHOLD = 20;
const RADAR_LOOKAHEAD_HOURS  = 2;
// Append ?radar=1 to the URL to force the radar on (handy for testing on a dry day)
const RADAR_FORCE = /[?&]radar=1\b/.test(location.search);

let RADAR_LAT = null;
let RADAR_LON = null;

let radarFrames      = [];       // [{time, type}]  past then nowcast
let radarFrameIdx    = 0;
let radarTimer       = null;
let radarPreloaded   = {};       // time → [9 img elements]  (3×3 grid)
let radarAnimImgs    = [];       // the 9 live <img> elements in the anim layer
let radarGridTx      = 0;        // top-left tile X of the 3×3 grid
let radarGridTy      = 0;        // top-left tile Y of the 3×3 grid
let radarPreloadDiv  = null;     // hidden DOM container for preload images
let radarPauseTimeout = null;    // end-of-loop hold timeout
let radarRefreshTimer = null;    // periodic manifest refresh while visible
let radarVisible     = false;
let radarGen         = 0;        // bumped on stop so stale initRadar calls bail out

function latLonToTile(lat, lon, z) {
    const n    = Math.pow(2, z);
    const x    = Math.floor((lon + 180) / 360 * n);
    const latR = lat * Math.PI / 180;
    const y    = Math.floor((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n);
    return { x, y };
}

function latLonPixelInGrid(lat, lon, z, gridTx, gridTy) {
    const n    = Math.pow(2, z);
    const latR = lat * Math.PI / 180;
    const ex   = (lon + 180) / 360 * n;
    const ey   = (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n;
    return {
        px: (ex - gridTx) * RADAR_TILE_PX,
        py: (ey - gridTy) * RADAR_TILE_PX,
    };
}

function buildRadarTileGrid(container, getSrc) {
    container.innerHTML = '';
    container.style.width  = (3 * RADAR_TILE_PX) + 'px';
    container.style.height = (3 * RADAR_TILE_PX) + 'px';
    const imgs = [];
    for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
            const img      = document.createElement('img');
            img.style.position = 'absolute';
            img.style.left     = (dx * RADAR_TILE_PX) + 'px';
            img.style.top      = (dy * RADAR_TILE_PX) + 'px';
            img.style.width    = RADAR_TILE_PX + 'px';
            img.style.height   = RADAR_TILE_PX + 'px';
            img.src            = getSrc(dx, dy);
            container.appendChild(img);
            imgs.push(img);
        }
    }
    return imgs;
}

function positionRadarGrids() {
    const wrap = $('radar-wrap');
    // offsetWidth/Height works in older WebKit where clientWidth may return 0
    const wrapW = wrap.clientWidth  || wrap.offsetWidth  || 280;
    const wrapH = wrap.clientHeight || wrap.offsetHeight || 300;
    const { px, py } = latLonPixelInGrid(RADAR_LAT, RADAR_LON, RADAR_ZOOM, radarGridTx, radarGridTy);
    const left = Math.round(wrapW / 2 - px);
    const top  = Math.round(wrapH / 2 - py);
    console.log('[radar] positionRadarGrids wrap:', wrapW, 'x', wrapH, 'offset:', left, top);
    [$('radar-map'), $('radar-anim')].forEach(function (el) {
        if (el) { el.style.left = left + 'px'; el.style.top = top + 'px'; }
    });
}

function preloadRadarFrame(frameIdx) {
    const frame = radarFrames[frameIdx];
    if (!frame || radarPreloaded[frame.time]) return Promise.resolve();

    // Attach preload images to a hidden DOM node so WebOS fires onload/onerror.
    // Detached new Image() objects do NOT reliably fire events on older WebKit.
    if (!radarPreloadDiv) {
        radarPreloadDiv = document.createElement('div');
        radarPreloadDiv.style.display = 'none';
        document.body.appendChild(radarPreloadDiv);
    }

    const imgs     = [];
    const promises = [];

    for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
            const img = document.createElement('img');
            const src = '/api/radar/tile/' + frame.time + '/' + RADAR_ZOOM
                      + '/' + (radarGridTx + dx) + '/' + (radarGridTy + dy);
            promises.push(new Promise(function (resolve) {
                img.onload  = resolve;
                img.onerror = function () {
                    console.warn('[radar] tile load failed:', src);
                    resolve();
                };
            }));
            img.src = src;
            radarPreloadDiv.appendChild(img);
            imgs.push(img);
        }
    }

    radarPreloaded[frame.time] = imgs;
    // Race against a 20s timeout so a slow/stalled tile never blocks animation
    return Promise.race([
        Promise.all(promises),
        new Promise(function (resolve) { setTimeout(resolve, 20000); })
    ]);
}

function showRadarFrame(idx) {
    const frame = radarFrames[idx];
    if (!frame) return;
    const imgs = radarPreloaded[frame.time];
    if (!imgs) return;

    for (let i = 0; i < radarAnimImgs.length; i++) {
        radarAnimImgs[i].src = imgs[i] ? imgs[i].src : '';
    }

    const d    = new Date(frame.time * 1000);
    let   h    = d.getHours();
    const m    = String(d.getMinutes()).padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const prefix = frame.type === 'nowcast' ? '▶ ' : '';
    $('radar-time-label').textContent = prefix + h + ':' + m + ' ' + ampm;
}

function tickRadar() {
    const next  = (radarFrameIdx + 1) % radarFrames.length;
    const frame = radarFrames[next];
    if (!frame || !radarPreloaded[frame.time]) return;  // not loaded yet, wait

    if (next === 0) {
        // End of loop — pause on the last frame, then restart
        clearInterval(radarTimer);
        radarTimer = null;
        radarPauseTimeout = setTimeout(function () {
            radarPauseTimeout = null;
            radarFrameIdx = 0;
            showRadarFrame(0);
            radarTimer = setInterval(tickRadar, RADAR_FRAME_MS);
        }, RADAR_LOOP_PAUSE_MS);
        return;
    }

    radarFrameIdx = next;
    showRadarFrame(radarFrameIdx);
}

async function initRadar() {
    const gen      = radarGen;
    const statusEl = $('radar-status');
    if (statusEl) {
        statusEl.textContent = 'Loading radar…';
        statusEl.classList.remove('radar-status--hidden');
    }

    try {
        // Resolve lat/lon from Node-RED global context
        const cfgRes = await fetch('/api/radar/config');
        if (!cfgRes.ok) throw new Error('radar/config HTTP ' + cfgRes.status);
        const cfg = await cfgRes.json();
        if (gen !== radarGen) return;
        if (cfg.error) throw new Error(cfg.error);
        RADAR_LAT = cfg.lat;
        RADAR_LON = cfg.lon;
        console.log('[radar] config lat:', RADAR_LAT, 'lon:', RADAR_LON);

        const res  = await fetch('/api/radar/manifest');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        if (gen !== radarGen) return;

        const past    = (data.radar && data.radar.past)    || [];
        const nowcast = (data.radar && data.radar.nowcast) || [];
        radarFrames   = past.map(function (f)    { return { time: f.time, type: 'past'    }; })
                   .concat(nowcast.map(function (f) { return { time: f.time, type: 'nowcast' }; }));

        if (radarFrames.length === 0) {
            if (statusEl) statusEl.textContent = 'No radar data';
            return;
        }

        const center = latLonToTile(RADAR_LAT, RADAR_LON, RADAR_ZOOM);
        radarGridTx  = center.x - 1;   // top-left corner of 3×3
        radarGridTy  = center.y - 1;

        // Static OSM base layer
        buildRadarTileGrid($('radar-map'), function (dx, dy) {
            return '/api/map/tile/' + RADAR_ZOOM
                 + '/' + (radarGridTx + dx) + '/' + (radarGridTy + dy);
        });

        // Animation layer — 9 <img> elements, src swapped each tick
        radarAnimImgs = buildRadarTileGrid($('radar-anim'), function () { return ''; });

        positionRadarGrids();

        // Synchronously load frame 0, then begin animating
        console.log('[radar] preloading frame 0, tile example:', '/api/radar/tile/' + radarFrames[0].time + '/' + RADAR_ZOOM + '/' + radarGridTx + '/' + radarGridTy);
        await preloadRadarFrame(0);
        if (gen !== radarGen) return;
        radarFrameIdx = 0;
        showRadarFrame(0);
        console.log('[radar] frame 0 shown, anim img[0] src:', radarAnimImgs[0] ? radarAnimImgs[0].src : 'none');
        if (statusEl) { statusEl.textContent = ''; statusEl.classList.add('radar-status--hidden'); }

        if (radarTimer) clearInterval(radarTimer);
        radarTimer = setInterval(tickRadar, RADAR_FRAME_MS);

        // Preload remaining frames in the background
        for (let i = 1; i < radarFrames.length; i++) {
            preloadRadarFrame(i);
        }

    } catch (e) {
        if (gen !== radarGen) return;
        console.error('Radar init failed:', e);
        if (statusEl) statusEl.textContent = 'Radar unavailable';
    }
}

function stopRadar() {
    radarGen++;
    if (radarTimer)        { clearInterval(radarTimer);       radarTimer = null; }
    if (radarPauseTimeout) { clearTimeout(radarPauseTimeout); radarPauseTimeout = null; }
    radarPreloaded = {};
    radarFrameIdx  = 0;
    radarFrames    = [];
    if (radarPreloadDiv) radarPreloadDiv.innerHTML = '';  // release preloaded tiles
}

function refreshRadar() {
    stopRadar();
    initRadar();
}

// Highest precip probability (%) for the current hour plus the next
// RADAR_LOOKAHEAD_HOURS hours, using the hourly forecast (rolls into tomorrow
// near midnight) and the current-conditions value.
function upcomingPrecipChance(weather, forecast) {
    let max = (weather && weather.precipitation_probability != null)
        ? weather.precipitation_probability : 0;
    if (!forecast || !forecast.days) return max;

    const now   = new Date(Date.now() + timeOffset);
    const today = now.getFullYear() + '-'
                + String(now.getMonth() + 1).padStart(2, '0') + '-'
                + String(now.getDate()).padStart(2, '0');
    const dayIdx = forecast.days.findIndex(function (d) { return d.date === today; });
    if (dayIdx < 0) return max;

    const hourly = forecast.days.slice(dayIdx).reduce(function (a, d) {
        return a.concat((d.hourly && d.hourly.precip_prob) || []);
    }, []);
    const h = now.getHours();
    for (let i = h; i <= h + RADAR_LOOKAHEAD_HOURS && i < hourly.length; i++) {
        if (hourly[i] != null && hourly[i] > max) max = hourly[i];
    }
    return max;
}

function setRadarVisible(show) {
    if (show === radarVisible) return;
    radarVisible = show;
    const panel = $('panel-current');
    if (show) {
        panel.classList.add('has-radar');
        refreshRadar();  // layout is now visible, so the grid centres correctly
        radarRefreshTimer = setInterval(refreshRadar, RADAR_REFRESH_MS);
    } else {
        panel.classList.remove('has-radar');
        if (radarRefreshTimer) { clearInterval(radarRefreshTimer); radarRefreshTimer = null; }
        stopRadar();
    }
}

function updateRadarVisibility(weather, forecast) {
    const chance = upcomingPrecipChance(weather, forecast);
    setRadarVisible(RADAR_FORCE || chance >= RADAR_PRECIP_THRESHOLD);
}

// ── Init ──────────────────────────────────────────────────────────────────

setInterval(updateClock, 1000);
updateClock();

poll();
setInterval(poll, POLL_MS);

loadSensors();
connectSensorWS();
setInterval(checkSensorStaleness, 30 * 1000);
setInterval(function () {
    Object.keys(sensorTrendData).forEach(fetchSensorTrend);
}, 10 * 60 * 1000);

// Radar is started/stopped by updateRadarVisibility() on each weather poll.
