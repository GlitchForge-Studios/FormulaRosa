// FormulaRosa dashboard
// Reads the JSON the receiver writes (json/championship.json and json/races/*.json)
// and renders four views: Standings, Weekends, Drivers and Head to Head.

// ============================================================================
// 1. SETTINGS
// ============================================================================

const DATA_URL = './json';

// Team colour and short code. Colours chosen so teams don't look like each other or like the UI.
const TEAMS = {
    'PREMA Racing': { color: '#E10600', code: 'PRE' },
    'Invicta Racing': { color: '#FFD100', code: 'INV' },
    'Van Amersfoort Racing': { color: '#FF6A00', code: 'VAR' },
    'MP Motorsport': { color: '#FFC9A3', code: 'MP' },
    'Trident': { color: '#2563EB', code: 'TRI' },
    'DAMS Lucas Oil': { color: '#818CF8', code: 'DAM' },
    'ART Grand Prix': { color: '#E5E7EB', code: 'ART' },
    'Hitech Pulse-Eight': { color: '#9CA3AF', code: 'HIT' },
    'Rodin Motorsport': { color: '#2DD4BF', code: 'ROD' },
    'Campos Racing': { color: '#C0502E', code: 'CAM' },
    'AIX Racing': { color: '#22C55E', code: 'AIX' }
};

// Tyre colour and letter as in the game. Names come from ResultParser.ts.
const TYRES = {
    'Super Soft': { letter: 'SS', color: '#FF4FB4' },
    'Soft': { letter: 'S', color: '#E10600' },
    'Medium': { letter: 'M', color: '#FFD100' },
    'Hard': { letter: 'H', color: '#F5F5F5' },
    'Intermediate': { letter: 'I', color: '#22C55E' },
    'Wet': { letter: 'W', color: '#3B82F6' }
};

// Sessions in the JSON. In F2 the "race" is the Feature race.
const SESSIONS = [
    { key: 'qualifying', label: 'Qualifying' },
    { key: 'sprint', label: 'Sprint' },
    { key: 'race', label: 'Feature' }
];

const CHART_LIMITS = [[6, 'Top 6'], [10, 'Top 10'], [99, 'All']];

// ============================================================================
// 2. HELPERS
// ============================================================================

function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function twoDigits(number) {
    return String(number).padStart(2, '0');
}

function teamColor(teamName) {
    return TEAMS[teamName]?.color ?? '#0090D0';
}

function teamCode(teamName) {
    return TEAMS[teamName]?.code ?? String(teamName ?? '?').slice(0, 3).toUpperCase();
}

// Small coloured label with the team code, so teams are recognisable without relying on colour alone
function teamTag(teamName) {
    return `<span class="team-tag" style="background:${teamColor(teamName)}" title="${esc(teamName)}">${esc(teamCode(teamName))}</span>`;
}

// "STANĚK" → "STA", "Oliver Goethe" → "GOE"
function shortCode(name) {
    const parts = String(name).trim().split(/\s+/);
    const last = parts[parts.length - 1] ?? '';
    return last.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || '---';
}

function isFinished(result) {
    return String(result?.status).toLowerCase() === 'finished';
}

// Short label for a non-finished status, e.g. "didnotfinish" → "DNF"
function statusLabel(status) {
    const labels = { didnotfinish: 'DNF', retired: 'RET' };
    return labels[String(status).toLowerCase()] ?? String(status ?? '-');
}

// "1:37.562" or "1:02:03.456" → milliseconds, null for "-" or invalid
function parseTime(time) {
    const parts = String(time ?? '').trim().split(':');
    if (parts.length < 2 || parts.length > 3) return null;
    const seconds = Number(parts.pop());
    if (Number.isNaN(seconds)) return null;
    let ms = Math.round(seconds * 1000), multiplier = 60_000;
    for (let i = parts.length - 1; i >= 0; i--) {
        const n = Number(parts[i]);
        if (!Number.isInteger(n)) return null;
        ms += n * multiplier;
        multiplier *= 60;
    }
    return ms > 0 ? ms : null;
}

function average(numbers) {
    return numbers.length ? (numbers.reduce((a, b) => a + b, 0) / numbers.length).toFixed(1) : '-';
}

function sessionLabel(key) {
    return SESSIONS.find(s => s.key === key)?.label ?? key;
}

function fastestResult(results) {
    let best = null, bestMs = Infinity;
    for (const r of results) {
        const ms = parseTime(r.best_lap_time);
        if (ms !== null && ms < bestMs) { best = r; bestMs = ms; }
    }
    return best;
}

function maxBy(list, key) {
    return list.reduce((best, item) => (best === null || item[key] > best[key] ? item : best), null);
}

// ============================================================================
// 3. LOADING DATA
// ============================================================================

