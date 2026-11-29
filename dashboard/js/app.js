// FormulaRosa dashboard
// Leest de JSON die de receiver maakt (json/championship.json en json/races/*.json)
// en tekent drie weergaves: Standen, Weekenden en Coureurs.

// ============================================================================
// 1. INSTELLINGEN
// ============================================================================

const DATA_URL = './json';

// Hoofdkleur per team (uit GoData). Pas een kleur hier aan en de hele site volgt.
const TEAM_COLORS = {
    'PREMA Racing': '#E10600',
    'Invicta Racing': '#FFD100',
    'Van Amersfoort Racing': '#FF6A00',
    'MP Motorsport': '#FDBA74',
    'Trident': '#2563EB',
    'DAMS Lucas Oil': '#38BDF8',
    'ART Grand Prix': '#E5E7EB',
    'Hitech Pulse-Eight': '#9CA3AF',
    'Rodin Motorsport': '#2DD4BF',
    'Campos Racing': '#C0502E',
    'AIX Racing': '#22C55E'
};

// Bandkleur en letter zoals in de game (uit GoData). Namen komen uit ResultParser.ts.
const TYRES = {
    'Super Soft': { letter: 'SS', color: '#FF4FB4' },
    'Soft': { letter: 'S', color: '#E10600' },
    'Medium': { letter: 'M', color: '#FFD100' },
    'Hard': { letter: 'H', color: '#F5F5F5' },
    'Intermediate': { letter: 'I', color: '#22C55E' },
    'Wet': { letter: 'W', color: '#3B82F6' }
};

// Sessies in de JSON. "race" heet in F2 de Feature race.
const SESSIONS = [
    { key: 'qualifying', label: 'Qualifying' },
    { key: 'sprint', label: 'Sprint' },
    { key: 'race', label: 'Feature' }
];

// ============================================================================
// 2. HULPFUNCTIES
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
    return TEAM_COLORS[teamName] ?? '#0090D0';
}

// "STANĚK" → "STA"
function shortCode(name) {
    return String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || '---';
}

function isFinished(result) {
    return String(result?.status).toLowerCase() === 'finished';
}

// "1:37.562" of "1:02:03.456" → milliseconden, null bij "-" of ongeldig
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

// Snelste geldige ronde in een sessie
function fastestResult(results) {
    let best = null, bestMs = Infinity;
    for (const r of results) {
        const ms = parseTime(r.best_lap_time);
        if (ms !== null && ms < bestMs) { best = r; bestMs = ms; }
    }
    return best;
}

// ============================================================================
// 3. DATA LADEN
// ============================================================================