async function loadJson(path) {
    const response = await fetch(`${DATA_URL}/${path}`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${path} not found (${response.status})`);
    return response.json();
}

async function loadSeason() {
    const [championship, index] = await Promise.all([
        loadJson('championship.json'),
        loadJson('races/index.json')
    ]);

    const weekends = await Promise.all(index.map(entry => loadJson(`races/${encodeURIComponent(entry.file)}`)));

    const rounds = weekends.map((weekend, i) => ({
        round: i + 1,
        slug: index[i].file.replace(/\.json$/, ''),
        name: weekend.track_name,
        trackId: weekend.track_id,
        sessions: {
            qualifying: weekend.qualifying ?? [],
            sprint: weekend.sprint ?? [],
            race: weekend.race ?? []
        }
    }));

    return { championship, rounds };
}

// ============================================================================
// 4. STATISTICS
// ============================================================================

function buildStats(championship, rounds) {
    const driverMap = {};

    const ensureDriver = (name, number, team) => {
        if (!driverMap[name]) {
            driverMap[name] = {
                id: name, name, number, team, short: shortCode(name),
                points: 0, qPoints: 0, sPoints: 0, fPoints: 0,
                wins: 0, podiums: 0, poles: 0, fastestLaps: 0, dnfs: 0,
                bestFinish: 99, allFinishes: [], sprintFinishes: [], featureFinishes: [],
                weekendPoints: [], pointsHistory: [], roundDetails: []
            };
        }
        return driverMap[name];
    };

    // Season totals come from championship.json: the standings as the database knows them
    for (const row of championship) {
        ensureDriver(row.driver_name, row.driver_number, row.team_name).points += row.points;
    }
    for (const r of rounds) {
        for (const s of SESSIONS) {
            for (const res of r.sessions[s.key]) ensureDriver(res.driver_name, res.race_number, res.team_name);
        }
    }

    const teamMap = {};
    const ensureTeam = (name) => teamMap[name] ??= {
        id: name, name, color: teamColor(name), code: teamCode(name),
        points: 0, wins: 0, podiums: 0, poles: 0, dnfs: 0,
        weekendPoints: [], pointsHistory: [], rankHistory: []
    };
    Object.values(driverMap).forEach(d => ensureTeam(d.team));

    const runningPoints = {};
    const runningTeamPoints = {};

    for (const r of rounds) {
        const roundDriverPts = {};
        const roundTeamPts = {};
        const q = r.sessions.qualifying, s = r.sessions.sprint, f = r.sessions.race;

        const add = (res, field) => {
            const d = driverMap[res.driver_name];
            d[field] += res.points;
            roundDriverPts[d.id] = (roundDriverPts[d.id] ?? 0) + res.points;
            ensureTeam(res.team_name);
            roundTeamPts[res.team_name] = (roundTeamPts[res.team_name] ?? 0) + res.points;
        };

        q.forEach(res => {
            add(res, 'qPoints');
            if (res.position === 1) { driverMap[res.driver_name].poles++; teamMap[res.team_name].poles++; }
        });

        for (const [results, field, finishes] of [[s, 'sPoints', 'sprintFinishes'], [f, 'fPoints', 'featureFinishes']]) {
            const fastest = fastestResult(results);
            results.forEach(res => {
                const d = driverMap[res.driver_name];
                add(res, field);
                if (isFinished(res)) {
                    d.allFinishes.push(res.position);
                    d[finishes].push(res.position);
                    d.bestFinish = Math.min(d.bestFinish, res.position);
                } else {
                    d.dnfs++;
                    teamMap[res.team_name].dnfs++;
                }
                if (fastest && res === fastest) d.fastestLaps++;
            });
        }

        f.forEach(res => {
            if (!isFinished(res)) return;
            if (res.position === 1) { driverMap[res.driver_name].wins++; teamMap[res.team_name].wins++; }
            if (res.position <= 3) { driverMap[res.driver_name].podiums++; teamMap[res.team_name].podiums++; }
        });

        for (const d of Object.values(driverMap)) {
            const pts = roundDriverPts[d.id] ?? 0;
            runningPoints[d.id] = (runningPoints[d.id] ?? 0) + pts;
            d.weekendPoints.push(pts);
            d.pointsHistory.push(runningPoints[d.id]);
            d.roundDetails.push({
                round: r.round, slug: r.slug, name: r.name,
                q: q.find(x => x.driver_name === d.id),
                s: s.find(x => x.driver_name === d.id),
                f: f.find(x => x.driver_name === d.id),
                totalPts: pts
            });
        }

        for (const t of Object.values(teamMap)) {
            const pts = roundTeamPts[t.name] ?? 0;
            runningTeamPoints[t.name] = (runningTeamPoints[t.name] ?? 0) + pts;
            t.weekendPoints.push(pts);
            t.pointsHistory.push(runningTeamPoints[t.name]);
        }
        Object.values(teamMap)
            .sort((a, b) => runningTeamPoints[b.name] - runningTeamPoints[a.name])
            .forEach((t, i) => t.rankHistory.push(i + 1));
    }

    const drivers = Object.values(driverMap)
        .sort((a, b) => b.points - a.points || b.wins - a.wins || a.bestFinish - b.bestFinish);
    drivers.forEach((d, i) => {
        d.rank = i + 1;
        d.color = teamColor(d.team);
        d.last5Feature = d.roundDetails.slice(-5).map(rd => rd.f);
    });

    for (const t of Object.values(teamMap)) {
        t.drivers = drivers.filter(d => d.team === t.name);
        t.points = t.drivers.reduce((sum, d) => sum + d.points, 0);
    }
    const teams = Object.values(teamMap)
        .filter(t => t.drivers.length > 0)
        .sort((a, b) => b.points - a.points || b.wins - a.wins);
    teams.forEach((t, i) => { t.rank = i + 1; });
    teams.forEach(t => t.drivers.forEach((d, i) => { d.isSecond = i > 0; }));

    return { drivers, driverMap, teams, teamMap };
}

// ============================================================================
// 5. STATE & NAVIGATION
// ============================================================================

let ROUNDS = [];
let STATS = null;
let lastRenderKey = null;

const state = {
    view: 'championship',      // 'championship' | 'weekend' | 'driver' | 'h2h'
    champMode: 'drivers',      // 'drivers' | 'teams'
    chartLimit: 6,             // 6 | 10 | 99
    pinnedSeries: null,        // driver or team id pinned in the chart
    weekendSlug: null,
    sessionTab: 'race',        // 'qualifying' | 'sprint' | 'race'
    driverId: null,
    roundPickerOpen: false,
    driverPickerOpen: false,
    h2hA: null,                // driver ids on the Head to Head page
    h2hB: null,
    h2hPicker: null            // null | 'a' | 'b': which side's picker is open
};

function firstSessionWithResults(round) {
    return ['race', 'sprint', 'qualifying'].find(key => round.sessions[key].length > 0) ?? 'race';
}

function navigate(view, param = null, param2 = null) {
    state.view = view;
    state.roundPickerOpen = false;
    state.driverPickerOpen = false;
    state.h2hPicker = null;

    if (view === 'weekend' && param) {
        state.weekendSlug = param;
        const round = ROUNDS.find(r => r.slug === param);
        if (round) state.sessionTab = firstSessionWithResults(round);
    }
    if (view === 'driver' && param) state.driverId = param;
    if (view === 'h2h') {
        if (param) state.h2hA = param;
        if (param2) state.h2hB = param2;
    }

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function readHash() {
    const [view, param, param2] = location.hash.replace(/^#/, '').split('/');
    if (['championship', 'weekend', 'driver', 'h2h'].includes(view)) {
        navigate(view, param ? decodeURIComponent(param) : null, param2 ? decodeURIComponent(param2) : null);
    } else {
        render();
    }
}

// One click handler for the whole page: buttons carry data-nav or data-action
document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-nav], [data-action]');
    if (!el || !STATS) return;

    if (el.dataset.nav) {
        navigate(el.dataset.nav, el.dataset.param ?? null);
        return;
    }

    const value = el.dataset.value;
    switch (el.dataset.action) {
        case 'champ-mode':
            state.champMode = value;
            state.pinnedSeries = null;
            render();
            break;
        case 'chart-limit':
            state.chartLimit = Number(value);
            state.pinnedSeries = null;
            render();
            break;
        case 'pin-series':
            state.pinnedSeries = state.pinnedSeries === value ? null : value;
            render();
            break;
        case 'session':
            state.sessionTab = value;
            render();
            break;
        case 'step-weekend': {
            const i = ROUNDS.findIndex(r => r.slug === state.weekendSlug);
            navigate('weekend', ROUNDS[(i + Number(value) + ROUNDS.length) % ROUNDS.length].slug);
            break;
        }
        case 'step-driver': {
            const list = STATS.drivers;
            const i = list.findIndex(d => d.id === state.driverId);
            navigate('driver', list[(i + Number(value) + list.length) % list.length].id);
            break;
        }
        case 'toggle-rounds':
            state.roundPickerOpen = !state.roundPickerOpen;
            render();
            break;
        case 'toggle-drivers':
            state.driverPickerOpen = !state.driverPickerOpen;
            render();
            break;
        case 'toggle-h2h':
            state.h2hPicker = state.h2hPicker === value ? null : value;
            render();
            break;
        case 'h2h-pick': {
            // Picking the driver that is already on the other side swaps the two
            const own = el.dataset.side === 'a' ? 'h2hA' : 'h2hB';
            const other = own === 'h2hA' ? 'h2hB' : 'h2hA';
            if (state[other] === value) state[other] = state[own];
            state[own] = value;
            state.h2hPicker = null;
            render();
            break;
        }
        case 'h2h-swap':
            [state.h2hA, state.h2hB] = [state.h2hB, state.h2hA];
            state.h2hPicker = null;
            render();
            break;
    }
});

// Highlight a chart line on hover (desktop). Tapping pins it instead (mobile).
document.addEventListener('mouseover', (event) => {
    if (state.pinnedSeries) return;
    const series = event.target.closest('[data-series]');
    const wrap = series?.closest('.chart-wrap');
    if (!wrap) return;
    wrap.classList.add('has-active');
    wrap.querySelectorAll('.chart-series').forEach(s => s.classList.toggle('is-active-series', s.dataset.series === series.dataset.series));
    const readout = wrap.querySelector('[data-readout]');
    if (readout && series.dataset.label) readout.textContent = series.dataset.label;
});

document.addEventListener('mouseout', (event) => {
    if (state.pinnedSeries) return;
    const series = event.target.closest('[data-series]');
    if (!series || series.contains(event.relatedTarget)) return;
    const wrap = series.closest('.chart-wrap');
    if (!wrap) return;
    wrap.classList.remove('has-active');
    wrap.querySelectorAll('.chart-series').forEach(s => s.classList.remove('is-active-series'));
    const readout = wrap.querySelector('[data-readout]');
    if (readout) readout.textContent = readout.dataset.readout;
});

// Table rows in the timing tower can also be opened with Enter
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const row = event.target.closest?.('.tower-row[data-nav]');
    if (row) navigate(row.dataset.nav, row.dataset.param);
});

function syncNavHighlight() {
    document.querySelectorAll('[data-nav-item]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.navItem === state.view);
    });
}

// ============================================================================
// 6. STEPPER WITH PICKER (rounds on Weekends, drivers on Drivers)
// ============================================================================

// Previous / next buttons, with the current item in the middle opening a picker
function stepper(stepAction, toggleAction, centerHtml, isOpen, label) {
    const chevron = (d) => `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${d}"/></svg>`;
    return `
        <div class="panel p-1.5 flex items-center gap-2">
            <button type="button" data-action="${stepAction}" data-value="-1" class="icon-btn" aria-label="Previous ${label}">${chevron('M15 19l-7-7 7-7')}</button>
            <button type="button" data-action="${toggleAction}" class="picker-toggle" aria-expanded="${isOpen}">
                ${centerHtml}
                <svg class="w-4 h-4 accent shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>
            </button>
            <button type="button" data-action="${stepAction}" data-value="1" class="icon-btn" aria-label="Next ${label}">${chevron('M9 5l7 7-7 7')}</button>
        </div>
    `;
}

function roundStepper(round) {
    const center = `
        <span class="mono text-xs font-bold accent">R${twoDigits(round.round)}/${twoDigits(ROUNDS.length)}</span>
        <span class="f2-name text-lg sm:text-xl truncate">${esc(round.name)}</span>
    `;

    const picker = state.roundPickerOpen ? `
        <div class="panel p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            ${ROUNDS.map(r => {
                const active = r.slug === round.slug;
                const winner = r.sessions.race.find(x => x.position === 1);
                return `
                    <button type="button" data-nav="weekend" data-param="${esc(r.slug)}" class="picker-item ${active ? 'is-active' : ''}">
                        <div class="flex items-center justify-between">
                            <span class="mono text-[10.5px] font-bold ${active ? 'accent' : 'text-[#94A3B8]'}">R${twoDigits(r.round)}</span>
                            <span class="w-10 h-7 ${active ? 'accent' : 'text-[#94A3B8]'}">${trackSvg(r.name, { strokeWidth: 22 })}</span>
                        </div>
                        <div class="f2-name text-[15px] leading-tight mt-1 break-words">${esc(r.name)}</div>
                        <div class="mono text-[10.5px] text-[#A9B6C9]">WIN <strong class="text-[#F1F5F9]">${winner ? esc(shortCode(winner.driver_name)) : '-'}</strong></div>
                    </button>
                `;
            }).join('')}
        </div>
    ` : '';

    return stepper('step-weekend', 'toggle-rounds', center, state.roundPickerOpen, 'round') + picker;
}

function driverStepper(d) {
    const center = `
        <span class="mono text-xs font-bold accent shrink-0">P${d.rank}<span class="hidden sm:inline"> · #${d.number}</span></span>
        ${teamTag(d.team)}
        <span class="f2-name text-lg sm:text-xl truncate">${esc(d.name)}</span>
    `;

    const picker = state.driverPickerOpen ? `
        <div class="panel p-3 grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            ${[...STATS.drivers].sort((a, b) => a.number - b.number).map(drv => {
                const active = drv.id === d.id;
                return `
                    <button type="button" data-nav="driver" data-param="${esc(drv.id)}" class="picker-item flex items-center gap-2.5 ${active ? 'is-active' : ''}">
                        ${teamTag(drv.team)}
                        <div class="min-w-0">
                            <div class="f2-name text-[15px] leading-tight break-words">${esc(drv.name)}</div>
                            <div class="mono text-[10.5px] text-[#A9B6C9] mt-0.5">#${drv.number} · P${drv.rank} · ${drv.points} PTS</div>
                        </div>
                    </button>
                `;
            }).join('')}
        </div>
    ` : '';

    return stepper('step-driver', 'toggle-drivers', center, state.driverPickerOpen, 'driver') + picker;
}

// ============================================================================
// 7. BUILDING BLOCKS
// ============================================================================

function positionBadge(result, { prefix = '' } = {}) {
    const cls = prefix ? 'badge wide' : 'badge';
    if (!result) return `<span class="${cls} bo">-</span>`;
    if (!isFinished(result)) return `<span class="${cls} bx">X</span>`;
    const pos = result.position;
    const kind = pos === 1 ? 'b1' : pos <= 3 ? 'b3' : pos <= 10 ? 'b10' : 'bo';
    return `<span class="${cls} ${kind}">${prefix}${pos}</span>`;
}

function deltaBadge(gain) {
    if (gain === null) return '';
    if (gain > 0) return `<span class="delta up">▲${gain}</span>`;
    if (gain < 0) return `<span class="delta down">▼${-gain}</span>`;
    return `<span class="delta flat">–</span>`;
}

function tyreIcon(compound, size = 21) {
    const tyre = TYRES[compound] ?? { letter: '?', color: '#64748B' };
    return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" class="shrink-0" role="img" aria-label="${esc(compound)}">
            <title>${esc(compound)}</title>
            <circle cx="16" cy="16" r="15" fill="#070C16" stroke="#1E2E4A" stroke-width="2"/>
            <circle cx="16" cy="16" r="10.5" fill="none" stroke="${tyre.color}" stroke-width="3.5"/>
            <text x="16" y="16" dy="0.36em" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700"
                font-size="${tyre.letter.length > 1 ? 10 : 13}" fill="${tyre.color}">${tyre.letter}</text>
        </svg>
    `;
}

function tyreStrategy(stints) {
    if (!stints || !stints.length) return '<span class="text-[#94A3B8]">-</span>';
    let firstLap = 1;
    const compact = stints.length > 3;
    const parts = stints.map((stint, i) => {
        const laps = stint.end_lap - firstLap + 1;
        const title = `${stint.compound} · laps ${firstLap}–${stint.end_lap}`;
        firstLap = stint.end_lap + 1;
        return `
            ${i > 0 ? '<span class="text-[#94A3B8] font-bold text-xs">›</span>' : ''}
            <span class="inline-flex items-center gap-1" title="${esc(title)}">
                ${tyreIcon(stint.compound, compact ? 17 : 21)}
                ${compact ? '' : `<span class="mono text-[11px] font-semibold text-[#CBD5E1]">${laps}</span>`}
            </span>
        `;
    });
    return `<div class="inline-flex items-center gap-1">${parts.join('')}</div>`;
}

// Circuit outline, optionally with a start/finish marker
function trackSvg(trackName, { strokeWidth = 14, className = 'w-full h-full', withStartFinish = false } = {}) {
    const path = trackSvgPath(trackName);
    if (!path) return '';
    const start = /^M\s*(-?[\d.]+)\s+(-?[\d.]+)/.exec(path);
    const marker = withStartFinish && start ? `
        <circle cx="${start[1]}" cy="${start[2]}" r="12" fill="#070C16" stroke="#F1F5F9" stroke-width="4"/>
        <circle cx="${start[1]}" cy="${start[2]}" r="4.5" fill="#38BDF8"/>
    ` : '';
    return `
        <svg viewBox="0 0 500 400" class="${className}" fill="none" aria-hidden="true">
            <path d="${path}" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>
            ${marker}
        </svg>
    `;
}

// Hero background: team colour fading into the panel colour
function heroBackground(color, strong) {
    return `background-color:#0E1624; background-image: linear-gradient(135deg, ${color}${strong ? '40' : '26'} 0%, transparent 70%)`;
}

function emptyPanel(text) {
    return `<div class="panel p-6 text-[#A9B6C9]">${esc(text)}</div>`;
}

// One cell in a divided stats panel; clickable when nav is given
function statCell({ label, value, sub = '', valueClass = '', nav = '', param = '', footer = '' }) {
    const isNumber = typeof value === 'number' || /^[+-]?P?[\d./+-]+$/.test(String(value));
    const size = valueClass || (isNumber ? 'display-xl text-3xl sm:text-4xl' : 'f2-name text-xl sm:text-2xl truncate');
    const tag = nav ? 'button' : 'div';
    const attrs = nav ? `type="button" data-nav="${esc(nav)}" data-param="${esc(param)}"` : '';
    return `
        <${tag} ${attrs} class="w-full text-left p-4 min-h-[100px] flex flex-col justify-between min-w-0 ${nav ? 'cell-link' : ''}">
            <div class="min-w-0">
                <div class="flex items-center justify-between gap-2">
                    <span class="label">${esc(label)}</span>
                    ${nav ? '<span class="mono text-[11px] accent">→</span>' : ''}
                </div>
                <div class="cell-value ${size} mt-1.5 transition-colors">${esc(value)}</div>
            </div>
            ${footer || (sub ? `<div class="mono text-[11px] font-semibold text-[#A9B6C9] truncate mt-2">${esc(sub)}</div>` : '')}
        </${tag}>
    `;
}

// Wrap cells in one panel with hairline dividers: 2 columns on mobile, 4 on desktop
function cellGrid(cells, extraClass = '') {
    return `
        <div class="grid grid-cols-2 lg:grid-cols-4 ${extraClass}">
            ${cells.map((cell, i) => `
                <div class="border-[#1E2E4A] min-w-0 ${i % 2 === 1 ? 'border-l' : ''} ${i >= 2 ? 'border-t lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}">${cell}</div>
            `).join('')}
        </div>
    `;
}

function lastRaceWinner() {
    for (let i = ROUNDS.length - 1; i >= 0; i--) {
        const r = ROUNDS[i];
        const key = r.sessions.race.length ? 'race' : r.sessions.sprint.length ? 'sprint' : null;
        const winner = key && r.sessions[key].find(x => x.position === 1);
        if (winner) return { winner, round: r };
    }
    return null;
}

// ============================================================================
// 8. VIEW: STANDINGS
// ============================================================================

function renderChampionshipView() {
    const isDrivers = state.champMode === 'drivers';
    const { drivers, teams } = STATS;
    const list = isDrivers ? drivers : teams;

    if (!list.length) return emptyPanel('No results yet. As soon as the receiver saves a session, the standings appear here.');

    const maxPts = Math.max(1, list[0].points);

    const header = `
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <h1 class="text-5xl sm:text-6xl">Champion<span class="accent">ship</span></h1>
            <div class="segmented grid-cols-2 w-full sm:w-72">
                <button type="button" data-action="champ-mode" data-value="drivers" class="${isDrivers ? 'is-active' : ''}">Drivers</button>
                <button type="button" data-action="champ-mode" data-value="teams" class="${!isDrivers ? 'is-active' : ''}">Constructors</button>
            </div>
        </div>
    `;

    // The gap to P1 is already in the podium cards, so it is not repeated here
    let cells;
    if (isDrivers) {
        const latest = lastRaceWinner();
        const mostWins = maxBy(drivers, 'wins');
        const mostPoles = maxBy(drivers, 'poles');
        cells = [
            statCell(latest
                ? { label: 'Latest winner', value: latest.winner.driver_name, sub: latest.round.name, nav: 'weekend', param: latest.round.slug }
                : { label: 'Latest winner', value: '-' }),
            statCell(mostWins?.wins
                ? { label: 'Most feature wins', value: mostWins.name, sub: `${mostWins.wins} wins`, nav: 'driver', param: mostWins.id }
                : { label: 'Most feature wins', value: '-' }),
            statCell(mostPoles?.poles
                ? { label: 'Most poles', value: mostPoles.name, sub: `${mostPoles.poles} pole positions`, nav: 'driver', param: mostPoles.id }
                : { label: 'Most poles', value: '-' })
        ];
    } else {
        const mostWins = maxBy(teams, 'wins');
        const mostPodiums = maxBy(teams, 'podiums');
        const mostPoles = maxBy(teams, 'poles');
        cells = [
            statCell({ label: 'Most feature wins', value: mostWins?.wins ? mostWins.name : '-', sub: mostWins?.wins ? `${mostWins.wins} wins` : '' }),
            statCell({ label: 'Most podiums', value: mostPodiums?.podiums ? mostPodiums.name : '-', sub: mostPodiums?.podiums ? `${mostPodiums.podiums} podiums` : '' }),
            statCell({ label: 'Most poles', value: mostPoles?.poles ? mostPoles.name : '-', sub: mostPoles?.poles ? `${mostPoles.poles} pole positions` : '' })
        ];
    }

    // Three cells: two side by side on mobile with the third full width, three in a row from sm
    const cellBorders = ['', 'border-l', 'col-span-2 sm:col-span-1 border-t sm:border-t-0 sm:border-l'];
    const kpis = `
        <div class="panel overflow-hidden grid grid-cols-2 sm:grid-cols-3">
            ${cells.map((cell, i) => `<div class="border-[#1E2E4A] min-w-0 ${cellBorders[i]}">${cell}</div>`).join('')}
        </div>
    `;

    const podium = isDrivers ? renderDriverPodium(drivers.slice(0, 3), maxPts) : renderTeamPodium(teams.slice(0, 3), maxPts);
    const table = isDrivers ? renderDriversTable(drivers, maxPts) : renderTeamsTable(teams, maxPts);

    const calendar = ROUNDS.map(r => {
        const winner = r.sessions.race.find(x => x.position === 1);
        const pole = r.sessions.qualifying.find(x => x.position === 1);
        // One line per round: round, track, name, pole, winner
        return `
            <button type="button" data-nav="weekend" data-param="${esc(r.slug)}"
                class="w-full text-left cell-link px-4 py-2 grid grid-cols-[30px_28px_minmax(0,1fr)_62px_58px] items-center gap-2.5 border-t border-[#1E2E4A] group">
                <span class="mono text-[10.5px] font-bold accent">R${twoDigits(r.round)}</span>
                <span class="w-7 h-5 text-[#94A3B8] group-hover:text-[#38BDF8] transition-colors">${trackSvg(r.name, { strokeWidth: 26 })}</span>
                <span class="f2-name text-[15px] truncate group-hover:text-[#38BDF8] transition-colors">${esc(r.name)}</span>
                <span class="mono text-[10.5px] text-[#A9B6C9]">POLE <strong class="text-[#F1F5F9]">${pole ? esc(shortCode(pole.driver_name)) : '-'}</strong></span>
                <span class="mono text-[10.5px] text-[#A9B6C9] text-right">WIN <strong class="accent">${winner ? esc(shortCode(winner.driver_name)) : '-'}</strong></span>
            </button>
        `;
    }).join('');

    return `
        <div class="space-y-6">
            ${header}
            ${kpis}
            ${podium}

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div class="lg:col-span-7 space-y-2.5">
                    <h2 class="section-heading">${isDrivers ? 'Drivers standings' : 'Constructors standings'}</h2>
                    ${table}
                </div>

                <div class="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
                    ${isDrivers ? renderDriversChart(drivers) : renderTeamsChart(teams)}
                    <div class="panel overflow-hidden">
                        <div class="flex items-center justify-between px-4 pt-4 pb-3">
                            <h2 class="text-lg">Season calendar</h2>
                            <span class="label">${ROUNDS.length} rounds</span>
                        </div>
                        ${calendar || '<p class="px-4 pb-4 text-[#A9B6C9] text-sm">No rounds yet</p>'}
                    </div>
                </div>
            </div>
        </div>
    `;
}

// P1 large on the left, P2 and P3 smaller on the right
function renderDriverPodium(top3, maxPts) {
    const [p1, p2, p3] = top3;
    if (!p1) return '';

    const total = Math.max(1, p1.qPoints + p1.sPoints + p1.fPoints);
    const qPct = Math.round(p1.qPoints / total * 100);
    const sPct = Math.round(p1.sPoints / total * 100);
    const fPct = Math.max(0, 100 - qPct - sPct);

    const leader = `
        <button type="button" data-nav="driver" data-param="${esc(p1.id)}" style="${heroBackground(p1.color, true)}"
            class="lg:col-span-7 text-left panel interactive cut-dual speed-stripes p-5 sm:p-6 flex flex-col justify-between gap-5 overflow-hidden">
            <div class="relative z-10 flex items-start justify-between gap-3">
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 rounded-[2px] bg-[#0090D0] text-white mono text-[10px] font-bold tracking-widest uppercase">P1</span>
                        ${teamTag(p1.team)}
                        <span class="mono text-xs font-bold text-[#CBD5E1]">#${p1.number}</span>
                    </div>
                    <h3 class="f2-name text-3xl sm:text-4xl mt-2.5 truncate">${esc(p1.name)}</h3>
                    <div class="text-xs font-bold uppercase tracking-wider truncate mt-1 text-[#A9B6C9]">${esc(p1.team)}</div>
                </div>
                <div class="text-right shrink-0">
                    <div class="display-xl text-5xl sm:text-6xl">${p1.points}</div>
                    <div class="mono text-[11px] font-bold accent mt-1.5">${p1.wins}W · ${p1.podiums}P · ${p1.poles} POLE</div>
                </div>
            </div>
            <div class="relative z-10 space-y-3">
                <div>
                    <div class="flex justify-between mono text-[10.5px] text-[#A9B6C9] mb-1">
                        <span>Points Q · S · F</span>
                        <span>${p1.qPoints} · ${p1.sPoints} · ${p1.fPoints}</span>
                    </div>
                    <div class="flex h-2 gap-[2px] w-full bg-[#070C16] p-[1px]">
                        <div class="grow-x" style="width:${qPct}%;background:#64748B"></div>
                        <div class="grow-x" style="width:${sPct}%;background:#38BDF8"></div>
                        <div class="grow-x" style="width:${fPct}%;background:#0090D0"></div>
                    </div>
                </div>
                <div class="flex items-center justify-between pt-2.5 border-t border-[#1E2E4A]">
                    <span class="label">Last 5 features</span>
                    <div class="flex items-center gap-1">${p1.last5Feature.map(r => positionBadge(r)).join('')}</div>
                </div>
            </div>
        </button>
    `;

    const runner = (d, i) => d ? `
        <button type="button" data-nav="driver" data-param="${esc(d.id)}" style="${heroBackground(d.color, false)}"
            class="text-left panel interactive p-4 flex flex-col justify-between gap-3">
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <span class="mono text-xs font-bold accent">P${i + 1}</span>
                        ${teamTag(d.team)}
                        <span class="mono text-xs text-[#A9B6C9]">#${d.number}</span>
                    </div>
                    <h3 class="f2-name text-2xl mt-1 truncate">${esc(d.name)}</h3>
                </div>
                <div class="text-right shrink-0">
                    <div class="display-xl text-4xl">${d.points}</div>
                    <div class="mono text-[10.5px] font-bold text-[#A9B6C9] mt-1">-${maxPts - d.points} PTS</div>
                </div>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-[#1E2E4A]">
                <span class="label">Last 5</span>
                <div class="flex items-center gap-1">${d.last5Feature.map(r => positionBadge(r)).join('')}</div>
            </div>
        </button>
    ` : '';

    return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
            ${leader}
            <div class="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
                ${runner(p2, 1)}
                ${runner(p3, 2)}
            </div>
        </div>
    `;
}

function teamDriverLine(t, { full = false } = {}) {
    return t.drivers
        .map(d => `<button type="button" data-nav="driver" data-param="${esc(d.id)}" class="hover:text-[#38BDF8] cursor-pointer">${esc(full ? d.name : d.short)} ${d.points}</button>`)
        .join(' · ');
}

function renderTeamPodium(top3, maxPts) {
    const [t1, t2, t3] = top3;
    if (!t1) return '';

    const [d1] = t1.drivers;
    const d1Pct = d1 ? Math.round(d1.points / Math.max(1, t1.points) * 100) : 0;

    const leader = `
        <div class="lg:col-span-7 panel cut-dual speed-stripes p-5 sm:p-6 flex flex-col justify-between gap-5 overflow-hidden" style="${heroBackground(t1.color, true)}">
            <div class="relative z-10 flex items-start justify-between gap-3">
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 rounded-[2px] bg-[#0090D0] text-white mono text-[10px] font-bold tracking-widest uppercase">P1</span>
                        ${teamTag(t1.name)}
                    </div>
                    <h3 class="f2-name text-3xl sm:text-4xl mt-2.5 truncate">${esc(t1.name)}</h3>
                    <div class="mono text-xs text-[#A9B6C9] mt-1">${t1.wins} wins · ${t1.podiums} podiums · ${t1.poles} poles</div>
                </div>
                <div class="text-right shrink-0">
                    <div class="display-xl text-5xl sm:text-6xl">${t1.points}</div>
                </div>
            </div>
            <div class="relative z-10 space-y-2">
                <div class="mono text-xs font-bold text-[#CBD5E1]">${teamDriverLine(t1, { full: true })}</div>
                <div class="flex h-2 gap-[2px] w-full bg-[#070C16]">
                    <div class="grow-x" style="width:${d1Pct}%;background:${t1.color}"></div>
                    ${t1.drivers.length > 1 ? `<div class="grow-x" style="width:${100 - d1Pct}%;background:${t1.color};opacity:0.35"></div>` : ''}
                </div>
            </div>
        </div>
    `;

    const runner = (t, i) => t ? `
        <div class="panel p-4 flex flex-col justify-between gap-3" style="${heroBackground(t.color, false)}">
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <span class="mono text-xs font-bold accent">P${i + 1}</span>
                        ${teamTag(t.name)}
                    </div>
                    <h3 class="f2-name text-2xl mt-1 truncate">${esc(t.name)}</h3>
                    <div class="mono text-[11px] text-[#A9B6C9] mt-0.5 truncate">${teamDriverLine(t)}</div>
                </div>
                <div class="text-right shrink-0">
                    <div class="display-xl text-4xl">${t.points}</div>
                    <div class="mono text-[10.5px] font-bold text-[#A9B6C9] mt-1">-${maxPts - t.points} PTS</div>
                </div>
            </div>
        </div>
    ` : '';

    return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
            ${leader}
            <div class="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
                ${runner(t2, 1)}
                ${runner(t3, 2)}
            </div>
        </div>
    `;
}

function rankClass(pos) {
    return pos === 1 ? 'accent' : pos <= 3 ? 'text-[#F1F5F9]' : 'text-[#94A3B8]';
}

// Points behind the leader; nothing for P1 itself
function gapText(pos, points, maxPts) {
    return pos === 1 ? '' : `<div class="mono text-[10.5px] text-[#94A3B8] mt-1">-${maxPts - points}</div>`;
}

// Desktop: real table. Mobile: compact cards.
function renderDriversTable(drivers, maxPts) {
    const th = (label, align = 'left') => `<div class="label text-${align}">${label}</div>`;
    const head = `
        <div class="standings-head">
            ${th('Pos')}${th('Driver')}${th('Q', 'right')}${th('S', 'right')}${th('F', 'right')}${th('W', 'right')}${th('Pod', 'right')}${th('Last 5', 'right')}${th('Pts', 'right')}
        </div>
    `;

    const desktopRows = drivers.map((d, i) => {
        const pos = i + 1;
        const pct = Math.max(3, Math.round(d.points / maxPts * 100));
        return `
            <button type="button" data-nav="driver" data-param="${esc(d.id)}"
                class="w-full text-left standings-row interactive row-in" style="--i:${i}">
                <span class="f2-name text-lg tabular ${rankClass(pos)}">${pos}</span>
                <div class="flex items-center gap-3 min-w-0">
                    ${teamTag(d.team)}
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <span class="f2-name row-name text-[16px] truncate transition-colors">${esc(d.name)}</span>
                            <span class="mono text-[10.5px] text-[#94A3B8]">#${d.number}</span>
                        </div>
                        <div class="h-1 max-w-[170px] bg-[#070C16] overflow-hidden mt-1.5">
                            <div class="h-full grow-x" style="width:${pct}%;background:${d.color}"></div>
                        </div>
                    </div>
                </div>
                <div class="mono text-xs text-right text-[#A9B6C9]" title="Qualifying points">${d.qPoints}</div>
                <div class="mono text-xs text-right text-[#A9B6C9]" title="Sprint points">${d.sPoints}</div>
                <div class="mono text-xs text-right text-[#A9B6C9]" title="Feature points">${d.fPoints}</div>
                <div class="mono text-xs text-right ${d.wins ? 'text-[#34D399] font-bold' : 'text-[#A9B6C9]'}" title="Feature wins">${d.wins}</div>
                <div class="mono text-xs text-right text-[#A9B6C9]" title="Podiums">${d.podiums}</div>
                <div class="flex items-center justify-end gap-1" title="Last 5 feature races">${d.last5Feature.map(r => positionBadge(r)).join('')}</div>
                <div class="text-right">
                    <div class="f2-name text-xl tabular leading-none">${d.points}</div>
                    ${gapText(pos, d.points, maxPts)}
                </div>
            </button>
        `;
    }).join('');

    const mobileRows = drivers.map((d, i) => {
        const pos = i + 1;
        const pct = Math.max(3, Math.round(d.points / maxPts * 100));
        return `
            <button type="button" data-nav="driver" data-param="${esc(d.id)}" style="--i:${i}"
                class="w-full text-left cell-link px-3.5 py-3 flex items-center justify-between gap-3 border-t border-[#1E2E4A] first:border-t-0 row-in">
                <div class="flex items-center gap-3 min-w-0 flex-1">
                    <span class="w-6 text-center f2-name text-lg tabular ${rankClass(pos)}">${pos}</span>
                    ${teamTag(d.team)}
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <span class="f2-name text-[16px] truncate">${esc(d.name)}</span>
                            <span class="mono text-[10.5px] text-[#94A3B8]">#${d.number}</span>
                        </div>
                        <div class="mono text-[10.5px] text-[#A9B6C9] mt-0.5">${d.wins}W · ${d.podiums}P</div>
                        <div class="h-1 max-w-[150px] bg-[#070C16] overflow-hidden mt-1.5">
                            <div class="h-full grow-x" style="width:${pct}%;background:${d.color}"></div>
                        </div>
                    </div>
                </div>
                <div class="text-right shrink-0">
                    <div class="f2-name text-2xl tabular leading-none">${d.points}</div>
                    ${gapText(pos, d.points, maxPts)}
                </div>
            </button>
        `;
    }).join('');

    return `
        <div class="hidden md:block panel overflow-hidden">${head}${desktopRows}</div>
        <div class="md:hidden panel overflow-hidden">${mobileRows}</div>
    `;
}

function renderTeamsTable(teams, maxPts) {
    const th = (label, align = 'left') => `<div class="label text-${align}">${label}</div>`;
    const head = `
        <div class="standings-head is-teams">
            ${th('Pos')}${th('Constructor')}${th('Drivers')}${th('W · P', 'center')}${th('Pts', 'right')}
        </div>
    `;

    const shareBar = (t, pct) => {
        const [d1] = t.drivers;
        const d1Share = d1 && t.points > 0 ? Math.round(d1.points / t.points * pct) : Math.round(pct / 2);
        return `
            <div class="h-1.5 max-w-[180px] bg-[#070C16] flex gap-[2px] mt-1.5">
                <div class="h-full grow-x" style="width:${d1Share}%;background:${t.color}"></div>
                ${t.drivers.length > 1 ? `<div class="h-full grow-x" style="width:${Math.max(2, pct - d1Share)}%;background:${t.color};opacity:0.35"></div>` : ''}
            </div>
        `;
    };

    const desktopRows = teams.map((t, i) => {
        const pos = i + 1;
        const pct = Math.max(5, Math.round(t.points / maxPts * 100));
        return `
            <div class="standings-row is-teams row-in" style="--i:${i}">
                <span class="f2-name text-lg tabular ${rankClass(pos)}">${pos}</span>
                <div class="flex items-center gap-3 min-w-0">
                    ${teamTag(t.name)}
                    <div class="min-w-0 flex-1">
                        <div class="f2-name text-[16px] truncate">${esc(t.name)}</div>
                        ${shareBar(t, pct)}
                    </div>
                </div>
                <div class="mono text-xs text-[#A9B6C9] truncate">${teamDriverLine(t)}</div>
                <div class="mono text-xs text-center text-[#A9B6C9]">${t.wins} · ${t.podiums}</div>
                <div class="text-right">
                    <div class="f2-name text-xl tabular leading-none">${t.points}</div>
                    ${gapText(pos, t.points, maxPts)}
                </div>
            </div>
        `;
    }).join('');

    const mobileRows = teams.map((t, i) => {
        const pos = i + 1;
        const pct = Math.max(5, Math.round(t.points / maxPts * 100));
        return `
            <div class="px-3.5 py-3 flex items-center justify-between gap-3 border-t border-[#1E2E4A] first:border-t-0 row-in" style="--i:${i}">
                <div class="flex items-center gap-3 min-w-0 flex-1">
                    <span class="w-6 text-center f2-name text-lg tabular ${rankClass(pos)}">${pos}</span>
                    ${teamTag(t.name)}
                    <div class="min-w-0 flex-1">
                        <div class="f2-name text-[16px] truncate">${esc(t.name)}</div>
                        <div class="mono text-[11px] text-[#A9B6C9] truncate mt-0.5">${teamDriverLine(t)}</div>
                        ${shareBar(t, pct)}
                    </div>
                </div>
                <div class="text-right shrink-0">
                    <div class="f2-name text-2xl tabular leading-none">${t.points}</div>
                    ${gapText(pos, t.points, maxPts)}
                </div>
            </div>
        `;
    }).join('');

    return `
        <div class="hidden md:block panel overflow-hidden">${head}${desktopRows}</div>
        <div class="md:hidden panel overflow-hidden">${mobileRows}</div>
    `;
}

function chartFrame(W, H, padL, padR, padT, padB) {
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const n = ROUNDS.length;
    const getX = (i) => padL + (n > 1 ? i / (n - 1) : 0.5) * plotW;
    const xLabels = ROUNDS.map((r, i) => `<text x="${getX(i)}" y="${H - 8}" text-anchor="middle" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">R${r.round}</text>`).join('');
    return { plotW, plotH, getX, xLabels };
}

// End-of-line labels, nudged so they don't overlap
function spreadLabels(items, minGap, top, bottom) {
    const sorted = [...items].sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i++) {
        sorted[i].y = Math.max(sorted[i].y, sorted[i - 1].y + minGap);
    }
    const overflow = sorted.length ? sorted[sorted.length - 1].y - bottom : 0;
    if (overflow > 0) sorted.forEach(item => { item.y -= overflow; });
    sorted.forEach(item => { item.y = Math.max(item.y, top); });
    return sorted;
}

// A chart line: hover highlights it (desktop), tap pins it (mobile)
function chartSeries({ id, label, color, points, dashed, endX, endY, labelY, code, small, pinned }) {
    return `
        <g class="chart-series cursor-pointer ${pinned ? 'is-active-series' : ''}" data-series="${esc(id)}" data-label="${esc(label)}"
            data-action="pin-series" data-value="${esc(id)}">
            <polyline fill="none" stroke="transparent" stroke-width="14" points="${points}"/>
            <polyline class="chart-line" fill="none" stroke="${color}" stroke-width="2.4" ${dashed ? 'stroke-dasharray="5 4"' : ''} points="${points}"/>
            ${endY !== null ? `<circle cx="${endX}" cy="${endY}" r="3.2" fill="${color}"/>` : ''}
            <text x="${endX + 9}" y="${labelY.toFixed(1)}" fill="${color}" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="${small ? 9.5 : 11}">${esc(code)}</text>
        </g>
    `;
}

function renderDriversChart(drivers) {
    const shown = drivers.slice(0, state.chartLimit);
    const W = 520, H = 270, padL = 34, padR = 52, padT = 14, padB = 24;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const maxPts = Math.max(10, ...shown.flatMap(d => d.pointsHistory)) * 1.08;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const step = Math.max(20, Math.ceil(maxPts / 5 / 10) * 10);
    const small = shown.length > 10;

    const yGrid = [];
    for (let v = 0; v <= maxPts; v += step) {
        yGrid.push(`
            <line x1="${padL}" y1="${getY(v)}" x2="${W - padR}" y2="${getY(v)}" stroke="#1E2E4A" stroke-width="1"/>
            <text x="${padL - 6}" y="${getY(v) + 3}" text-anchor="end" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">${v}</text>
        `);
    }

    const last = ROUNDS.length - 1;
    const labels = spreadLabels(shown.map(d => ({ d, y: getY(d.pointsHistory[last] ?? 0) + 3 })), small ? 8.5 : 11, padT + 4, padT + plotH + 3);
    const pinned = shown.find(d => d.id === state.pinnedSeries);

    const lines = shown.map(d => chartSeries({
        id: d.id,
        label: `${d.name} · ${d.points} PTS`,
        color: d.color,
        points: d.pointsHistory.map((p, i) => `${getX(i).toFixed(1)},${getY(p).toFixed(1)}`).join(' '),
        dashed: d.isSecond,
        endX: getX(last),
        endY: last >= 0 ? getY(d.pointsHistory[last]) : null,
        labelY: labels.find(l => l.d === d).y,
        code: d.short,
        small,
        pinned: pinned === d
    })).join('');

    const readout = pinned ? `${pinned.name} · ${pinned.points} PTS` : `TOP ${shown.length} · R01 → R${twoDigits(ROUNDS.length)}`;

    return `
        <div class="chart-wrap ${pinned ? 'has-active' : ''} panel p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-lg">Points progression</h2>
                <div class="pill-toggle" role="group" aria-label="Drivers in chart">
                    ${CHART_LIMITS.map(([value, text]) => `<button type="button" data-action="chart-limit" data-value="${value}" class="${state.chartLimit === value ? 'is-active' : ''}">${text}</button>`).join('')}
                </div>
            </div>
            <div class="flex items-center justify-between gap-2">
                <span data-readout="${esc(readout)}" class="mono text-[11px] font-bold accent truncate">${esc(readout)}</span>
                ${pinned
                    ? `<button type="button" data-nav="driver" data-param="${esc(pinned.id)}" class="mono text-[11px] font-bold text-[#F1F5F9] hover:text-[#38BDF8] cursor-pointer shrink-0">Profile →</button>`
                    : '<span class="mono text-[10.5px] text-[#94A3B8] shrink-0">Tap a line to pin it</span>'}
            </div>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid.join('')}${xLabels}<g class="chart-reveal">${lines}</g></svg>
        </div>
    `;
}

function renderTeamsChart(teams) {
    const W = 520, H = 270, padL = 34, padR = 52, padT = 14, padB = 24;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const n = Math.max(2, teams.length);
    const getY = (rank) => padT + ((rank - 1) / (n - 1)) * plotH;
    const last = ROUNDS.length - 1;
    const pinned = teams.find(t => t.id === state.pinnedSeries);

    const yGrid = [...new Set([1, Math.ceil(n / 2), n])].map(rank => `
        <line x1="${padL}" y1="${getY(rank)}" x2="${W - padR}" y2="${getY(rank)}" stroke="#1E2E4A" stroke-width="1"/>
        <text x="${padL - 6}" y="${getY(rank) + 3}" text-anchor="end" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">P${rank}</text>
    `).join('');

    const lines = teams.map(t => {
        const endRank = t.rankHistory[last] ?? t.rank;
        return chartSeries({
            id: t.id,
            label: `P${t.rank} · ${t.name}`,
            color: t.color,
            points: t.rankHistory.map((rank, i) => `${getX(i).toFixed(1)},${getY(rank).toFixed(1)}`).join(' '),
            dashed: false,
            endX: getX(last),
            endY: null,
            labelY: getY(endRank) + 3,
            code: t.code,
            small: false,
            pinned: pinned === t
        });
    }).join('');

    const readout = pinned ? `P${pinned.rank} · ${pinned.name}` : `P1 → P${teams.length}`;

    return `
        <div class="chart-wrap ${pinned ? 'has-active' : ''} panel p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-lg">Constructors history</h2>
                <span class="mono text-[10.5px] text-[#94A3B8] shrink-0">${pinned ? '' : 'Tap a line to pin it'}</span>
            </div>
            <span data-readout="${esc(readout)}" class="mono text-[11px] font-bold accent truncate block">${esc(readout)}</span>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid}${xLabels}<g class="chart-reveal">${lines}</g></svg>
        </div>
    `;
}

// ============================================================================
// 9. VIEW: WEEKENDS
// ============================================================================

// Gap to the winner (or pole), or the number of laps down
function intervalText(result, leader, isQuali) {
    if (!isFinished(result)) return `<span class="tag-bad" title="${esc(result.status)}">${esc(statusLabel(result.status))}</span>`;
    if (result === leader) {
        return `<span class="accent font-bold">${esc(isQuali ? result.best_lap_time : result.total_race_time)}</span>`;
    }
    if (isQuali) {
        const gap = (parseTime(result.best_lap_time) ?? 0) - (parseTime(leader.best_lap_time) ?? 0);
        return gap > 0 ? `+${(gap / 1000).toFixed(3)}` : esc(result.best_lap_time);
    }
    const lapsDown = leader.num_laps - result.num_laps;
    if (lapsDown > 0) return `+${lapsDown} ${lapsDown === 1 ? 'lap' : 'laps'}`;
    const gap = (parseTime(result.total_race_time) ?? 0) - (parseTime(leader.total_race_time) ?? 0);
    return gap > 0 ? `+${(gap / 1000).toFixed(3)}` : esc(result.total_race_time);
}

function pointsText(points) {
    return `<span class="f2-name text-base tabular ${points > 0 ? 'accent' : 'text-[#94A3B8]'}">${points > 0 ? `+${points}` : '0'}</span>`;
}

// Desktop: a tight table like the TV timing tower (fixed column widths, so rows line up)
function renderTower(results, ctx) {
    const { isQuali, leader, fastest, gainOf } = ctx;
    const th = (text, align = 'left') => `<div class="label text-${align}">${text}</div>`;

    const head = isQuali
        ? [th('Pos'), th('Driver'), th('#', 'right'), th('Tyres'), th('Lap time', 'right'), th('Gap', 'right'), th('Pts', 'right')]
        : [th('Pos'), th('+/–'), th('Driver'), th('#', 'right'), th('Tyres'), th('Fastest', 'right'), th('Time / gap', 'right'), th('Pts', 'right')];

    const rows = results.map((r, i) => {
        const isFastest = fastest && r === fastest;
        const lap = `<span class="mono text-xs ${isFastest ? 'fastest' : 'text-[#CBD5E1]'}">${esc(r.best_lap_time)}</span>`;
        const name = `
            <div class="flex items-center gap-2.5 min-w-0">
                ${teamTag(r.team_name)}
                <span class="f2-name row-name text-[15px] truncate transition-colors">${esc(r.driver_name)}</span>
            </div>`;
        const cells = isQuali
            ? [
                `<span class="tower-pos ${r.position === 1 ? 'p1' : ''}">${r.position}</span>`,
                name,
                `<span class="mono text-xs text-[#A9B6C9] text-right block">${r.race_number}</span>`,
                tyreStrategy(r.tyre_stints),
                `<div class="text-right">${lap}</div>`,
                `<div class="mono text-xs text-right">${intervalText(r, leader, true)}</div>`,
                `<div class="text-right">${pointsText(r.points)}</div>`
            ]
            : [
                `<span class="tower-pos ${r.position === 1 ? 'p1' : ''}">${r.position}</span>`,
                deltaBadge(gainOf(r)),
                name,
                `<span class="mono text-xs text-[#A9B6C9] text-right block">${r.race_number}</span>`,
                tyreStrategy(r.tyre_stints),
                `<div class="text-right">${lap}</div>`,
                `<div class="mono text-xs text-right">${intervalText(r, leader, false)}</div>`,
                `<div class="text-right">${pointsText(r.points)}</div>`
            ];
        return `<div class="tower-row row-in" style="--i:${i}" data-nav="driver" data-param="${esc(r.driver_name)}" role="link" tabindex="0">${cells.join('')}</div>`;
    }).join('');

    return `
        <div class="tower ${isQuali ? 'is-quali' : ''} panel overflow-hidden">
            <div class="tower-head">${head.join('')}</div>
            ${rows}
        </div>
    `;
}

// Mobile: compact cards
function renderResultCards(results, ctx) {
    const { isQuali, leader, fastest, gainOf } = ctx;
    return results.map((r, i) => {
        const isFastest = fastest && r === fastest;
        return `
            <button type="button" data-nav="driver" data-param="${esc(r.driver_name)}" style="--i:${i}"
                class="w-full text-left panel interactive p-3.5 block row-in">
                <div class="flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="tower-pos ${r.position === 1 ? 'p1' : ''}">${r.position}</span>
                        ${teamTag(r.team_name)}
                        <div class="min-w-0">
                            <div class="flex items-center gap-2">
                                <span class="f2-name text-[15.5px] truncate">${esc(r.driver_name)}</span>
                                ${isQuali ? '' : deltaBadge(gainOf(r))}
                            </div>
                            <div class="mono text-[11px] text-[#A9B6C9]">#${r.race_number} · ${r.num_laps}L</div>
                        </div>
                    </div>
                    <div class="text-right shrink-0">
                        <div class="mono text-xs">${intervalText(r, leader, isQuali)}</div>
                        <div class="mt-0.5">${pointsText(r.points)}</div>
                    </div>
                </div>
                <div class="mt-2.5 pt-2 border-t border-[#1E2E4A] flex items-center justify-between">
                    <div>${tyreStrategy(r.tyre_stints)}</div>
                    <div class="mono text-[11px]"><span class="text-[#94A3B8] mr-1">FL</span><span class="${isFastest ? 'fastest' : 'text-[#CBD5E1]'}">${esc(r.best_lap_time)}</span></div>
                </div>
            </button>
        `;
    }).join('');
}

function renderWeekendView() {
    if (!ROUNDS.length) return emptyPanel('No race weekends yet.');

    const round = ROUNDS.find(r => r.slug === state.weekendSlug) ?? ROUNDS[ROUNDS.length - 1];
    state.weekendSlug = round.slug;
    if (!round.sessions[state.sessionTab].length) state.sessionTab = firstSessionWithResults(round);

    const results = round.sessions[state.sessionTab];
    const isQuali = state.sessionTab === 'qualifying';
    const leader = results.find(r => r.position === 1) ?? results[0];
    const pole = round.sessions.qualifying.find(r => r.position === 1);
    const fastest = fastestResult(results);
    const qualiPos = (name) => round.sessions.qualifying.find(r => r.driver_name === name)?.position;
    const gainOf = (r) => {
        const q = qualiPos(r.driver_name);
        return q ? q - r.position : null;
    };

    let mover = null, maxGain = 0;
    if (!isQuali) {
        for (const r of results) {
            const gain = gainOf(r);
            if (gain !== null && isFinished(r) && gain > maxGain) { maxGain = gain; mover = r; }
        }
    }

    const lapsOf = (key) => round.sessions[key].find(r => r.position === 1)?.num_laps;
    const lapInfo = [['sprint', 'Sprint'], ['race', 'Feature']]
        .filter(([key]) => lapsOf(key))
        .map(([key, label]) => `${label} <span class="mono text-[#F1F5F9]">${lapsOf(key)}L</span>`)
        .join(' · ');

    const driverFooter = (result, text) => `
        <div class="flex items-center gap-2 mt-2 min-w-0">${teamTag(result.team_name)}<span class="mono text-[11px] font-semibold text-[#A9B6C9] truncate min-w-0">${esc(text)}</span></div>`;

    const finishers = results.filter(isFinished).length;
    const highlight = (label, result, value, valueClass, text) => result
        ? statCell({ label, value, valueClass, nav: 'driver', param: result.driver_name, footer: driverFooter(result, text) })
        : statCell({ label, value: '-' });

    const highlights = results.length ? cellGrid([
        highlight(isQuali ? 'Pole position' : 'Winner', leader, leader?.driver_name, 'f2-name text-xl sm:text-2xl truncate', leader?.team_name),
        highlight('Pole time', pole, pole?.best_lap_time, 'mono text-xl sm:text-2xl font-bold accent', pole?.driver_name),
        highlight('Fastest lap', fastest, fastest?.best_lap_time, 'mono text-xl sm:text-2xl fastest', fastest?.driver_name),
        mover
            ? highlight('Biggest mover', mover, `▲ ${maxGain}`, 'display-xl text-3xl text-[#34D399]', mover.driver_name)
            : statCell({ label: 'Classified', value: `${finishers}/${results.length}`, sub: 'Finishers' })
    ], 'border-t border-[#1E2E4A] bg-[#0E1624]') : '';

    // Hero block: chamfered corner, title, session switch, track map and highlights in one
    const hero = `
        <div class="panel cut-dual overflow-hidden">
            <div class="speed-stripes p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <div class="lg:col-span-8 space-y-4">
                    <div>
                        <h1 class="text-4xl sm:text-6xl">${esc(round.name)}</h1>
                        ${lapInfo ? `<p class="text-sm text-[#A9B6C9] mt-1.5">${lapInfo}</p>` : ''}
                    </div>
                    <div class="segmented grid-cols-3 max-w-md">
                        ${SESSIONS.map(s => `
                            <button type="button" data-action="session" data-value="${s.key}" class="${state.sessionTab === s.key ? 'is-active' : ''}"
                                ${round.sessions[s.key].length ? '' : 'disabled title="No classification for this session"'}>${s.label}</button>
                        `).join('')}
                    </div>
                </div>
                <div class="lg:col-span-4 panel-alt p-3.5">
                    <div class="flex items-center justify-between">
                        <span class="label">Track map</span>
                        <span class="inline-flex items-center gap-1.5 mono text-[10.5px] font-bold text-[#CBD5E1]">
                            <span class="w-2 h-2 rounded-full bg-[#38BDF8]"></span>Start / finish
                        </span>
                    </div>
                    <div class="h-32 sm:h-36 flex items-center justify-center accent drop-shadow-[0_0_16px_rgba(0,144,208,0.35)] my-1">
                        ${trackSvg(round.name, { strokeWidth: 11, withStartFinish: true }) || '<span class="label">Map unavailable</span>'}
                    </div>
                </div>
            </div>
            ${highlights}
        </div>
    `;

    const ctx = { isQuali, leader, fastest, gainOf };

    return `
        <div class="space-y-5">
            ${roundStepper(round)}
            ${hero}
            <div class="space-y-2.5">
                <h2 class="section-heading">Classification · ${esc(sessionLabel(state.sessionTab))}</h2>
                ${results.length ? `
                    <div class="hidden md:block">${renderTower(results, ctx)}</div>
                    <div class="md:hidden space-y-2">${renderResultCards(results, ctx)}</div>
                ` : emptyPanel('No classification for this session.')}
            </div>
        </div>
    `;
}

// ============================================================================
// 10. VIEW: DRIVERS
// ============================================================================

function renderDriverView() {
    if (!STATS.drivers.length) return emptyPanel('No drivers yet.');

    const d = STATS.driverMap[state.driverId] ?? STATS.drivers[0];
    state.driverId = d.id;
    const leaderPts = STATS.drivers[0].points;
    const abovePts = d.rank > 1 ? STATS.drivers[d.rank - 2].points : d.points;

    const total = Math.max(1, d.qPoints + d.sPoints + d.fPoints);
    const qPct = Math.round(d.qPoints / total * 100);
    const sPct = Math.round(d.sPoints / total * 100);
    const fPct = Math.max(0, 100 - qPct - sPct);

    const hero = `
        <div class="panel cut-dual speed-stripes p-5 sm:p-6 overflow-hidden" style="${heroBackground(d.color, true)}">
            <div class="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="px-2 py-0.5 rounded-[2px] bg-[#0090D0] text-white mono text-[10px] font-bold tracking-widest uppercase">P${d.rank} overall</span>
                        ${teamTag(d.team)}
                        <span class="mono text-xs font-bold uppercase tracking-[0.12em] text-[#CBD5E1]">${esc(d.team)} · #${d.number}</span>
                    </div>
                    <h1 class="text-4xl sm:text-6xl mt-2">${esc(d.name)}</h1>
                </div>
                <div class="panel-alt px-4 py-3 self-start sm:self-auto">
                    <div class="label">Season points</div>
                    <div class="display-xl text-4xl accent mt-1">${d.points} <span class="mono not-italic text-xs text-[#A9B6C9]">PTS</span></div>
                </div>
            </div>
        </div>
    `;

    // All numbers in one overview
    const primary = [
        ['Gap to leader', d.rank === 1 ? 'Leader' : `-${leaderPts - d.points}`, d.rank === 1 ? 'accent' : ''],
        ['Gap ahead', d.rank === 1 ? '-' : `-${abovePts - d.points}`, ''],
        ['Feature wins', d.wins, d.wins > 0 ? 'text-[#34D399]' : ''],
        ['Podiums', d.podiums, '']
    ].map(([label, value, color]) => statCell({ label, value, valueClass: `display-xl text-3xl sm:text-4xl ${color || 'text-[#F1F5F9]'}` }));

    const secondary = [
        ['Pole positions', d.poles, ''],
        ['Fastest laps', d.fastestLaps, d.fastestLaps > 0 ? 'fastest' : ''],
        ['Best finish', d.bestFinish < 99 ? `P${d.bestFinish}` : '-', ''],
        ['DNFs', d.dnfs, d.dnfs > 0 ? 'text-[#FF5A52]' : ''],
        ['Avg finish', average(d.allFinishes), ''],
        ['Avg sprint', average(d.sprintFinishes), ''],
        ['Avg feature', average(d.featureFinishes), ''],
        ['Weekends scored', d.weekendPoints.filter(p => p > 0).length, '']
    ].map(([label, value, color]) => `
        <div class="px-4 py-3">
            <div class="label">${esc(label)}</div>
            <div class="f2-name text-xl mt-1 tabular ${color || 'text-[#F1F5F9]'}">${esc(value)}</div>
        </div>
    `);

    const statsPanel = `
        <div class="panel overflow-hidden">
            ${cellGrid(primary)}
            ${cellGrid(secondary.slice(0, 4), 'border-t border-[#1E2E4A] bg-[#111B2C]')}
            ${cellGrid(secondary.slice(4), 'border-t border-[#1E2E4A] bg-[#111B2C]')}
            <div class="border-t border-[#1E2E4A] px-4 py-3">
                <div class="flex justify-between gap-3 mono text-[10.5px] text-[#A9B6C9] mb-1.5">
                    <span>Points split · Q ${qPct}% · S ${sPct}% · F ${fPct}%</span>
                    <span>${d.qPoints} / ${d.sPoints} / ${d.fPoints}</span>
                </div>
                <div class="flex h-2 gap-[2px] bg-[#070C16]">
                    <div class="grow-x" style="width:${qPct}%;background:#64748B"></div>
                    <div class="grow-x" style="width:${sPct}%;background:#38BDF8"></div>
                    <div class="grow-x" style="width:${fPct}%;background:#0090D0"></div>
                </div>
            </div>
        </div>
    `;

    // Points per weekend
    const maxWk = Math.max(25, ...d.weekendPoints);
    const barW = 520, barH = 190, padL = 22, padR = 10, padT = 20, padB = 24;
    const slot = (barW - padL - padR) / Math.max(1, d.roundDetails.length);
    const bars = d.roundDetails.map((rd, i) => {
        const h = Math.max(4, rd.totalPts / maxWk * (barH - padT - padB));
        const w = Math.min(56, slot - 10);
        const x = padL + i * slot + (slot - w) / 2;
        const y = barH - padB - h;
        return `
            <g class="cursor-pointer" data-nav="weekend" data-param="${esc(rd.slug)}">
                <title>${esc(rd.name)}: ${rd.totalPts} points</title>
                <rect x="${x}" y="${padT}" width="${w}" height="${barH - padT - padB}" fill="#142035"/>
                <rect class="grow-y" style="--i:${i}" x="${x}" y="${y}" width="${w}" height="${h}" fill="${d.color}"/>
                <text x="${x + w / 2}" y="${y - 5}" text-anchor="middle" fill="#F1F5F9" font-family="JetBrains Mono, monospace" font-weight="700" font-size="9">${rd.totalPts}</text>
                <text x="${x + w / 2}" y="${barH - 7}" text-anchor="middle" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">R${rd.round}</text>
            </g>
        `;
    }).join('');

    // Teammate duel
    const teammate = STATS.drivers.find(x => x.team === d.team && x.id !== d.id);
    let duel = `<p class="text-sm text-[#A9B6C9]">No teammate found in ${esc(d.team)}.</p>`;
    if (teammate) {
        const count = (key) => {
            let win = 0, loss = 0;
            for (const r of ROUNDS) {
                const a = r.sessions[key].find(x => x.driver_name === d.id);
                const b = r.sessions[key].find(x => x.driver_name === teammate.id);
                if (a && b) a.position < b.position ? win++ : loss++;
            }
            return [win, loss];
        };
        const bar = (label, [left, right]) => {
            const pct = Math.round(left / Math.max(1, left + right) * 100);
            return `
                <div class="space-y-1">
                    <div class="flex justify-between mono text-xs font-bold">
                        <span class="accent">${left}</span>
                        <span class="label">${label}</span>
                        <span class="text-[#A9B6C9]">${right}</span>
                    </div>
                    <div class="flex h-2 w-full bg-[#070C16] gap-[2px]">
                        <div class="grow-x" style="width:${pct}%;background:${d.color}"></div>
                        <div class="grow-x" style="width:${100 - pct}%;background:#334155"></div>
                    </div>
                </div>
            `;
        };
        duel = `
            <div class="flex justify-between f2-name text-sm">
                <span class="accent">${esc(d.short)}</span>
                <span class="text-[#A9B6C9]">${esc(teammate.short)}</span>
            </div>
            ${bar('Qualifying', count('qualifying'))}
            ${bar('Sprint', count('sprint'))}
            ${bar('Feature', count('race'))}
            ${bar('Points', [d.points, teammate.points])}
        `;
    }

    const seasonLog = d.roundDetails.map(rd => `
        <button type="button" data-nav="weekend" data-param="${esc(rd.slug)}"
            class="w-full text-left panel interactive p-3 flex items-center justify-between gap-3 group">
            <div class="flex items-center gap-3 min-w-0">
                <span class="mono text-xs font-bold accent">R${twoDigits(rd.round)}</span>
                <span class="f2-name text-[16px] group-hover:text-[#38BDF8] truncate">${esc(rd.name)}</span>
            </div>
            <div class="flex items-center gap-2 sm:gap-3 shrink-0">
                <div class="flex items-center gap-1" title="Qualifying / Sprint / Feature">
                    ${positionBadge(rd.q, { prefix: 'P' })}${positionBadge(rd.s, { prefix: 'P' })}${positionBadge(rd.f, { prefix: 'P' })}
                </div>
                <span class="f2-name text-lg w-11 text-right tabular ${rd.totalPts > 0 ? 'accent' : 'text-[#94A3B8]'}">+${rd.totalPts}</span>
            </div>
        </button>
    `).join('');

    return `
        <div class="space-y-5">
            ${driverStepper(d)}
            ${hero}
            ${statsPanel}

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div class="lg:col-span-7 panel p-4 sm:p-5 space-y-3">
                    <div class="flex items-center justify-between">
                        <h2 class="text-lg">Points per weekend</h2>
                        <span class="label">Tap a bar</span>
                    </div>
                    <svg viewBox="0 0 ${barW} ${barH}" class="w-full h-auto select-none">${bars}</svg>
                </div>
                <div class="lg:col-span-5 panel p-4 sm:p-5 space-y-3.5">
                    <div class="flex items-center justify-between gap-2">
                        <h2 class="text-lg">Teammate duel</h2>
                        ${teammate ? `<button type="button" data-nav="driver" data-param="${esc(teammate.id)}" class="mono text-xs font-bold accent hover:underline cursor-pointer">${esc(d.short)} vs ${esc(teammate.short)} →</button>` : ''}
                    </div>
                    <div class="space-y-3">${duel}</div>
                </div>
            </div>

            <div class="space-y-2.5">
                <h2 class="section-heading">Season results (Q · S · F)</h2>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${seasonLog}</div>
            </div>
        </div>
    `;
}

// ============================================================================
// 11. VIEW: HEAD TO HEAD
// ============================================================================

const H2H_SESSIONS = [['q', 'Qualifying'], ['s', 'Sprint'], ['f', 'Feature']];

// Who won a session duel: 'a', 'b' or null.
// A classified finish beats a DNF; no winner when one of them didn't take part or both retired.
function duelWinner(a, b) {
    if (!a || !b) return null;
    const aFinished = isFinished(a), bFinished = isFinished(b);
    if (aFinished !== bFinished) return aFinished ? 'a' : 'b';
    if (!aFinished) return null;
    return a.position < b.position ? 'a' : 'b';
}

function h2hSelector(a, b, colorA, colorB) {
    const chevron = (open) => `<svg class="w-4 h-4 accent shrink-0 transition-transform ${open ? 'rotate-180' : ''}" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>`;
    const sideButton = (side, d, color) => {
        const open = state.h2hPicker === side;
        return `
            <button type="button" data-action="toggle-h2h" data-value="${side}" class="picker-toggle" aria-expanded="${open}"
                aria-label="Choose driver ${side === 'a' ? 'one' : 'two'}" style="box-shadow: inset 0 -3px 0 ${color}">
                ${teamTag(d.team)}
                <span class="f2-name text-base sm:text-xl truncate">${esc(d.name)}</span>
                ${chevron(open)}
            </button>
        `;
    };

    const side = state.h2hPicker;
    const current = side === 'a' ? a : b;
    const other = side === 'a' ? b : a;
    const picker = side ? `
        <div class="panel p-3 space-y-2.5">
            <div class="label">Choose driver ${side === 'a' ? 'one' : 'two'}</div>
            <div class="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                ${[...STATS.drivers].sort((x, y) => x.number - y.number).map(drv => `
                    <button type="button" data-action="h2h-pick" data-side="${side}" data-value="${esc(drv.id)}"
                        class="picker-item flex items-center gap-2.5 ${drv.id === current.id ? 'is-active' : ''}">
                        ${teamTag(drv.team)}
                        <div class="min-w-0">
                            <div class="f2-name text-[15px] leading-tight break-words">${esc(drv.name)}</div>
                            <div class="mono text-[10.5px] text-[#A9B6C9] mt-0.5">#${drv.number} · P${drv.rank} · ${drv.points} PTS${drv.id === other.id ? ' · <span class="accent">swap</span>' : ''}</div>
                        </div>
                    </button>
                `).join('')}
            </div>
        </div>
    ` : '';

    return `
        <div class="panel p-1.5 flex items-center gap-2">
            ${sideButton('a', a, colorA)}
            <button type="button" data-action="h2h-swap" class="icon-btn" aria-label="Swap drivers">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4"/></svg>
            </button>
            ${sideButton('b', b, colorB)}
        </div>
        ${picker}
    `;
}

// One comparison line: value A · label · value B, the better value in its driver's colour, optional share bar
function h2hRow(label, va, vb, colorA, colorB, { lowerBetter = false, bar = true, show = (v) => v } = {}) {
    const comparable = va !== null && vb !== null && va !== vb;
    const better = !comparable ? null : (va < vb) === lowerBetter ? 'a' : 'b';
    const value = (v, side, color) => `<span class="f2-name text-lg tabular" style="color:${better === side ? color : '#94A3B8'}">${esc(v === null ? '-' : show(v))}</span>`;
    const total = (va ?? 0) + (vb ?? 0);
    const pct = total > 0 ? Math.round((va ?? 0) / total * 100) : 50;
    return `
        <div class="space-y-1">
            <div class="flex items-center justify-between gap-3">
                ${value(va, 'a', colorA)}
                <span class="label text-center">${esc(label)}</span>
                ${value(vb, 'b', colorB)}
            </div>
            ${bar ? `
                <div class="flex h-2 w-full bg-[#070C16] gap-[2px]">
                    <div class="grow-x" style="width:${pct}%;background:${total > 0 ? colorA : '#334155'}"></div>
                    <div class="grow-x" style="width:${100 - pct}%;background:${total > 0 ? colorB : '#334155'}"></div>
                </div>
            ` : ''}
        </div>
    `;
}

function renderH2hChart(a, b, colorA, colorB) {
    const W = 520, H = 220, padL = 34, padR = 44, padT = 14, padB = 24;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const maxPts = Math.max(10, ...a.pointsHistory, ...b.pointsHistory) * 1.08;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const step = Math.max(20, Math.ceil(maxPts / 5 / 10) * 10);

    const yGrid = [];
    for (let v = 0; v <= maxPts; v += step) {
        yGrid.push(`
            <line x1="${padL}" y1="${getY(v)}" x2="${W - padR}" y2="${getY(v)}" stroke="#1E2E4A" stroke-width="1"/>
            <text x="${padL - 6}" y="${getY(v) + 3}" text-anchor="end" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">${v}</text>
        `);
    }

    const last = ROUNDS.length - 1;
    const labels = spreadLabels([a, b].map(d => ({ d, y: getY(d.pointsHistory[last] ?? 0) + 3 })), 11, padT + 4, padT + plotH + 3);
    const line = (d, color, dashed) => `
        <polyline fill="none" stroke="${color}" stroke-width="2.6" ${dashed ? 'stroke-dasharray="5 4"' : ''}
            points="${d.pointsHistory.map((p, i) => `${getX(i).toFixed(1)},${getY(p).toFixed(1)}`).join(' ')}"/>
        <circle cx="${getX(last)}" cy="${getY(d.pointsHistory[last] ?? 0)}" r="3.2" fill="${color}"/>
        <text x="${getX(last) + 9}" y="${labels.find(l => l.d === d).y.toFixed(1)}" fill="${color}" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="11">${esc(d.short)}</text>
    `;

    const gap = (a.pointsHistory[last] ?? 0) - (b.pointsHistory[last] ?? 0);
    const leader = gap >= 0 ? a : b;

    return `
        <div class="panel p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-lg">Points progression</h2>
                <span class="mono text-[11px] font-bold accent">${gap === 0 ? 'Level on points' : `${esc(leader.short)} +${Math.abs(gap)} PTS`}</span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid.join('')}${xLabels}<g class="chart-reveal">${line(a, colorA, false)}${line(b, colorB, a.team === b.team)}</g></svg>
        </div>
    `;
}

function renderHeadToHeadView() {
    if (STATS.drivers.length < 2) return emptyPanel('At least two drivers are needed for a head to head.');

    const a = STATS.driverMap[state.h2hA] ?? STATS.drivers[0];
    let b = STATS.driverMap[state.h2hB] ?? STATS.drivers.find(d => d !== a);
    if (b === a) b = STATS.drivers.find(d => d !== a);
    state.h2hA = a.id;
    state.h2hB = b.id;

    // Teammates share a colour: give driver two the accent colour instead
    const colorA = a.color;
    const colorB = a.color === b.color ? '#38BDF8' : b.color;
    const colorOf = (winner) => winner === 'a' ? colorA : winner === 'b' ? colorB : null;

    // Per weekend: both results per session and who won each duel
    const duels = { q: [0, 0], s: [0, 0], f: [0, 0] };
    let weekendsAhead = [0, 0];
    const weekends = ROUNDS.map((round, i) => {
        const ra = a.roundDetails[i], rb = b.roundDetails[i];
        const sessions = H2H_SESSIONS.map(([key]) => {
            const winner = duelWinner(ra[key], rb[key]);
            if (winner) duels[key][winner === 'a' ? 0 : 1]++;
            return { key, resA: ra[key], resB: rb[key], winner };
        });
        const raced = H2H_SESSIONS.some(([key]) => ra[key] || rb[key]);
        const ptsWinner = !raced || ra.totalPts === rb.totalPts ? null : ra.totalPts > rb.totalPts ? 'a' : 'b';
        if (ptsWinner) weekendsAhead[ptsWinner === 'a' ? 0 : 1]++;
        return { round, sessions, ptsA: ra.totalPts, ptsB: rb.totalPts, ptsWinner };
    });

    const totalA = duels.q[0] + duels.s[0] + duels.f[0];
    const totalB = duels.q[1] + duels.s[1] + duels.f[1];

    const heroSide = (d, color, right) => `
        <div class="min-w-0 ${right ? 'text-right' : ''}">
            <div class="flex items-center gap-2 ${right ? 'justify-end' : ''}">
                ${right ? '' : teamTag(d.team)}
                <span class="mono text-[11px] font-bold text-[#CBD5E1]">P${d.rank} · #${d.number}</span>
                ${right ? teamTag(d.team) : ''}
            </div>
            <button type="button" data-nav="driver" data-param="${esc(d.id)}" class="block w-full cursor-pointer ${right ? 'text-right' : 'text-left'}">
                <h1 class="text-2xl sm:text-5xl mt-1.5 truncate hover:text-[#38BDF8] transition-colors">${esc(d.name)}</h1>
            </button>
            <div class="display-xl text-2xl sm:text-3xl mt-1" style="color:${color}">${d.points} <span class="mono not-italic text-xs text-[#A9B6C9]">PTS</span></div>
        </div>
    `;

    const hero = `
        <div class="panel cut-dual speed-stripes p-5 sm:p-6 overflow-hidden"
            style="background-color:#0E1624; background-image: linear-gradient(90deg, ${colorA}40 0%, transparent 42%, transparent 58%, ${colorB}40 100%)">
            <div class="relative z-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
                ${heroSide(a, colorA, false)}
                <div class="text-center">
                    <div class="label">Session duels</div>
                    <div class="display-xl text-4xl sm:text-6xl mt-1 tabular">
                        <span style="color:${totalA >= totalB ? colorA : '#94A3B8'}">${totalA}</span><span class="text-[#475569] mx-1">–</span><span style="color:${totalB >= totalA ? colorB : '#94A3B8'}">${totalB}</span>
                    </div>
                </div>
                ${heroSide(b, colorB, true)}
            </div>
        </div>
    `;

    const duelPanel = `
        <div class="panel p-4 sm:p-5 space-y-3.5">
            <h2 class="text-lg">Duels</h2>
            ${h2hRow('Qualifying', duels.q[0], duels.q[1], colorA, colorB)}
            ${h2hRow('Sprint', duels.s[0], duels.s[1], colorA, colorB)}
            ${h2hRow('Feature', duels.f[0], duels.f[1], colorA, colorB)}
            ${h2hRow('Weekends ahead', weekendsAhead[0], weekendsAhead[1], colorA, colorB)}
        </div>
    `;

    const avg = (list) => list.length ? Number(average(list)) : null;
    const best = (d) => d.bestFinish < 99 ? d.bestFinish : null;
    const statsPanel = `
        <div class="panel p-4 sm:p-5 space-y-3.5">
            <h2 class="text-lg">Season stats</h2>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3.5">
                ${h2hRow('Points', a.points, b.points, colorA, colorB)}
                ${h2hRow('Feature wins', a.wins, b.wins, colorA, colorB)}
                ${h2hRow('Podiums', a.podiums, b.podiums, colorA, colorB)}
                ${h2hRow('Pole positions', a.poles, b.poles, colorA, colorB)}
                ${h2hRow('Fastest laps', a.fastestLaps, b.fastestLaps, colorA, colorB)}
                ${h2hRow('DNFs', a.dnfs, b.dnfs, colorA, colorB, { lowerBetter: true })}
                ${h2hRow('Best finish', best(a), best(b), colorA, colorB, { lowerBetter: true, bar: false, show: v => `P${v}` })}
                ${h2hRow('Avg finish', avg(a.allFinishes), avg(b.allFinishes), colorA, colorB, { lowerBetter: true, bar: false, show: v => v.toFixed(1) })}
            </div>
        </div>
    `;

    // Weekend table: left badge is driver one, right badge is driver two; the duel winner's colour fills the cell
    const sessionCell = ({ resA, resB, winner }) => {
        const color = colorOf(winner);
        return `
            <div class="flex items-center justify-center gap-1.5 py-1.5 rounded-[2px]"
                style="${color ? `background:${color}1F; box-shadow: inset 0 -2px 0 ${color}` : ''}">
                ${positionBadge(resA, { prefix: 'P' })}${positionBadge(resB, { prefix: 'P' })}
            </div>
        `;
    };
    const pointsCell = (w) => `
        <div class="text-right mono text-sm font-bold tabular">
            <span style="color:${w.ptsWinner === 'a' ? colorA : '#94A3B8'}">+${w.ptsA}</span>
            <span class="text-[#475569]">·</span>
            <span style="color:${w.ptsWinner === 'b' ? colorB : '#94A3B8'}">+${w.ptsB}</span>
        </div>
    `;
    const score = ([left, right]) => `
        <div class="text-center mono text-sm font-bold tabular">
            <span style="color:${left > right ? colorA : '#94A3B8'}">${left}</span><span class="text-[#475569]"> – </span><span style="color:${right > left ? colorB : '#94A3B8'}">${right}</span>
        </div>
    `;

    const sumA = weekends.reduce((s, w) => s + w.ptsA, 0);
    const sumB = weekends.reduce((s, w) => s + w.ptsB, 0);
    const cols = 'grid-template-columns: 56px minmax(0,1fr) repeat(3, 112px) 112px';

    const tableRows = weekends.map((w, i) => `
        <div class="grid items-center gap-3 px-4 py-2 border-b border-[#1E2E4A] hover:bg-[#16243B] cursor-pointer row-in ${i % 2 ? 'bg-[#0B1322]' : ''}"
            style="${cols}; --i:${i}" data-nav="weekend" data-param="${esc(w.round.slug)}">
            <span class="mono text-xs font-bold accent">R${twoDigits(w.round.round)}</span>
            <span class="f2-name text-[15px] truncate">${esc(w.round.name)}</span>
            ${w.sessions.map(sessionCell).join('')}
            ${pointsCell(w)}
        </div>
    `).join('');

    const table = `
        <div class="hidden md:block panel overflow-hidden">
            <div class="grid items-center gap-3 px-4 py-2.5 border-b border-[#1E2E4A] bg-[#111B2C]" style="${cols}">
                <span class="label">Rnd</span>
                <span class="label">Weekend</span>
                ${H2H_SESSIONS.map(([, label]) => `<span class="label text-center">${label}</span>`).join('')}
                <span class="label text-right">Points</span>
            </div>
            ${tableRows}
            <div class="grid items-center gap-3 px-4 py-2.5 bg-[#111B2C]" style="${cols}">
                <span></span>
                <span class="label">Season</span>
                ${score(duels.q)}${score(duels.s)}${score(duels.f)}
                ${pointsCell({ ptsA: sumA, ptsB: sumB, ptsWinner: sumA === sumB ? null : sumA > sumB ? 'a' : 'b' })}
            </div>
        </div>
    `;

    const cards = weekends.map((w, i) => `
        <button type="button" data-nav="weekend" data-param="${esc(w.round.slug)}" style="--i:${i}"
            class="w-full text-left panel interactive p-3 block row-in">
            <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 min-w-0">
                    <span class="mono text-xs font-bold accent">R${twoDigits(w.round.round)}</span>
                    <span class="f2-name text-[16px] truncate">${esc(w.round.name)}</span>
                </div>
                ${pointsCell(w)}
            </div>
            <div class="grid grid-cols-3 gap-2 mt-2.5">
                ${w.sessions.map((s, j) => `
                    <div>
                        <div class="label text-center mb-1">${H2H_SESSIONS[j][1]}</div>
                        ${sessionCell(s)}
                    </div>
                `).join('')}
            </div>
        </button>
    `).join('');

    const legend = `
        <div class="flex items-center gap-3 mono text-[11px] font-bold">
            <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 inline-block" style="background:${colorA}"></span>${esc(a.short)} left</span>
            <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 inline-block" style="background:${colorB}"></span>${esc(b.short)} right</span>
        </div>
    `;

    return `
        <div class="space-y-5">
            ${h2hSelector(a, b, colorA, colorB)}
            ${hero}

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div class="lg:col-span-5">${duelPanel}</div>
                <div class="lg:col-span-7">${renderH2hChart(a, b, colorA, colorB)}</div>
            </div>

            ${statsPanel}

            <div class="space-y-2.5">
                <div class="flex items-center justify-between gap-3 flex-wrap">
                    <h2 class="section-heading">Weekend by weekend</h2>
                    ${legend}
                </div>
                ${ROUNDS.length ? table : emptyPanel('No race weekends yet.')}
                <div class="md:hidden space-y-2">${cards}</div>
            </div>
        </div>
    `;
}

// ============================================================================
// 12. RENDER & START
// ============================================================================

function render() {
    const viewport = document.getElementById('appViewport');
    if (!viewport || !STATS) return;

    syncNavHighlight();
    if (state.view === 'weekend') viewport.innerHTML = renderWeekendView();
    else if (state.view === 'driver') viewport.innerHTML = renderDriverView();
    else if (state.view === 'h2h') viewport.innerHTML = renderHeadToHeadView();
    else viewport.innerHTML = renderChampionshipView();

    // Animations only when the content really changes, not when pinning a chart line or opening a picker
    const renderKey = [state.view, state.champMode, state.chartLimit, state.weekendSlug, state.sessionTab, state.driverId, state.h2hA, state.h2hB].join('|');
    viewport.classList.toggle('animate', renderKey !== lastRenderKey);
    lastRenderKey = renderKey;

    // Shareable link, e.g. #weekend/melbourne
    // Head to Head carries both drivers, e.g. #h2h/Borninkhof/Sebastiaan
    const hashParams = state.view === 'weekend' ? [state.weekendSlug]
        : state.view === 'driver' ? [state.driverId]
        : state.view === 'h2h' ? [state.h2hA, state.h2hB]
        : [];
    const hashTail = hashParams.filter(Boolean).map(p => '/' + encodeURIComponent(p)).join('');
    history.replaceState(null, '', `#${state.view}${hashTail}`);
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const { championship, rounds } = await loadSeason();
        ROUNDS = rounds;
        STATS = buildStats(championship, rounds);

        const latest = ROUNDS[ROUNDS.length - 1];
        state.weekendSlug = latest?.slug ?? null;
        state.driverId = STATS.drivers[0]?.id ?? null;
        state.h2hA = STATS.drivers[0]?.id ?? null;
        state.h2hB = STATS.drivers[1]?.id ?? null;

        if (latest) {
            document.getElementById('headerRound').textContent = `R${twoDigits(latest.round)} ${latest.name}`;
            document.getElementById('headerLatest').dataset.param = latest.slug;
        }

        readHash();
        window.addEventListener('hashchange', readHash);
    } catch (error) {
        console.error(error);
        document.getElementById('appViewport').innerHTML = `
            <div class="panel p-6 space-y-2">
                <h2 class="text-2xl text-[#FF5A52]">Could not load the data</h2>
                <p class="text-sm text-[#A9B6C9]">${esc(error.message)}</p>
                <p class="text-sm text-[#A9B6C9]">Are the files in <span class="mono">json/</span>? The receiver writes them after every saved session.</p>
            </div>
        `;
    }
});