async function loadJson(path) {
    const response = await fetch(`${DATA_URL}/${path}`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${path} niet gevonden (${response.status})`);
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
// 4. STATISTIEKEN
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

    // Totaalpunten komen uit championship.json, dat is de stand zoals de database hem kent
    for (const row of championship) {
        const d = ensureDriver(row.driver_name, row.driver_number, row.team_name);
        d.points += row.points;
    }
    for (const r of rounds) {
        for (const s of SESSIONS) {
            for (const res of r.sessions[s.key]) ensureDriver(res.driver_name, res.race_number, res.team_name);
        }
    }

    const teamMap = {};
    const ensureTeam = (name) => teamMap[name] ??= {
        id: name, name, color: teamColor(name),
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

    // Teampunten = punten van de coureurs in hun huidige team
    for (const t of Object.values(teamMap)) {
        t.drivers = drivers.filter(d => d.team === t.name);
        t.points = t.drivers.reduce((sum, d) => sum + d.points, 0);
    }
    const teams = Object.values(teamMap)
        .filter(t => t.drivers.length > 0)
        .sort((a, b) => b.points - a.points || b.wins - a.wins);
    teams.forEach((t, i) => { t.rank = i + 1; });

    // Tweede coureur van een team krijgt een stippellijn in de grafiek
    teams.forEach(t => t.drivers.forEach((d, i) => { d.isSecond = i > 0; }));

    return { drivers, driverMap, teams, teamMap };
}

// ============================================================================
// 5. STATE EN NAVIGATIE
// ============================================================================

let ROUNDS = [];
let STATS = null;

const state = {
    view: 'championship',      // 'championship' | 'weekend' | 'driver'
    champMode: 'drivers',      // 'drivers' | 'teams'
    weekendSlug: null,
    sessionTab: 'race',        // 'qualifying' | 'sprint' | 'race'
    driverId: null,
    roundPickerOpen: false,
    driverPickerOpen: false
};

function firstSessionWithResults(round) {
    return ['race', 'sprint', 'qualifying'].find(key => round.sessions[key].length > 0) ?? 'race';
}

function navigate(view, param = null) {
    state.view = view;
    state.roundPickerOpen = false;
    state.driverPickerOpen = false;

    if (view === 'weekend' && param) {
        state.weekendSlug = param;
        const round = ROUNDS.find(r => r.slug === param);
        if (round) state.sessionTab = firstSessionWithResults(round);
    }
    if (view === 'driver' && param) {
        state.driverId = param;
    }

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function readHash() {
    const [view, param] = location.hash.replace(/^#/, '').split('/');
    if (['championship', 'weekend', 'driver'].includes(view)) {
        navigate(view, param ? decodeURIComponent(param) : null);
    } else {
        render();
    }
}

function stepWeekend(delta) {
    const i = ROUNDS.findIndex(r => r.slug === state.weekendSlug);
    navigate('weekend', ROUNDS[(i + delta + ROUNDS.length) % ROUNDS.length].slug);
}

function stepDriver(delta) {
    const list = STATS.drivers;
    const i = list.findIndex(d => d.id === state.driverId);
    navigate('driver', list[(i + delta + list.length) % list.length].id);
}

// Eén klik-handler voor de hele pagina: knoppen hebben data-nav of data-action
document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-nav], [data-action]');
    if (!el || !STATS) return;

    if (el.dataset.nav) {
        navigate(el.dataset.nav, el.dataset.param ?? null);
        return;
    }

    const value = el.dataset.value;
    switch (el.dataset.action) {
        case 'champ-mode': state.champMode = value; render(); break;
        case 'session': state.sessionTab = value; render(); break;
        case 'step-weekend': stepWeekend(Number(value)); break;
        case 'step-driver': stepDriver(Number(value)); break;
        case 'toggle-rounds': state.roundPickerOpen = !state.roundPickerOpen; render(); break;
        case 'toggle-drivers': state.driverPickerOpen = !state.driverPickerOpen; render(); break;
    }
});

// Grafieklijn uitlichten bij hover
document.addEventListener('mouseover', (event) => {
    const series = event.target.closest('[data-series]');
    if (!series) return;
    const wrap = series.closest('.chart-wrap');
    if (!wrap) return;
    wrap.classList.add('has-hover');
    wrap.querySelectorAll('.chart-series').forEach(s => s.classList.toggle('is-hovered', s.dataset.series === series.dataset.series));
    const readout = wrap.querySelector('[data-readout]');
    if (readout && series.dataset.label) readout.textContent = series.dataset.label;
});

document.addEventListener('mouseout', (event) => {
    const series = event.target.closest('[data-series]');
    if (!series || series.contains(event.relatedTarget)) return;
    const wrap = series.closest('.chart-wrap');
    if (!wrap) return;
    wrap.classList.remove('has-hover');
    wrap.querySelectorAll('.chart-series').forEach(s => s.classList.remove('is-hovered'));
    const readout = wrap.querySelector('[data-readout]');
    if (readout) readout.textContent = readout.dataset.readout;
});

function syncNavHighlight() {
    document.querySelectorAll('[data-nav-item]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.navItem === state.view);
    });
}

// ============================================================================
// 6. BOUWSTENEN
// ============================================================================

// Statkaart met groot nummer op de achtergrond (GoData statCard)
function statCard(label, value, { sub = '', accent = '', index = 0, nav = '', param = '' } = {}) {
    const isNumber = typeof value === 'number' || /^P?[\d./+-]+$/.test(String(value));
    const valueClass = isNumber ? 'text-4xl tabular' : 'text-2xl sm:text-3xl uppercase truncate';
    const tag = nav ? 'button' : 'div';
    const navAttrs = nav ? `type="button" data-nav="${esc(nav)}" data-param="${esc(param)}"` : '';
    return `
        <${tag} ${navAttrs} class="text-left overflow-hidden f2-card ${nav ? 'f2-interactive' : ''} corner-cut p-4 min-h-[104px]">
            <div class="label">${esc(label)}</div>
            <div class="font-header font-black mt-1 ${valueClass} ${accent || 'text-[#F1F5F9]'}">${esc(value)}</div>
            ${sub ? `<div class="text-[11px] font-bold tracking-[0.12em] uppercase text-[#0090D0] truncate">${esc(sub)}</div>` : ''}
            <div class="watermark">${twoDigits(index + 1)}</div>
        </${tag}>
    `;
}

function positionBadge(result, { prefix = '' } = {}) {
    const cls = prefix ? 'badge wide' : 'badge';
    if (!result) return `<span class="${cls} bo">-</span>`;
    if (!isFinished(result)) return `<span class="${cls} bx">X</span>`;
    const pos = result.position;
    const kind = pos === 1 ? 'b1' : pos <= 3 ? 'b3' : pos <= 10 ? 'b10' : 'bo';
    return `<span class="${cls} ${kind}">${prefix}${pos}</span>`;
}

function tyreIcon(compound, size = 24) {
    const tyre = TYRES[compound] ?? { letter: '?', color: '#64748B' };
    return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" class="shrink-0" role="img" aria-label="${esc(compound)}">
            <title>${esc(compound)}</title>
            <circle cx="16" cy="16" r="15" fill="#0B0E14" stroke="#2A2F3A" stroke-width="2"/>
            <circle cx="16" cy="16" r="10.5" fill="none" stroke="${tyre.color}" stroke-width="3.5"/>
            <text x="16" y="16" dy="0.36em" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="900"
                font-size="${tyre.letter.length > 1 ? 10 : 13}" fill="${tyre.color}">${tyre.letter}</text>
        </svg>
    `;
}

// Banden op volgorde, met het aantal ronden per set
function tyreStrategy(stints) {
    if (!stints || !stints.length) return '<span class="text-[#5B6475]">-</span>';
    let firstLap = 1;
    const parts = stints.map((stint, i) => {
        const laps = stint.end_lap - firstLap + 1;
        const title = `${stint.compound} · ronde ${firstLap}–${stint.end_lap}`;
        firstLap = stint.end_lap + 1;
        return `
            ${i > 0 ? '<span class="text-[#5B6475] font-bold">›</span>' : ''}
            <span class="inline-flex items-center gap-1" title="${esc(title)}">
                ${tyreIcon(stint.compound)}
                <span class="font-mono-num text-[11px] font-semibold text-[#CBD5E1]">${laps}</span>
            </span>
        `;
    });
    return `<div class="inline-flex items-center gap-1.5 flex-wrap">${parts.join('')}</div>`;
}

function trackSvg(trackName, { strokeWidth = 14, className = 'w-full h-full' } = {}) {
    const path = trackSvgPath(trackName);
    if (!path) return '';
    return `
        <svg viewBox="0 0 500 400" class="${className}" fill="none" aria-hidden="true">
            <path d="${path}" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>
        </svg>
    `;
}

function stepper(action, centerAction, centerHtml, isOpen) {
    const chevron = (d) => `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${d}"/></svg>`;
    return `
        <div class="f2-card corner-cut-sm p-2 flex items-center justify-between gap-2">
            <button type="button" data-action="${action}" data-value="-1" class="icon-btn corner-cut-sm" aria-label="Vorige">${chevron('M15 19l-7-7 7-7')}</button>
            <button type="button" data-action="${centerAction}"
                class="flex-1 min-w-0 py-1.5 px-3 bg-[#151821] hover:border-[#0090D0] border border-[#232734] flex items-center justify-center gap-2.5 corner-cut-sm transition-colors cursor-pointer">
                ${centerHtml}
                <svg class="w-4 h-4 text-[#0090D0] shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>
            </button>
            <button type="button" data-action="${action}" data-value="1" class="icon-btn corner-cut-sm" aria-label="Volgende">${chevron('M9 5l7 7-7 7')}</button>
        </div>
    `;
}

function emptyCard(text) {
    return `<div class="f2-card corner-cut p-6 text-[#94A3B8]">${esc(text)}</div>`;
}

// ============================================================================
// 7. WEERGAVE: STANDEN
// ============================================================================

function renderChampionshipView() {
    const isDrivers = state.champMode === 'drivers';
    const { drivers, teams } = STATS;
    const list = isDrivers ? drivers : teams;

    if (!list.length) return emptyCard('Nog geen uitslagen. Zodra de receiver een sessie opslaat, verschijnt hier de stand.');

    const maxPts = Math.max(1, list[0].points);
    const lastRound = ROUNDS[ROUNDS.length - 1];

    const header = `
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
                <span class="chip corner-cut-sm">Seizoen 2026</span>
                <h1 class="text-5xl sm:text-6xl uppercase mt-3">Champion<span class="text-[#0090D0]">ship</span></h1>
            </div>
            <div class="segmented grid-cols-2 corner-cut-sm w-full sm:w-64">
                <button type="button" data-action="champ-mode" data-value="drivers" class="${isDrivers ? 'is-active' : ''}">Coureurs</button>
                <button type="button" data-action="champ-mode" data-value="teams" class="${!isDrivers ? 'is-active' : ''}">Teams</button>
            </div>
        </div>
    `;

    const mostWins = [...teams].sort((a, b) => b.wins - a.wins)[0];
    const kpis = isDrivers ? [
        statCard('Rondes gereden', ROUNDS.length, { sub: ROUNDS.length ? `${ROUNDS[0].name} → ${lastRound.name}` : '', index: 0 }),
        statCard('Coureurs', drivers.length, { sub: `${teams.length} teams`, index: 1 }),
        statCard('Punten leider', drivers[0].points, { sub: drivers[0].name, accent: 'text-[#0090D0]', index: 2 }),
        lastRound
            ? statCard('Laatste GP', lastRound.name, { sub: 'Open weekend →', index: 3, nav: 'weekend', param: lastRound.slug })
            : statCard('Laatste GP', '-', { index: 3 })
    ] : [
        statCard('Teams', teams.length, { sub: 'Constructeurs', index: 0 }),
        statCard('Team leider', teams[0].name, { sub: 'P1 Constructeurs', index: 1 }),
        statCard('Punten leider', teams[0].points, { sub: teams[1] ? `+${teams[0].points - teams[1].points} op P2` : '', accent: 'text-[#0090D0]', index: 2 }),
        statCard('Meeste wins', mostWins.wins ? mostWins.name : '-', { sub: `${mostWins.wins} overwinningen`, accent: 'text-[#34D399]', index: 3 })
    ];

    const podium = list.slice(0, 3).map((item, i) => isDrivers ? driverPodiumCard(item, i, maxPts) : teamPodiumCard(item, i, maxPts)).join('');
    const rows = list.map((item, i) => isDrivers ? driverRow(item, i, maxPts) : teamRow(item, i, maxPts)).join('');

    const calendar = ROUNDS.map(r => {
        const winner = r.sessions.race.find(x => x.position === 1);
        return `
            <button type="button" data-nav="weekend" data-param="${esc(r.slug)}"
                class="text-left f2-card f2-interactive corner-cut-sm p-3 flex flex-col justify-between gap-2 group">
                <div class="flex items-center justify-between">
                    <span class="font-mono-num text-[10px] font-bold text-[#0090D0]">R${twoDigits(r.round)}</span>
                    <span class="w-11 h-8 text-[#5B6475] group-hover:text-[#0090D0] transition-colors">${trackSvg(r.name, { strokeWidth: 22 })}</span>
                </div>
                <div>
                    <div class="font-header font-bold text-base uppercase group-hover:text-[#0090D0] truncate">${esc(r.name)}</div>
                    <div class="font-mono-num text-[10px] text-[#94A3B8] truncate mt-0.5">WIN: ${winner ? esc(shortCode(winner.driver_name)) : '-'}</div>
                </div>
            </button>
        `;
    }).join('');

    return `
        <div class="space-y-6">
            ${header}
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${kpis.join('')}</div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">${podium}</div>

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div class="lg:col-span-7 space-y-2">
                    <h2 class="section-heading px-1 mb-1">${isDrivers ? 'Klassement coureurs' : 'Teamtabel'}</h2>
                    ${rows}
                </div>

                <div class="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
                    ${isDrivers ? renderDriversChart(drivers) : renderTeamsChart(teams)}
                    <div class="f2-card corner-cut p-4 space-y-3">
                        <div class="flex items-center justify-between">
                            <h2 class="text-xl uppercase">Racekalender</h2>
                            <span class="font-mono-num text-[10px] text-[#5B6475]">${ROUNDS.length} RONDES</span>
                        </div>
                        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">${calendar || '<span class="text-[#5B6475] text-sm">Nog geen rondes</span>'}</div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

// Kaart vervaagt van teamkleur naar kaartkleur, P1 iets sterker (GoData podiumBackground)
function podiumStyle(color, index) {
    return `background: linear-gradient(135deg, ${color}${index === 0 ? '55' : '30'}, #10141C 65%)`;
}

function driverPodiumCard(d, i, maxPts) {
    const gap = i === 0 ? 'LEADER' : `-${maxPts - d.points} PTS`;
    const total = Math.max(1, d.qPoints + d.sPoints + d.fPoints);
    const qPct = Math.round(d.qPoints / total * 100);
    const sPct = Math.round(d.sPoints / total * 100);
    const fPct = Math.max(0, 100 - qPct - sPct);
    return `
        <button type="button" data-nav="driver" data-param="${esc(d.id)}" style="${podiumStyle(d.color, i)}"
            class="text-left f2-card f2-interactive corner-cut p-5 flex flex-col justify-between gap-4 overflow-hidden">
            <div>
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <span class="font-mono-num text-xs font-bold text-[#0090D0]">P${i + 1} · #${d.number}</span>
                        <h3 class="text-2xl uppercase mt-1 truncate">${esc(d.name)}</h3>
                        <div class="text-xs font-bold uppercase truncate mt-0.5" style="color:${d.color}">${esc(d.team)}</div>
                    </div>
                    <div class="text-right shrink-0">
                        <div class="font-header text-4xl font-black tabular leading-none">${d.points}</div>
                        <div class="font-mono-num text-[10px] font-bold ${i === 0 ? 'text-[#0090D0]' : 'text-[#94A3B8]'} mt-1">${gap}</div>
                    </div>
                </div>
            </div>
            <div class="space-y-3">
                <div>
                    <div class="flex justify-between font-mono-num text-[10px] text-[#94A3B8] mb-1">
                        <span>Q · S · F VERDELING</span>
                        <span>${d.qPoints} · ${d.sPoints} · ${d.fPoints}</span>
                    </div>
                    <div class="flex h-1.5 gap-[1px] w-full bg-[#232734]">
                        <div style="width:${qPct}%;background:#475569"></div>
                        <div style="width:${sPct}%;background:#7DD3FC"></div>
                        <div style="width:${fPct}%;background:#0090D0"></div>
                    </div>
                </div>
                <div class="flex items-center justify-between pt-2 border-t border-[#232734]">
                    <span class="label">Vorm (5)</span>
                    <div class="flex items-center gap-1">${d.last5Feature.map(r => positionBadge(r)).join('')}</div>
                </div>
            </div>
            <div class="watermark">${twoDigits(i + 1)}</div>
        </button>
    `;
}

function teamPodiumCard(t, i, maxPts) {
    const gap = i === 0 ? 'LEADER' : `-${maxPts - t.points} PTS`;
    const [d1, d2] = t.drivers;
    const d1Pct = d1 ? Math.round(d1.points / Math.max(1, t.points) * 100) : 0;
    return `
        <div class="f2-card corner-cut p-5 flex flex-col justify-between gap-4 overflow-hidden" style="${podiumStyle(t.color, i)}">
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                    <span class="font-mono-num text-xs font-bold text-[#0090D0]">P${i + 1} CONSTRUCTEUR</span>
                    <h3 class="text-2xl uppercase mt-1 truncate">${esc(t.name)}</h3>
                    <div class="text-xs text-[#94A3B8] mt-0.5">${t.wins} wins · ${t.podiums} podiums</div>
                </div>
                <div class="text-right shrink-0">
                    <div class="font-header text-4xl font-black tabular leading-none">${t.points}</div>
                    <div class="font-mono-num text-[10px] font-bold ${i === 0 ? 'text-[#0090D0]' : 'text-[#94A3B8]'} mt-1">${gap}</div>
                </div>
            </div>
            <div class="space-y-2">
                <div class="flex justify-between font-mono-num text-xs">
                    <span>${d1 ? `${esc(d1.short)} ${d1.points}` : '-'}</span>
                    <span class="text-[#94A3B8]">${d2 ? `${esc(d2.short)} ${d2.points}` : ''}</span>
                </div>
                <div class="flex h-1.5 gap-[1px] w-full bg-[#232734]">
                    <div style="width:${d1Pct}%;background:${t.color}"></div>
                    <div style="width:${100 - d1Pct}%;background:${t.color};opacity:0.35"></div>
                </div>
            </div>
            <div class="watermark">${twoDigits(i + 1)}</div>
        </div>
    `;
}

function rankClass(pos) {
    return pos === 1 ? 'text-[#0090D0]' : pos <= 3 ? 'text-[#F1F5F9]' : 'text-[#5B6475]';
}

function driverRow(d, i, maxPts) {
    const pos = i + 1;
    const pct = Math.max(3, Math.round(d.points / maxPts * 100));
    return `
        <button type="button" data-nav="driver" data-param="${esc(d.id)}"
            class="w-full text-left f2-card f2-interactive corner-cut-sm px-3.5 py-3 flex items-center justify-between gap-3 group">
            <div class="flex items-center gap-3 min-w-0 flex-1">
                <span class="w-7 text-center font-header font-black text-lg tabular ${rankClass(pos)}">${pos}</span>
                <span class="w-1 h-7 shrink-0" style="background:${d.color}"></span>
                <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                        <span class="font-header font-bold text-lg uppercase group-hover:text-[#0090D0] transition-colors truncate">${esc(d.name)}</span>
                        <span class="font-mono-num text-[10px] text-[#5B6475] hidden sm:inline">#${d.number}</span>
                    </div>
                    <div class="flex items-center gap-2 mt-1">
                        <div class="h-1 flex-1 max-w-[160px] bg-[#0B0E14] overflow-hidden"><div class="h-full" style="width:${pct}%;background:${d.color}"></div></div>
                        <span class="text-xs text-[#94A3B8] truncate">${esc(d.team)}</span>
                    </div>
                </div>
            </div>
            <div class="flex items-center gap-4 shrink-0">
                <div class="hidden md:flex items-center gap-1" title="Vorm laatste 5 feature races">${d.last5Feature.map(r => positionBadge(r)).join('')}</div>
                <div class="text-right w-16">
                    <div class="font-header font-black text-2xl tabular leading-none">${d.points}</div>
                    <div class="font-mono-num text-[10px] ${pos === 1 ? 'text-[#0090D0] font-bold' : 'text-[#5B6475]'} mt-0.5">${pos === 1 ? 'LEADER' : `-${maxPts - d.points}`}</div>
                </div>
            </div>
        </button>
    `;
}

function teamRow(t, i, maxPts) {
    const pos = i + 1;
    const pct = Math.max(5, Math.round(t.points / maxPts * 100));
    const [d1, d2] = t.drivers;
    const d1Share = d1 && t.points > 0 ? Math.round(d1.points / t.points * pct) : Math.round(pct / 2);
    const driverLink = (d) => d ? `<button type="button" data-nav="driver" data-param="${esc(d.id)}" class="hover:text-[#0090D0] cursor-pointer">${esc(d.short)} ${d.points}</button>` : '';
    return `
        <div class="f2-card corner-cut-sm px-3.5 py-3.5 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0 flex-1">
                <span class="w-7 text-center font-header font-black text-lg tabular ${rankClass(pos)}">${pos}</span>
                <span class="w-1 h-8 shrink-0" style="background:${t.color}"></span>
                <div class="min-w-0 flex-1">
                    <div class="font-header font-bold text-lg uppercase truncate">${esc(t.name)}</div>
                    <div class="flex items-center gap-2 mt-1">
                        <div class="h-1.5 flex-1 max-w-[180px] bg-[#0B0E14] flex gap-[2px]">
                            <div class="h-full" style="width:${d1Share}%;background:${t.color}"></div>
                            <div class="h-full" style="width:${Math.max(2, pct - d1Share)}%;background:${t.color};opacity:0.35"></div>
                        </div>
                        <span class="font-mono-num text-[11px] text-[#94A3B8] truncate">${driverLink(d1)}${d2 ? ' · ' + driverLink(d2) : ''}</span>
                    </div>
                </div>
            </div>
            <div class="flex items-center gap-4 shrink-0">
                <div class="hidden sm:flex items-center gap-2 font-mono-num text-xs text-[#94A3B8]"><span>${t.wins}W</span><span>${t.podiums}P</span></div>
                <div class="text-right w-16">
                    <div class="font-header font-black text-2xl tabular leading-none">${t.points}</div>
                    <div class="font-mono-num text-[10px] ${pos === 1 ? 'text-[#0090D0] font-bold' : 'text-[#5B6475]'} mt-0.5">${pos === 1 ? 'LEADER' : `-${maxPts - t.points}`}</div>
                </div>
            </div>
        </div>
    `;
}

// Gedeelde assen voor de lijngrafieken
function chartFrame(W, H, padL, padR, padT, padB) {
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const n = ROUNDS.length;
    const getX = (i) => padL + (n > 1 ? i / (n - 1) : 0.5) * plotW;
    const xLabels = ROUNDS.map((r, i) => `<text x="${getX(i)}" y="${H - 8}" text-anchor="middle" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">R${r.round}</text>`).join('');
    return { plotW, plotH, getX, xLabels };
}

function renderDriversChart(drivers) {
    const top6 = drivers.slice(0, 6);
    const W = 520, H = 240, padL = 34, padR = 14, padT = 16, padB = 26;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const maxPts = Math.max(10, ...top6.flatMap(d => d.pointsHistory)) * 1.1;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const step = Math.max(10, Math.ceil(maxPts / 5 / 10) * 10);

    const yGrid = [];
    for (let v = 0; v <= maxPts; v += step) {
        yGrid.push(`
            <line x1="${padL}" y1="${getY(v)}" x2="${W - padR}" y2="${getY(v)}" stroke="#232734" stroke-width="1"/>
            <text x="${padL - 6}" y="${getY(v) + 3}" text-anchor="end" fill="#5B6475" font-family="JetBrains Mono, monospace" font-size="9">${v}</text>
        `);
    }

    const lines = top6.map(d => {
        const points = d.pointsHistory.map((p, i) => `${getX(i).toFixed(1)},${getY(p).toFixed(1)}`).join(' ');
        const last = d.pointsHistory.length - 1;
        return `
            <g class="chart-series cursor-pointer" data-series="${esc(d.id)}" data-label="${esc(`${d.name} · ${d.points} PTS`)}" data-nav="driver" data-param="${esc(d.id)}">
                <polyline fill="none" stroke="transparent" stroke-width="14" points="${points}"/>
                <polyline fill="none" stroke="${d.color}" stroke-width="2.5" ${d.isSecond ? 'stroke-dasharray="5 4"' : ''} points="${points}"/>
                ${last >= 0 ? `<circle cx="${getX(last)}" cy="${getY(d.pointsHistory[last])}" r="3.5" fill="${d.color}"/>` : ''}
            </g>
        `;
    }).join('');

    const legend = top6.map(d => `
        <button type="button" data-nav="driver" data-param="${esc(d.id)}" data-series="${esc(d.id)}" data-label="${esc(`${d.name} · ${d.points} PTS`)}"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#151821] border border-[#232734] hover:border-[#0090D0] corner-cut-sm text-xs cursor-pointer">
            <span class="w-3 h-0.5" style="background:${d.color}"></span>
            <span class="font-header font-bold uppercase">${esc(d.short)}</span>
            <span class="font-mono-num text-[10px] text-[#94A3B8]">${d.points}</span>
        </button>
    `).join('');

    const readout = `TOP ${top6.length} · R01 → R${twoDigits(ROUNDS.length)}`;
    return `
        <div class="chart-wrap f2-card corner-cut p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-xl uppercase">Kampioenschapsverloop</h2>
                <span data-readout="${esc(readout)}" class="font-mono-num text-[11px] font-bold text-[#0090D0] truncate">${esc(readout)}</span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid.join('')}${xLabels}${lines}</svg>
            <div class="flex flex-wrap gap-1.5">${legend}</div>
        </div>
    `;
}

function renderTeamsChart(teams) {
    const W = 520, H = 250, padL = 34, padR = 14, padT = 16, padB = 26;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const n = Math.max(2, teams.length);
    const getY = (rank) => padT + ((rank - 1) / (n - 1)) * plotH;

    const yGrid = [...new Set([1, Math.ceil(n / 2), n])].map(rank => `
        <line x1="${padL}" y1="${getY(rank)}" x2="${W - padR}" y2="${getY(rank)}" stroke="#232734" stroke-width="1"/>
        <text x="${padL - 6}" y="${getY(rank) + 3}" text-anchor="end" fill="#5B6475" font-family="JetBrains Mono, monospace" font-size="9">P${rank}</text>
    `).join('');

    const lines = teams.map(t => {
        const points = t.rankHistory.map((rank, i) => `${getX(i).toFixed(1)},${getY(rank).toFixed(1)}`).join(' ');
        return `
            <g class="chart-series" data-series="${esc(t.id)}" data-label="${esc(`P${t.rank} · ${t.name}`)}">
                <polyline fill="none" stroke="transparent" stroke-width="14" points="${points}"/>
                <polyline fill="none" stroke="${t.color}" stroke-width="2.2" points="${points}"/>
            </g>
        `;
    }).join('');

    const readout = `P1 → P${teams.length}`;
    return `
        <div class="chart-wrap f2-card corner-cut p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-xl uppercase">Teamposities</h2>
                <span data-readout="${esc(readout)}" class="font-mono-num text-[11px] font-bold text-[#0090D0] truncate">${esc(readout)}</span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid}${xLabels}${lines}</svg>
        </div>
    `;
}

// ============================================================================
// 8. WEERGAVE: WEEKENDEN
// ============================================================================

// Tijd naast de coureur: winnaar de totaaltijd, de rest het gat (of het aantal ronden achter)
function intervalText(result, leader, isQuali) {
    if (!isFinished(result)) return `<span class="tag bad">${esc(result.status)}</span>`;
    if (result === leader) {
        return `<span class="text-[#0090D0] font-bold">${esc(isQuali ? result.best_lap_time : result.total_race_time)}</span>`;
    }
    if (isQuali) {
        const gap = (parseTime(result.best_lap_time) ?? 0) - (parseTime(leader.best_lap_time) ?? 0);
        return gap > 0 ? `+${(gap / 1000).toFixed(3)}s` : esc(result.best_lap_time);
    }
    const lapsDown = leader.num_laps - result.num_laps;
    if (lapsDown > 0) return `+${lapsDown} ${lapsDown === 1 ? 'ronde' : 'ronden'}`;
    const gap = (parseTime(result.total_race_time) ?? 0) - (parseTime(leader.total_race_time) ?? 0);
    return gap > 0 ? `+${(gap / 1000).toFixed(3)}s` : esc(result.total_race_time);
}

function renderWeekendView() {
    if (!ROUNDS.length) return emptyCard('Nog geen weekenden gereden.');

    const round = ROUNDS.find(r => r.slug === state.weekendSlug) ?? ROUNDS[ROUNDS.length - 1];
    state.weekendSlug = round.slug;
    if (!round.sessions[state.sessionTab].length) state.sessionTab = firstSessionWithResults(round);

    const results = round.sessions[state.sessionTab];
    const isQuali = state.sessionTab === 'qualifying';
    const leader = results.find(r => r.position === 1) ?? results[0];
    const pole = round.sessions.qualifying.find(r => r.position === 1);
    const fastest = fastestResult(results);
    const qualiPos = (name) => round.sessions.qualifying.find(r => r.driver_name === name)?.position;

    let mover = null, maxGain = 0;
    if (!isQuali) {
        for (const r of results) {
            const q = qualiPos(r.driver_name);
            if (q && isFinished(r) && q - r.position > maxGain) { maxGain = q - r.position; mover = r; }
        }
    }

    const center = `
        <span class="font-mono-num text-xs font-bold text-[#0090D0]">R${twoDigits(round.round)}/${twoDigits(ROUNDS.length)}</span>
        <span class="font-header italic font-black text-xl sm:text-2xl uppercase truncate">${esc(round.name)}</span>
    `;

    const roundPicker = state.roundPickerOpen ? `
        <div class="f2-card corner-cut p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            ${ROUNDS.map(r => {
                const active = r.slug === round.slug;
                return `
                    <button type="button" data-nav="weekend" data-param="${esc(r.slug)}"
                        class="p-2.5 text-left border corner-cut-sm transition-colors cursor-pointer ${active ? 'bg-[#0090D0]/20 border-[#0090D0]' : 'bg-[#151821] border-[#232734] hover:border-[#0090D0]/60'}">
                        <div class="flex items-center justify-between">
                            <span class="font-mono-num text-[10px] font-bold ${active ? 'text-[#0090D0]' : 'text-[#5B6475]'}">R${twoDigits(r.round)}</span>
                            <span class="w-10 h-7 ${active ? 'text-[#0090D0]' : 'text-[#5B6475]'}">${trackSvg(r.name, { strokeWidth: 22 })}</span>
                        </div>
                        <div class="font-header font-bold text-base uppercase mt-1 truncate">${esc(r.name)}</div>
                    </button>
                `;
            }).join('')}
        </div>
    ` : '';

    const lapsOf = (key) => round.sessions[key].find(r => r.position === 1)?.num_laps;
    const lapInfo = [['sprint', 'Sprint'], ['race', 'Feature']]
        .filter(([key]) => lapsOf(key))
        .map(([key, label]) => `${label} <span class="font-mono-num text-[#F1F5F9]">${lapsOf(key)}L</span>`)
        .join(' · ');

    const hero = `
        <div class="f2-card corner-cut p-5 sm:p-6 relative overflow-hidden space-y-5">
            <div class="absolute right-2 sm:right-8 top-1/2 -translate-y-1/2 w-48 sm:w-72 h-36 sm:h-52 text-[#0090D0]/15 pointer-events-none">
                ${trackSvg(round.name, { strokeWidth: 10 })}
            </div>
            <div class="relative z-10">
                <span class="eyebrow">Ronde ${round.round} van ${ROUNDS.length}</span>
                <h1 class="text-4xl sm:text-6xl uppercase mt-1">${esc(round.name)}</h1>
                ${lapInfo ? `<p class="text-xs sm:text-sm text-[#94A3B8] mt-1">${lapInfo}</p>` : ''}
            </div>
            <div class="relative z-10 segmented grid-cols-3 corner-cut-sm max-w-md">
                ${SESSIONS.map(s => `
                    <button type="button" data-action="session" data-value="${s.key}" class="${state.sessionTab === s.key ? 'is-active' : ''}"
                        ${round.sessions[s.key].length ? '' : 'disabled title="Geen uitslag voor deze sessie"'}>${s.label}</button>
                `).join('')}
            </div>
        </div>
    `;

    const driverCard = (label, result, value, valueClass, index, fallbackSub = '') => result
        ? `
            <button type="button" data-nav="driver" data-param="${esc(result.driver_name)}" class="text-left overflow-hidden f2-card f2-interactive corner-cut p-4">
                <div class="label">${label}</div>
                <div class="${valueClass} mt-1 truncate">${esc(value)}</div>
                <div class="text-[11px] font-bold uppercase truncate mt-0.5" style="color:${teamColor(result.team_name)}">${esc(fallbackSub || result.team_name)}</div>
                <div class="watermark">${twoDigits(index + 1)}</div>
            </button>`
        : statCard(label, '-', { index });

    const finishers = results.filter(isFinished).length;
    const highlights = `
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
            ${driverCard(isQuali ? 'Pole position' : 'Winnaar', leader, leader?.driver_name, 'font-header font-black text-2xl sm:text-3xl uppercase', 0)}
            ${driverCard('Pole tijd', pole, pole?.best_lap_time, 'font-mono-num text-xl sm:text-2xl font-bold text-[#0090D0]', 1, pole?.driver_name)}
            ${driverCard('Snelste ronde', fastest, fastest?.best_lap_time, 'font-mono-num text-xl sm:text-2xl font-bold text-[#A855F7]', 2, fastest?.driver_name)}
            ${mover
                ? driverCard('Grootste stijger', mover, `▲ +${maxGain}`, 'font-header font-black text-2xl sm:text-3xl text-[#34D399] tabular', 3, mover.driver_name)
                : statCard('Finishers', `${finishers}/${results.length}`, { sub: 'Geklasseerd', index: 3 })}
        </div>
    `;

    const rows = results.map(r => {
        const q = qualiPos(r.driver_name);
        const delta = !isQuali && q ? q - r.position : 0;
        const deltaHtml = isQuali || !q
            ? ''
            : delta > 0 ? `<span class="delta up">▲ +${delta}</span>` : delta < 0 ? `<span class="delta down">▼ ${delta}</span>` : `<span class="delta flat">– 0</span>`;
        const isFastest = fastest && r === fastest;
        const lapClass = isFastest ? 'text-[#A855F7] font-bold' : 'text-[#94A3B8]';

        return `
            <button type="button" data-nav="driver" data-param="${esc(r.driver_name)}"
                class="w-full text-left f2-card f2-interactive corner-cut-sm p-3 sm:px-4 sm:py-3.5 block group">
                <div class="flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="w-8 h-7 shrink-0 inline-flex items-center justify-center font-header font-black text-base corner-cut-sm ${r.position === 1 ? 'bg-[#0090D0] text-white' : 'bg-[#151821]'}">${r.position}</span>
                        <span class="w-1 h-8 shrink-0" style="background:${teamColor(r.team_name)}"></span>
                        <div class="min-w-0">
                            <div class="flex items-center gap-2 flex-wrap">
                                <span class="font-header font-bold text-lg uppercase group-hover:text-[#0090D0] transition-colors truncate">${esc(r.driver_name)}</span>
                                ${deltaHtml}
                            </div>
                            <div class="text-xs text-[#94A3B8] truncate">#${r.race_number} · ${esc(r.team_name)} · <span class="font-mono-num">${r.num_laps}L</span></div>
                        </div>
                    </div>
                    <div class="flex items-center gap-3 sm:gap-5 shrink-0">
                        <div class="hidden md:block">${tyreStrategy(r.tyre_stints)}</div>
                        <div class="hidden sm:block font-mono-num text-xs ${lapClass}">${esc(r.best_lap_time)}</div>
                        <div class="text-right">
                            <div class="font-mono-num text-xs">${intervalText(r, leader, isQuali)}</div>
                            <div class="font-header font-black text-lg leading-tight tabular mt-0.5 ${r.points > 0 ? 'text-[#0090D0]' : 'text-[#5B6475]'}">${r.points > 0 ? `+${r.points} PTS` : '0 PTS'}</div>
                        </div>
                    </div>
                </div>
                <div class="mt-2 pt-2 border-t border-[#232734]/70 flex items-center justify-between md:hidden">
                    <div>${tyreStrategy(r.tyre_stints)}</div>
                    <div class="font-mono-num text-[11px]"><span class="text-[#5B6475] mr-1">FL</span><span class="${isFastest ? 'text-[#A855F7] font-bold' : 'text-[#CBD5E1]'}">${esc(r.best_lap_time)}</span></div>
                </div>
            </button>
        `;
    }).join('');

    return `
        <div class="space-y-5">
            ${stepper('step-weekend', 'toggle-rounds', center, state.roundPickerOpen)}
            ${roundPicker}
            ${hero}
            ${results.length ? highlights : ''}
            <div class="space-y-2">
                <h2 class="section-heading px-1 mb-1">Uitslag · ${esc(sessionLabel(state.sessionTab))}</h2>
                ${rows || emptyCard('Geen uitslag voor deze sessie.')}
            </div>
        </div>
    `;
}

// ============================================================================
// 9. WEERGAVE: COUREURS
// ============================================================================

function renderDriverView() {
    if (!STATS.drivers.length) return emptyCard('Nog geen coureurs.');

    const d = STATS.driverMap[state.driverId] ?? STATS.drivers[0];
    state.driverId = d.id;
    const leaderPts = STATS.drivers[0].points;
    const abovePts = d.rank > 1 ? STATS.drivers[d.rank - 2].points : d.points;

    const center = `
        <span class="font-mono-num text-xs font-bold text-[#0090D0]">P${d.rank} · #${d.number}</span>
        <span class="font-header italic font-black text-xl sm:text-2xl uppercase truncate">${esc(d.name)}</span>
    `;

    const picker = state.driverPickerOpen ? `
        <div class="f2-card corner-cut p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            ${[...STATS.drivers].sort((a, b) => a.number - b.number).map(drv => {
                const active = drv.id === d.id;
                return `
                    <button type="button" data-nav="driver" data-param="${esc(drv.id)}"
                        class="p-2.5 text-left border corner-cut-sm flex items-center gap-2.5 transition-colors cursor-pointer ${active ? 'bg-[#0090D0]/20 border-[#0090D0]' : 'bg-[#151821] border-[#232734] hover:border-[#0090D0]/60'}">
                        <span class="w-1 h-7 shrink-0" style="background:${drv.color}"></span>
                        <div class="min-w-0">
                            <div class="font-header font-bold text-sm uppercase truncate">#${drv.number} ${esc(drv.name)}</div>
                            <div class="font-mono-num text-[10px] text-[#94A3B8]">P${drv.rank} · ${drv.points} PTS</div>
                        </div>
                    </button>
                `;
            }).join('')}
        </div>
    ` : '';

    const hero = `
        <div class="f2-card corner-cut p-5 sm:p-6 relative overflow-hidden" style="${podiumStyle(d.color, 1)}">
            <div class="font-header italic font-black text-[110px] sm:text-[150px] leading-none text-white/[0.04] absolute right-4 -bottom-4 pointer-events-none select-none">#${d.number}</div>
            <div class="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <span class="text-xs font-bold uppercase tracking-[0.16em]" style="color:${d.color}">${esc(d.team)} · #${d.number}</span>
                    <h1 class="text-4xl sm:text-6xl uppercase mt-1">${esc(d.name)}</h1>
                </div>
                <div class="f2-card-2 corner-cut-sm px-5 py-3 self-start sm:self-auto">
                    <div class="label">Totaal seizoen</div>
                    <div class="font-header text-4xl font-black text-[#0090D0] tabular">${d.points} <span class="text-sm text-[#94A3B8]">PTS</span></div>
                </div>
            </div>
        </div>
    `;

    const stats = [
        ['Kampioenschap', `P${d.rank}`, 'text-[#0090D0]'],
        ['Gat leider', d.rank === 1 ? 'LEADER' : `-${leaderPts - d.points}`],
        ['Gat boven', d.rank === 1 ? '-' : `-${abovePts - d.points}`],
        ['Beste finish', d.bestFinish < 99 ? `P${d.bestFinish}` : '-'],
        ['Wins', d.wins, 'text-[#34D399]'],
        ['Podiums', d.podiums],
        ['Poles', d.poles],
        ['Snelste ronden', d.fastestLaps, 'text-[#A855F7]'],
        ['Gem. totaal', average(d.allFinishes)],
        ['Gem. sprint', average(d.sprintFinishes)],
        ['Gem. feature', average(d.featureFinishes)],
        ['DNF\'s', d.dnfs, d.dnfs > 0 ? 'text-[#F87171]' : '']
    ].map(([label, value, color = '']) => `
        <div class="f2-card corner-cut-sm p-3">
            <div class="label">${label}</div>
            <div class="font-header text-2xl sm:text-3xl font-black mt-0.5 tabular ${color || 'text-[#F1F5F9]'}">${esc(value)}</div>
        </div>
    `).join('');

    // Punten per weekend
    const maxWk = Math.max(25, ...d.weekendPoints);
    const barW = 540, barH = 190, padL = 24, padR = 10, padT = 20, padB = 24;
    const slot = (barW - padL - padR) / Math.max(1, d.roundDetails.length);
    const bars = d.roundDetails.map((rd, i) => {
        const h = Math.max(4, rd.totalPts / maxWk * (barH - padT - padB));
        const w = Math.min(60, slot - 10);
        const x = padL + i * slot + (slot - w) / 2;
        const y = barH - padB - h;
        return `
            <g class="cursor-pointer" data-nav="weekend" data-param="${esc(rd.slug)}">
                <rect x="${x}" y="${padT}" width="${w}" height="${barH - padT - padB}" fill="#151821"/>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${d.color}"/>
                <text x="${x + w / 2}" y="${y - 5}" text-anchor="middle" fill="#F1F5F9" font-family="JetBrains Mono, monospace" font-weight="700" font-size="9">${rd.totalPts}</text>
                <text x="${x + w / 2}" y="${barH - 7}" text-anchor="middle" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="9">R${rd.round}</text>
            </g>
        `;
    }).join('');

    // Teamgenotenduel
    const teammate = STATS.drivers.find(x => x.team === d.team && x.id !== d.id);
    let duel = `<p class="text-sm text-[#94A3B8]">Geen teamgenoot gevonden in ${esc(d.team)}.</p>`;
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
                    <div class="flex justify-between font-mono-num text-xs font-bold">
                        <span class="text-[#0090D0]">${left}</span>
                        <span class="text-[#94A3B8] text-[10px] tracking-[0.16em] uppercase">${label}</span>
                        <span class="text-[#5B6475]">${right}</span>
                    </div>
                    <div class="flex h-2 w-full bg-[#232734] gap-[2px]">
                        <div style="width:${pct}%;background:${d.color}"></div>
                        <div style="width:${100 - pct}%;background:#334155"></div>
                    </div>
                </div>
            `;
        };
        duel = `
            ${bar('Qualifying', count('qualifying'))}
            ${bar('Sprint', count('sprint'))}
            ${bar('Feature', count('race'))}
            ${bar('Totaalpunten', [d.points, teammate.points])}
        `;
    }

    const seasonLog = d.roundDetails.map(rd => `
        <button type="button" data-nav="weekend" data-param="${esc(rd.slug)}"
            class="w-full text-left f2-card f2-interactive corner-cut-sm p-3 flex items-center justify-between gap-3 group">
            <div class="flex items-center gap-3 min-w-0">
                <span class="font-mono-num text-xs font-bold text-[#0090D0]">R${twoDigits(rd.round)}</span>
                <span class="font-header font-bold text-lg uppercase group-hover:text-[#0090D0] truncate">${esc(rd.name)}</span>
            </div>
            <div class="flex items-center gap-2 sm:gap-3 shrink-0">
                <div class="flex items-center gap-1" title="Qualifying / Sprint / Feature">
                    ${positionBadge(rd.q, { prefix: 'P' })}${positionBadge(rd.s, { prefix: 'P' })}${positionBadge(rd.f, { prefix: 'P' })}
                </div>
                <span class="font-header font-black text-xl w-12 text-right tabular">+${rd.totalPts}</span>
            </div>
        </button>
    `).join('');

    return `
        <div class="space-y-5">
            ${stepper('step-driver', 'toggle-drivers', center, state.driverPickerOpen)}
            ${picker}
            ${hero}
            <div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">${stats}</div>

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div class="lg:col-span-7 f2-card corner-cut p-4 sm:p-5 space-y-3">
                    <div class="flex items-center justify-between">
                        <h2 class="text-xl uppercase">Punten per weekend</h2>
                        <span class="font-mono-num text-[10px] text-[#5B6475]">KLIK OP BALK</span>
                    </div>
                    <svg viewBox="0 0 ${barW} ${barH}" class="w-full h-auto select-none">${bars}</svg>
                </div>
                <div class="lg:col-span-5 f2-card corner-cut p-4 sm:p-5 space-y-3.5">
                    <div class="flex items-center justify-between gap-2">
                        <h2 class="text-xl uppercase">Teamgenotenduel</h2>
                        ${teammate ? `<button type="button" data-nav="driver" data-param="${esc(teammate.id)}" class="font-mono-num text-xs font-bold text-[#0090D0] hover:underline cursor-pointer">${esc(d.short)} VS ${esc(teammate.short)} →</button>` : ''}
                    </div>
                    <div class="space-y-3">${duel}</div>
                </div>
            </div>

            <div class="space-y-2">
                <h2 class="section-heading px-1 mb-1">Seizoensuitslagen (Q · S · F)</h2>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${seasonLog}</div>
            </div>
        </div>
    `;
}

// ============================================================================
// 10. START
// ============================================================================

function render() {
    const viewport = document.getElementById('appViewport');
    if (!viewport || !STATS) return;

    syncNavHighlight();
    if (state.view === 'weekend') viewport.innerHTML = renderWeekendView();
    else if (state.view === 'driver') viewport.innerHTML = renderDriverView();
    else viewport.innerHTML = renderChampionshipView();

    // Deelbare link, bijv. #weekend/melbourne. Na het renderen, zodat een onbekende naam al vervangen is.
    const hashParam = state.view === 'weekend' ? state.weekendSlug : state.view === 'driver' ? state.driverId : null;
    history.replaceState(null, '', `#${state.view}${hashParam ? '/' + encodeURIComponent(hashParam) : ''}`);
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const { championship, rounds } = await loadSeason();
        ROUNDS = rounds;
        STATS = buildStats(championship, rounds);

        state.weekendSlug = ROUNDS[ROUNDS.length - 1]?.slug ?? null;
        state.driverId = STATS.drivers[0]?.id ?? null;
        document.getElementById('headerRound').textContent = `R${twoDigits(ROUNDS.length)}`;

        readHash();
        window.addEventListener('hashchange', readHash);
    } catch (error) {
        console.error(error);
        document.getElementById('appViewport').innerHTML = `
            <div class="f2-card corner-cut p-6 space-y-2">
                <h2 class="text-2xl uppercase text-[#F87171]">Data kon niet geladen worden</h2>
                <p class="text-sm text-[#94A3B8]">${esc(error.message)}</p>
                <p class="text-sm text-[#94A3B8]">Staan de bestanden in <span class="font-mono-num">json/</span>? Die maakt de receiver na elke opgeslagen sessie.</p>
            </div>
        `;
    }
});
