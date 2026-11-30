// FormulaRosa dashboard
// Leest de JSON die de receiver maakt (json/championship.json en json/races/*.json)
// en tekent drie weergaves: Standen, Weekenden en Coureurs.

// ============================================================================
// 1. INSTELLINGEN
// ============================================================================

const DATA_URL = './json';

// Teamkleur en korte code. Kleuren zo gekozen dat ze niet op elkaar of op de interface lijken.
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

// Bandkleur en letter zoals in de game. Namen komen uit ResultParser.ts.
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
    return TEAMS[teamName]?.color ?? '#0090D0';
}

function teamCode(teamName) {
    return TEAMS[teamName]?.code ?? String(teamName ?? '?').slice(0, 3).toUpperCase();
}

// Klein label met teamkleur en code, zodat teams ook zonder kleurgevoel herkenbaar zijn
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

    // Totaalpunten komen uit championship.json: de stand zoals de database hem kent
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
// 5. STATE EN NAVIGATIE
// ============================================================================

let ROUNDS = [];
let STATS = null;
let lastRenderKey = null;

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
    if (view === 'driver' && param) state.driverId = param;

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
    const wrap = series?.closest('.chart-wrap');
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

// Statkaart, bewust zonder watermerk: die bewaren we voor de hero-kaarten
function statCard(label, value, { sub = '', accent = false, nav = '', param = '' } = {}) {
    const isNumber = typeof value === 'number' || /^[+-]?P?[\d./+-]+$/.test(String(value));
    const valueClass = isNumber ? 'display-xl text-4xl' : 'f2-name text-2xl sm:text-[26px] truncate';
    const tag = nav ? 'button' : 'div';
    const navAttrs = nav ? `type="button" data-nav="${esc(nav)}" data-param="${esc(param)}"` : '';
    return `
        <${tag} ${navAttrs} class="text-left card ${nav ? 'interactive' : ''} cut p-4 min-h-[108px] flex flex-col">
            <div class="w-7 h-0.5 bg-[#0090D0] mb-2"></div>
            <div class="label">${esc(label)}</div>
            <div class="${valueClass} mt-1.5 ${accent ? 'accent' : ''}">${esc(value)}</div>
            ${sub ? `<div class="mono text-[11px] font-semibold text-[#A9B6C9] truncate mt-auto pt-1">${esc(sub)}</div>` : ''}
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

function deltaBadge(gain) {
    if (gain === null) return '';
    if (gain > 0) return `<span class="delta up">▲${gain}</span>`;
    if (gain < 0) return `<span class="delta down">▼${-gain}</span>`;
    return `<span class="delta flat">–</span>`;
}

function tyreIcon(compound, size = 22) {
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
    if (!stints || !stints.length) return '<span class="text-[#8B9AB3]">-</span>';
    let firstLap = 1;
    const parts = stints.map((stint, i) => {
        const laps = stint.end_lap - firstLap + 1;
        const title = `${stint.compound} · ronde ${firstLap}–${stint.end_lap}`;
        firstLap = stint.end_lap + 1;
        return `
            ${i > 0 ? '<span class="text-[#8B9AB3] font-bold">›</span>' : ''}
            <span class="inline-flex items-center gap-1" title="${esc(title)}">
                ${tyreIcon(stint.compound)}
                <span class="mono text-[11px] font-semibold text-[#CBD5E1]">${laps}</span>
            </span>
        `;
    });
    return `<div class="inline-flex items-center gap-1.5">${parts.join('')}</div>`;
}

// Circuitvorm, eventueel met een stip op de start/finish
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

function stepper(action, centerAction, centerHtml, isOpen) {
    const chevron = (d) => `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${d}"/></svg>`;
    return `
        <div class="card cut-sm p-1.5 flex items-center justify-between gap-2">
            <button type="button" data-action="${action}" data-value="-1" class="icon-btn cut-sm" aria-label="Vorige">${chevron('M15 19l-7-7 7-7')}</button>
            <button type="button" data-action="${centerAction}"
                class="flex-1 min-w-0 h-[44px] px-3 bg-[#142035] hover:border-[#38BDF8] border border-[#1E2E4A] cut-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer">
                ${centerHtml}
                <svg class="w-4 h-4 accent shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>
            </button>
            <button type="button" data-action="${action}" data-value="1" class="icon-btn cut-sm" aria-label="Volgende">${chevron('M9 5l7 7-7 7')}</button>
        </div>
    `;
}

// Achtergrond van een podium- of hero-kaart: teamkleur die overgaat in de kaartkleur
function heroBackground(color, strong) {
    return `background-color:#0E1624; background-image: linear-gradient(135deg, ${color}${strong ? '40' : '26'} 0%, transparent 70%)`;
}

function emptyCard(text) {
    return `<div class="card cut p-6 text-[#A9B6C9]">${esc(text)}</div>`;
}

// ============================================================================
// 7. WEERGAVE: STANDEN
// ============================================================================

function lastRaceWinner() {
    for (let i = ROUNDS.length - 1; i >= 0; i--) {
        const r = ROUNDS[i];
        const key = r.sessions.race.length ? 'race' : r.sessions.sprint.length ? 'sprint' : null;
        const winner = key && r.sessions[key].find(x => x.position === 1);
        if (winner) return { winner, round: r };
    }
    return null;
}

function renderChampionshipView() {
    const isDrivers = state.champMode === 'drivers';
    const { drivers, teams } = STATS;
    const list = isDrivers ? drivers : teams;

    if (!list.length) return emptyCard('Nog geen uitslagen. Zodra de receiver een sessie opslaat, verschijnt hier de stand.');

    const maxPts = Math.max(1, list[0].points);

    const header = `
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
                <span class="chip cut-sm">Seizoen 2026</span>
                <h1 class="text-5xl sm:text-6xl mt-2.5">Champion<span class="accent">ship</span></h1>
            </div>
            <div class="segmented grid-cols-2 cut-sm w-full sm:w-64">
                <button type="button" data-action="champ-mode" data-value="drivers" class="${isDrivers ? 'is-active' : ''}">Coureurs</button>
                <button type="button" data-action="champ-mode" data-value="teams" class="${!isDrivers ? 'is-active' : ''}">Teams</button>
            </div>
        </div>
    `;

    const [first, second] = list;
    const gapCard = statCard('Gat P1 – P2', second ? `+${first.points - second.points}` : '-', {
        sub: second ? `${isDrivers ? first.short : first.code} vs ${isDrivers ? second.short : second.code}` : '',
        accent: true
    });

    let kpis;
    if (isDrivers) {
        const latest = lastRaceWinner();
        const mostWins = maxBy(drivers, 'wins');
        const mostPoles = maxBy(drivers, 'poles');
        kpis = [
            gapCard,
            latest
                ? statCard('Laatste winnaar', latest.winner.driver_name, { sub: latest.round.name, nav: 'weekend', param: latest.round.slug })
                : statCard('Laatste winnaar', '-'),
            mostWins?.wins
                ? statCard('Meeste overwinningen', mostWins.name, { sub: `${mostWins.wins} feature wins`, nav: 'driver', param: mostWins.id })
                : statCard('Meeste overwinningen', '-'),
            mostPoles?.poles
                ? statCard('Meeste poles', mostPoles.name, { sub: `${mostPoles.poles} pole positions`, nav: 'driver', param: mostPoles.id })
                : statCard('Meeste poles', '-')
        ];
    } else {
        const mostWins = maxBy(teams, 'wins');
        const mostPodiums = maxBy(teams, 'podiums');
        kpis = [
            gapCard,
            statCard('Team leider', teams[0].name, { sub: `${teams[0].points} punten` }),
            statCard('Meeste overwinningen', mostWins?.wins ? mostWins.name : '-', { sub: mostWins?.wins ? `${mostWins.wins} feature wins` : '' }),
            statCard('Meeste podiums', mostPodiums?.podiums ? mostPodiums.name : '-', { sub: mostPodiums?.podiums ? `${mostPodiums.podiums} podiums` : '' })
        ];
    }

    const podium = isDrivers ? renderDriverPodium(drivers.slice(0, 3), maxPts) : renderTeamPodium(teams.slice(0, 3), maxPts);
    const rows = list.map((item, i) => isDrivers ? driverRow(item, i, maxPts) : teamRow(item, i, maxPts)).join('');

    const calendar = ROUNDS.map(r => {
        const winner = r.sessions.race.find(x => x.position === 1);
        return `
            <button type="button" data-nav="weekend" data-param="${esc(r.slug)}"
                class="text-left card-2 interactive cut-sm p-3 flex flex-col justify-between gap-2 group">
                <div class="flex items-center justify-between">
                    <span class="mono text-[10.5px] font-bold accent">R${twoDigits(r.round)}</span>
                    <span class="w-11 h-8 text-[#8B9AB3] group-hover:text-[#38BDF8] transition-colors">${trackSvg(r.name, { strokeWidth: 22 })}</span>
                </div>
                <div>
                    <div class="f2-name text-base truncate">${esc(r.name)}</div>
                    <div class="mono text-[10.5px] text-[#A9B6C9] truncate mt-0.5">WIN <strong class="text-[#F1F5F9]">${winner ? esc(shortCode(winner.driver_name)) : '-'}</strong></div>
                </div>
            </button>
        `;
    }).join('');

    return `
        <div class="space-y-6">
            ${header}
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${kpis.join('')}</div>
            ${podium}

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div class="lg:col-span-7 space-y-2">
                    <h2 class="section-heading mb-2">${isDrivers ? 'Klassement coureurs' : 'Teamtabel'}</h2>
                    ${rows}
                </div>

                <div class="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
                    ${isDrivers ? renderDriversChart(drivers) : renderTeamsChart(teams)}
                    <div class="card cut p-4 space-y-3">
                        <div class="flex items-center justify-between">
                            <h2 class="text-xl">Racekalender</h2>
                            <span class="label">${ROUNDS.length} rondes</span>
                        </div>
                        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">${calendar || '<span class="text-[#A9B6C9] text-sm">Nog geen rondes</span>'}</div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

// P1 groot links, P2 en P3 kleiner rechts
function renderDriverPodium(top3, maxPts) {
    const [p1, p2, p3] = top3;
    if (!p1) return '';

    const total = Math.max(1, p1.qPoints + p1.sPoints + p1.fPoints);
    const qPct = Math.round(p1.qPoints / total * 100);
    const sPct = Math.round(p1.sPoints / total * 100);
    const fPct = Math.max(0, 100 - qPct - sPct);

    const leader = `
        <button type="button" data-nav="driver" data-param="${esc(p1.id)}" style="${heroBackground(p1.color, true)}"
            class="lg:col-span-7 text-left card interactive cut-dual speed-stripes p-5 sm:p-6 flex flex-col justify-between gap-5 overflow-hidden">
            <div class="relative z-10 flex items-start justify-between gap-3">
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 bg-[#0090D0] text-white mono text-[10px] font-bold tracking-widest uppercase cut-sm">P1 · Leider</span>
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
                        <span>Punten Q · S · F</span>
                        <span>${p1.qPoints} · ${p1.sPoints} · ${p1.fPoints}</span>
                    </div>
                    <div class="flex h-2 gap-[2px] w-full bg-[#070C16] p-[1px]">
                        <div class="grow-x" style="width:${qPct}%;background:#64748B"></div>
                        <div class="grow-x" style="width:${sPct}%;background:#38BDF8"></div>
                        <div class="grow-x" style="width:${fPct}%;background:#0090D0"></div>
                    </div>
                </div>
                <div class="flex items-center justify-between pt-2.5 border-t border-[#1E2E4A]">
                    <span class="label">Vorm laatste 5</span>
                    <div class="flex items-center gap-1">${p1.last5Feature.map(r => positionBadge(r)).join('')}</div>
                </div>
            </div>
            <div class="watermark">01</div>
        </button>
    `;

    const runner = (d, i) => d ? `
        <button type="button" data-nav="driver" data-param="${esc(d.id)}" style="${heroBackground(d.color, false)}"
            class="text-left card interactive cut p-4 flex flex-col justify-between gap-3">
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
                <span class="label">Vorm (5)</span>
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
        <div class="lg:col-span-7 card cut-dual speed-stripes p-5 sm:p-6 flex flex-col justify-between gap-5 overflow-hidden" style="${heroBackground(t1.color, true)}">
            <div class="relative z-10 flex items-start justify-between gap-3">
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 bg-[#0090D0] text-white mono text-[10px] font-bold tracking-widest uppercase cut-sm">P1 · Constructeur</span>
                        ${teamTag(t1.name)}
                    </div>
                    <h3 class="f2-name text-3xl sm:text-4xl mt-2.5 truncate">${esc(t1.name)}</h3>
                    <div class="mono text-xs text-[#A9B6C9] mt-1">${t1.wins} wins · ${t1.podiums} podiums · ${t1.poles} poles</div>
                </div>
                <div class="text-right shrink-0">
                    <div class="display-xl text-5xl sm:text-6xl">${t1.points}</div>
                    <div class="mono text-[11px] font-bold accent mt-1.5">LEIDER</div>
                </div>
            </div>
            <div class="relative z-10 space-y-2">
                <div class="mono text-xs font-bold text-[#CBD5E1]">${teamDriverLine(t1, { full: true })}</div>
                <div class="flex h-2 gap-[2px] w-full bg-[#070C16]">
                    <div class="grow-x" style="width:${d1Pct}%;background:${t1.color}"></div>
                    <div class="grow-x" style="width:${100 - d1Pct}%;background:${t1.color};opacity:0.35"></div>
                </div>
            </div>
            <div class="watermark">01</div>
        </div>
    `;

    const runner = (t, i) => t ? `
        <div class="card cut p-4 flex flex-col justify-between gap-3" style="${heroBackground(t.color, false)}">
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
    return pos === 1 ? 'accent' : pos <= 3 ? 'text-[#F1F5F9]' : 'text-[#8B9AB3]';
}

function driverRow(d, i, maxPts) {
    const pos = i + 1;
    const pct = Math.max(3, Math.round(d.points / maxPts * 100));
    return `
        <button type="button" data-nav="driver" data-param="${esc(d.id)}"
            class="w-full text-left card interactive cut-sm px-3.5 py-2.5 flex items-center justify-between gap-3 group">
            <div class="flex items-center gap-3 min-w-0 flex-1">
                <span class="w-7 text-center f2-name text-lg tabular ${rankClass(pos)}">${pos}</span>
                ${teamTag(d.team)}
                <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                        <span class="f2-name text-[17px] group-hover:text-[#38BDF8] transition-colors truncate">${esc(d.name)}</span>
                        <span class="mono text-[10.5px] text-[#8B9AB3] hidden sm:inline">#${d.number}</span>
                    </div>
                    <div class="h-1 max-w-[180px] bg-[#070C16] overflow-hidden mt-1.5"><div class="h-full grow-x" style="width:${pct}%;background:${d.color}"></div></div>
                </div>
            </div>
            <div class="flex items-center gap-4 shrink-0">
                <div class="hidden md:flex items-center gap-1" title="Vorm laatste 5 feature races">${d.last5Feature.map(r => positionBadge(r)).join('')}</div>
                <div class="text-right w-16">
                    <div class="f2-name text-2xl tabular leading-none">${d.points}</div>
                    <div class="mono text-[10.5px] ${pos === 1 ? 'accent font-bold' : 'text-[#8B9AB3]'} mt-1">${pos === 1 ? 'LEIDER' : `-${maxPts - d.points}`}</div>
                </div>
            </div>
        </button>
    `;
}

function teamRow(t, i, maxPts) {
    const pos = i + 1;
    const pct = Math.max(5, Math.round(t.points / maxPts * 100));
    const [d1] = t.drivers;
    const d1Share = d1 && t.points > 0 ? Math.round(d1.points / t.points * pct) : Math.round(pct / 2);
    return `
        <div class="card cut-sm px-3.5 py-3 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0 flex-1">
                <span class="w-7 text-center f2-name text-lg tabular ${rankClass(pos)}">${pos}</span>
                ${teamTag(t.name)}
                <div class="min-w-0 flex-1">
                    <div class="f2-name text-[17px] truncate">${esc(t.name)}</div>
                    <div class="flex items-center gap-2 mt-1">
                        <div class="h-1.5 flex-1 max-w-[180px] bg-[#070C16] flex gap-[2px]">
                            <div class="h-full grow-x" style="width:${d1Share}%;background:${t.color}"></div>
                            ${t.drivers.length > 1 ? `<div class="h-full grow-x" style="width:${Math.max(2, pct - d1Share)}%;background:${t.color};opacity:0.35"></div>` : ''}
                        </div>
                        <span class="mono text-[11px] text-[#A9B6C9] truncate">${teamDriverLine(t)}</span>
                    </div>
                </div>
            </div>
            <div class="flex items-center gap-4 shrink-0">
                <div class="hidden sm:flex items-center gap-2 mono text-xs text-[#A9B6C9]"><span>${t.wins}W</span><span>${t.podiums}P</span></div>
                <div class="text-right w-16">
                    <div class="f2-name text-2xl tabular leading-none">${t.points}</div>
                    <div class="mono text-[10.5px] ${pos === 1 ? 'accent font-bold' : 'text-[#8B9AB3]'} mt-1">${pos === 1 ? 'LEIDER' : `-${maxPts - t.points}`}</div>
                </div>
            </div>
        </div>
    `;
}

function chartFrame(W, H, padL, padR, padT, padB) {
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const n = ROUNDS.length;
    const getX = (i) => padL + (n > 1 ? i / (n - 1) : 0.5) * plotW;
    const xLabels = ROUNDS.map((r, i) => `<text x="${getX(i)}" y="${H - 8}" text-anchor="middle" fill="#8B9AB3" font-family="JetBrains Mono, monospace" font-size="9">R${r.round}</text>`).join('');
    return { plotW, plotH, getX, xLabels };
}

// Labels aan het eind van de lijnen, zo verschoven dat ze niet over elkaar vallen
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

function renderDriversChart(drivers) {
    const top6 = drivers.slice(0, 6);
    const W = 520, H = 250, padL = 34, padR = 52, padT = 16, padB = 26;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const maxPts = Math.max(10, ...top6.flatMap(d => d.pointsHistory)) * 1.08;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const step = Math.max(20, Math.ceil(maxPts / 5 / 10) * 10);

    const yGrid = [];
    for (let v = 0; v <= maxPts; v += step) {
        yGrid.push(`
            <line x1="${padL}" y1="${getY(v)}" x2="${W - padR}" y2="${getY(v)}" stroke="#1E2E4A" stroke-width="1"/>
            <text x="${padL - 6}" y="${getY(v) + 3}" text-anchor="end" fill="#8B9AB3" font-family="JetBrains Mono, monospace" font-size="9">${v}</text>
        `);
    }

    const last = ROUNDS.length - 1;
    const labels = spreadLabels(
        top6.map(d => ({ d, y: getY(d.pointsHistory[last] ?? 0) + 3 })),
        11, padT + 4, padT + plotH + 3
    );

    const lines = top6.map(d => {
        const points = d.pointsHistory.map((p, i) => `${getX(i).toFixed(1)},${getY(p).toFixed(1)}`).join(' ');
        const label = labels.find(l => l.d === d);
        return `
            <g class="chart-series cursor-pointer" data-series="${esc(d.id)}" data-label="${esc(`${d.name} · ${d.points} PTS`)}" data-nav="driver" data-param="${esc(d.id)}">
                <polyline fill="none" stroke="transparent" stroke-width="14" points="${points}"/>
                <polyline class="chart-line" fill="none" stroke="${d.color}" stroke-width="2.5" ${d.isSecond ? 'stroke-dasharray="5 4"' : ''} points="${points}"/>
                ${last >= 0 ? `<circle cx="${getX(last)}" cy="${getY(d.pointsHistory[last])}" r="3.5" fill="${d.color}"/>` : ''}
                <text x="${getX(last) + 9}" y="${label.y.toFixed(1)}" fill="${d.color}" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="11">${esc(d.short)}</text>
            </g>
        `;
    }).join('');

    const readout = `TOP ${top6.length} · R01 → R${twoDigits(ROUNDS.length)}`;
    return `
        <div class="chart-wrap card cut p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-xl">Kampioenschapsverloop</h2>
                <span data-readout="${esc(readout)}" class="mono text-[11px] font-bold accent truncate">${esc(readout)}</span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid.join('')}${xLabels}<g class="chart-reveal">${lines}</g></svg>
        </div>
    `;
}

function renderTeamsChart(teams) {
    const W = 520, H = 260, padL = 34, padR = 52, padT = 16, padB = 26;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const n = Math.max(2, teams.length);
    const getY = (rank) => padT + ((rank - 1) / (n - 1)) * plotH;
    const last = ROUNDS.length - 1;

    const yGrid = [...new Set([1, Math.ceil(n / 2), n])].map(rank => `
        <line x1="${padL}" y1="${getY(rank)}" x2="${W - padR}" y2="${getY(rank)}" stroke="#1E2E4A" stroke-width="1"/>
        <text x="${padL - 6}" y="${getY(rank) + 3}" text-anchor="end" fill="#8B9AB3" font-family="JetBrains Mono, monospace" font-size="9">P${rank}</text>
    `).join('');

    const lines = teams.map(t => {
        const points = t.rankHistory.map((rank, i) => `${getX(i).toFixed(1)},${getY(rank).toFixed(1)}`).join(' ');
        const endY = getY(t.rankHistory[last] ?? t.rank);
        return `
            <g class="chart-series" data-series="${esc(t.id)}" data-label="${esc(`P${t.rank} · ${t.name}`)}">
                <polyline fill="none" stroke="transparent" stroke-width="14" points="${points}"/>
                <polyline class="chart-line" fill="none" stroke="${t.color}" stroke-width="2.2" points="${points}"/>
                <text x="${getX(last) + 9}" y="${(endY + 3).toFixed(1)}" fill="${t.color}" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="11">${esc(t.code)}</text>
            </g>
        `;
    }).join('');

    const readout = `P1 → P${teams.length}`;
    return `
        <div class="chart-wrap card cut p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-xl">Teamposities</h2>
                <span data-readout="${esc(readout)}" class="mono text-[11px] font-bold accent truncate">${esc(readout)}</span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none">${yGrid}${xLabels}<g class="chart-reveal">${lines}</g></svg>
        </div>
    `;
}

// ============================================================================
// 8. WEERGAVE: WEEKENDEN
// ============================================================================

// Gat naar de winnaar (of pole), of het aantal ronden achter
function intervalText(result, leader, isQuali) {
    if (!isFinished(result)) return `<span class="tag-bad">${esc(result.status)}</span>`;
    if (result === leader) {
        return `<span class="accent font-bold">${esc(isQuali ? result.best_lap_time : result.total_race_time)}</span>`;
    }
    if (isQuali) {
        const gap = (parseTime(result.best_lap_time) ?? 0) - (parseTime(leader.best_lap_time) ?? 0);
        return gap > 0 ? `+${(gap / 1000).toFixed(3)}` : esc(result.best_lap_time);
    }
    const lapsDown = leader.num_laps - result.num_laps;
    if (lapsDown > 0) return `+${lapsDown} ${lapsDown === 1 ? 'ronde' : 'ronden'}`;
    const gap = (parseTime(result.total_race_time) ?? 0) - (parseTime(leader.total_race_time) ?? 0);
    return gap > 0 ? `+${(gap / 1000).toFixed(3)}` : esc(result.total_race_time);
}

function pointsText(points) {
    return `<span class="f2-name text-base tabular ${points > 0 ? 'accent' : 'text-[#8B9AB3]'}">${points > 0 ? `+${points}` : '0'}</span>`;
}

// Desktop: strakke tabel zoals een timing tower op tv
function renderTower(results, ctx) {
    const { isQuali, leader, fastest, gainOf } = ctx;
    const th = (text, align = 'left') => `<div class="label text-${align}">${text}</div>`;

    const head = isQuali
        ? [th('Pos'), th('Coureur'), th('#', 'right'), th('Banden'), th('Rondetijd', 'right'), th('Gat', 'right'), th('Pnt', 'right')]
        : [th('Pos'), th('+/–'), th('Coureur'), th('#', 'right'), th('Banden'), th('Snelste', 'right'), th('Tijd / gat', 'right'), th('Pnt', 'right')];

    const rows = results.map((r, i) => {
        const isFastest = fastest && r === fastest;
        const lap = `<span class="mono text-xs ${isFastest ? 'fastest' : 'text-[#CBD5E1]'}">${esc(r.best_lap_time)}</span>`;
        const name = `
            <div class="flex items-center gap-2.5 min-w-0">
                ${teamTag(r.team_name)}
                <span class="f2-name text-[15px] truncate transition-colors">${esc(r.driver_name)}</span>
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
        <div class="tower ${isQuali ? 'is-quali' : ''} cut">
            <div class="tower-head">${head.join('')}</div>
            ${rows}
        </div>
    `;
}

// Mobiel: compacte kaarten
function renderResultCards(results, ctx) {
    const { isQuali, leader, fastest, gainOf } = ctx;
    return results.map((r, i) => {
        const isFastest = fastest && r === fastest;
        return `
            <button type="button" data-nav="driver" data-param="${esc(r.driver_name)}" style="--i:${i}"
                class="w-full text-left card interactive cut-sm p-3 block row-in">
                <div class="flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="tower-pos ${r.position === 1 ? 'p1' : ''}">${r.position}</span>
                        ${teamTag(r.team_name)}
                        <div class="min-w-0">
                            <div class="flex items-center gap-2">
                                <span class="f2-name text-[15px] truncate">${esc(r.driver_name)}</span>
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
                <div class="mt-2 pt-2 border-t border-[#1E2E4A] flex items-center justify-between">
                    <div>${tyreStrategy(r.tyre_stints)}</div>
                    <div class="mono text-[11px]"><span class="text-[#8B9AB3] mr-1">FL</span><span class="${isFastest ? 'fastest' : 'text-[#CBD5E1]'}">${esc(r.best_lap_time)}</span></div>
                </div>
            </button>
        `;
    }).join('');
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

    const center = `
        <span class="mono text-xs font-bold accent">R${twoDigits(round.round)}/${twoDigits(ROUNDS.length)}</span>
        <span class="f2-name text-xl sm:text-2xl truncate">${esc(round.name)}</span>
    `;

    const roundPicker = state.roundPickerOpen ? `
        <div class="card cut p-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            ${ROUNDS.map(r => {
                const active = r.slug === round.slug;
                return `
                    <button type="button" data-nav="weekend" data-param="${esc(r.slug)}"
                        class="p-2.5 text-left border cut-sm transition-colors cursor-pointer ${active ? 'bg-[#0090D0]/25 border-[#38BDF8]' : 'bg-[#142035] border-[#1E2E4A] hover:border-[#38BDF8]/60'}">
                        <div class="flex items-center justify-between">
                            <span class="mono text-[10.5px] font-bold ${active ? 'accent' : 'text-[#8B9AB3]'}">R${twoDigits(r.round)}</span>
                            <span class="w-10 h-7 ${active ? 'accent' : 'text-[#8B9AB3]'}">${trackSvg(r.name, { strokeWidth: 22 })}</span>
                        </div>
                        <div class="f2-name text-base mt-1 truncate">${esc(r.name)}</div>
                    </button>
                `;
            }).join('')}
        </div>
    ` : '';

    const lapsOf = (key) => round.sessions[key].find(r => r.position === 1)?.num_laps;
    const lapInfo = [['sprint', 'Sprint'], ['race', 'Feature']]
        .filter(([key]) => lapsOf(key))
        .map(([key, label]) => `${label} <span class="mono text-[#F1F5F9]">${lapsOf(key)}L</span>`)
        .join(' · ');

    const hero = `
        <div class="card cut-dual speed-stripes p-5 sm:p-6 overflow-hidden">
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <div class="lg:col-span-8 space-y-4">
                    <div>
                        <span class="chip cut-sm">Ronde ${round.round} van ${ROUNDS.length}</span>
                        <h1 class="text-4xl sm:text-6xl mt-2.5">${esc(round.name)}</h1>
                        ${lapInfo ? `<p class="text-sm text-[#A9B6C9] mt-1.5">${lapInfo}</p>` : ''}
                    </div>
                    <div class="segmented grid-cols-3 cut-sm max-w-md">
                        ${SESSIONS.map(s => `
                            <button type="button" data-action="session" data-value="${s.key}" class="${state.sessionTab === s.key ? 'is-active' : ''}"
                                ${round.sessions[s.key].length ? '' : 'disabled title="Geen uitslag voor deze sessie"'}>${s.label}</button>
                        `).join('')}
                    </div>
                </div>
                <div class="lg:col-span-4 card-2 cut p-3.5">
                    <div class="flex items-center justify-between">
                        <span class="label">Circuit</span>
                        <span class="inline-flex items-center gap-1.5 mono text-[10.5px] font-bold text-[#CBD5E1]">
                            <span class="w-2 h-2 rounded-full bg-[#38BDF8]"></span>Start / finish
                        </span>
                    </div>
                    <div class="h-36 sm:h-40 flex items-center justify-center accent drop-shadow-[0_0_16px_rgba(0,144,208,0.35)] my-1">
                        ${trackSvg(round.name, { strokeWidth: 11, withStartFinish: true }) || '<span class="label">Geen circuitvorm</span>'}
                    </div>
                </div>
            </div>
        </div>
    `;

    const driverCard = (label, result, value, valueClass, sub) => result
        ? `
            <button type="button" data-nav="driver" data-param="${esc(result.driver_name)}" class="text-left card interactive cut p-4 min-h-[108px] flex flex-col">
                <div class="w-7 h-0.5 bg-[#0090D0] mb-2"></div>
                <div class="label">${label}</div>
                <div class="${valueClass} mt-1.5 truncate">${esc(value)}</div>
                <div class="flex items-center gap-2 mt-auto pt-1 min-w-0">${teamTag(result.team_name)}<span class="mono text-[11px] font-semibold text-[#A9B6C9] truncate">${esc(sub)}</span></div>
            </button>`
        : statCard(label, '-');

    const finishers = results.filter(isFinished).length;
    const highlights = `
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
            ${driverCard(isQuali ? 'Pole position' : 'Winnaar', leader, leader?.driver_name, 'f2-name text-2xl sm:text-[26px]', leader?.team_name)}
            ${driverCard('Pole tijd', pole, pole?.best_lap_time, 'mono text-xl sm:text-2xl font-bold accent', pole?.driver_name)}
            ${driverCard('Snelste ronde', fastest, fastest?.best_lap_time, 'mono text-xl sm:text-2xl fastest', fastest?.driver_name)}
            ${mover
                ? driverCard('Grootste stijger', mover, `▲ ${maxGain}`, 'display-xl text-4xl text-[#34D399]', mover.driver_name)
                : statCard('Finishers', `${finishers}/${results.length}`, { sub: 'Geklasseerd' })}
        </div>
    `;

    const ctx = { isQuali, leader, fastest, gainOf };

    return `
        <div class="space-y-5">
            ${stepper('step-weekend', 'toggle-rounds', center, state.roundPickerOpen)}
            ${roundPicker}
            ${hero}
            ${results.length ? highlights : ''}
            <div class="space-y-2">
                <h2 class="section-heading mb-2">Uitslag · ${esc(sessionLabel(state.sessionTab))}</h2>
                ${results.length ? `
                    <div class="hidden md:block">${renderTower(results, ctx)}</div>
                    <div class="md:hidden space-y-2">${renderResultCards(results, ctx)}</div>
                ` : emptyCard('Geen uitslag voor deze sessie.')}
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
        <span class="mono text-xs font-bold accent">P${d.rank} · #${d.number}</span>
        <span class="f2-name text-xl sm:text-2xl truncate">${esc(d.name)}</span>
    `;

    const picker = state.driverPickerOpen ? `
        <div class="card cut p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            ${[...STATS.drivers].sort((a, b) => a.number - b.number).map(drv => {
                const active = drv.id === d.id;
                return `
                    <button type="button" data-nav="driver" data-param="${esc(drv.id)}"
                        class="p-2.5 text-left border cut-sm flex items-center gap-2.5 transition-colors cursor-pointer ${active ? 'bg-[#0090D0]/25 border-[#38BDF8]' : 'bg-[#142035] border-[#1E2E4A] hover:border-[#38BDF8]/60'}">
                        ${teamTag(drv.team)}
                        <div class="min-w-0">
                            <div class="f2-name text-sm truncate">#${drv.number} ${esc(drv.name)}</div>
                            <div class="mono text-[10.5px] text-[#A9B6C9]">P${drv.rank} · ${drv.points} PTS</div>
                        </div>
                    </button>
                `;
            }).join('')}
        </div>
    ` : '';

    const hero = `
        <div class="card cut-dual speed-stripes p-5 sm:p-6 overflow-hidden" style="${heroBackground(d.color, true)}">
            <div class="display-xl text-[110px] sm:text-[150px] text-white/[0.05] absolute right-4 -bottom-3 pointer-events-none select-none">#${d.number}</div>
            <div class="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <div class="flex items-center gap-2">
                        ${teamTag(d.team)}
                        <span class="mono text-xs font-bold uppercase tracking-[0.14em] text-[#CBD5E1]">${esc(d.team)} · #${d.number}</span>
                    </div>
                    <h1 class="text-4xl sm:text-6xl mt-2">${esc(d.name)}</h1>
                </div>
                <div class="card-2 cut-sm px-5 py-3 self-start sm:self-auto">
                    <div class="label">Totaal seizoen</div>
                    <div class="display-xl text-4xl accent mt-1">${d.points} <span class="mono not-italic text-xs text-[#A9B6C9]">PTS</span></div>
                </div>
            </div>
        </div>
    `;

    const stats = [
        ['Kampioenschap', `P${d.rank}`, 'accent'],
        ['Gat leider', d.rank === 1 ? 'Leider' : `-${leaderPts - d.points}`],
        ['Gat boven', d.rank === 1 ? '-' : `-${abovePts - d.points}`],
        ['Beste finish', d.bestFinish < 99 ? `P${d.bestFinish}` : '-'],
        ['Wins', d.wins, 'text-[#34D399]'],
        ['Podiums', d.podiums],
        ['Poles', d.poles],
        ['Snelste ronden', d.fastestLaps, 'fastest'],
        ['Gem. totaal', average(d.allFinishes)],
        ['Gem. sprint', average(d.sprintFinishes)],
        ['Gem. feature', average(d.featureFinishes)],
        ['DNF\'s', d.dnfs, d.dnfs > 0 ? 'text-[#FF5A52]' : '']
    ].map(([label, value, color = '']) => `
        <div class="card cut-sm p-3">
            <div class="label">${label}</div>
            <div class="f2-name text-2xl sm:text-[28px] mt-1 tabular ${color || 'text-[#F1F5F9]'}">${esc(value)}</div>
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
                <title>${esc(rd.name)}: ${rd.totalPts} punten</title>
                <rect x="${x}" y="${padT}" width="${w}" height="${barH - padT - padB}" fill="#142035"/>
                <rect class="grow-y" style="--i:${i}" x="${x}" y="${y}" width="${w}" height="${h}" fill="${d.color}"/>
                <text x="${x + w / 2}" y="${y - 5}" text-anchor="middle" fill="#F1F5F9" font-family="JetBrains Mono, monospace" font-weight="700" font-size="9">${rd.totalPts}</text>
                <text x="${x + w / 2}" y="${barH - 7}" text-anchor="middle" fill="#8B9AB3" font-family="JetBrains Mono, monospace" font-size="9">R${rd.round}</text>
            </g>
        `;
    }).join('');

    // Teamgenotenduel
    const teammate = STATS.drivers.find(x => x.team === d.team && x.id !== d.id);
    let duel = `<p class="text-sm text-[#A9B6C9]">Geen teamgenoot gevonden in ${esc(d.team)}.</p>`;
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
            ${bar('Qualifying', count('qualifying'))}
            ${bar('Sprint', count('sprint'))}
            ${bar('Feature', count('race'))}
            ${bar('Totaalpunten', [d.points, teammate.points])}
        `;
    }

    const seasonLog = d.roundDetails.map(rd => `
        <button type="button" data-nav="weekend" data-param="${esc(rd.slug)}"
            class="w-full text-left card interactive cut-sm p-3 flex items-center justify-between gap-3 group">
            <div class="flex items-center gap-3 min-w-0">
                <span class="mono text-xs font-bold accent">R${twoDigits(rd.round)}</span>
                <span class="f2-name text-[17px] group-hover:text-[#38BDF8] truncate">${esc(rd.name)}</span>
            </div>
            <div class="flex items-center gap-2 sm:gap-3 shrink-0">
                <div class="flex items-center gap-1" title="Qualifying / Sprint / Feature">
                    ${positionBadge(rd.q, { prefix: 'P' })}${positionBadge(rd.s, { prefix: 'P' })}${positionBadge(rd.f, { prefix: 'P' })}
                </div>
                <span class="f2-name text-xl w-12 text-right tabular ${rd.totalPts > 0 ? 'accent' : 'text-[#8B9AB3]'}">+${rd.totalPts}</span>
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
                <div class="lg:col-span-7 card cut p-4 sm:p-5 space-y-3">
                    <div class="flex items-center justify-between">
                        <h2 class="text-xl">Punten per weekend</h2>
                        <span class="label">Klik op een balk</span>
                    </div>
                    <svg viewBox="0 0 ${barW} ${barH}" class="w-full h-auto select-none">${bars}</svg>
                </div>
                <div class="lg:col-span-5 card cut p-4 sm:p-5 space-y-3.5">
                    <div class="flex items-center justify-between gap-2">
                        <h2 class="text-xl">Teamgenotenduel</h2>
                        ${teammate ? `<button type="button" data-nav="driver" data-param="${esc(teammate.id)}" class="mono text-xs font-bold accent hover:underline cursor-pointer">${esc(d.short)} vs ${esc(teammate.short)} →</button>` : ''}
                    </div>
                    <div class="space-y-3">${duel}</div>
                </div>
            </div>

            <div class="space-y-2">
                <h2 class="section-heading mb-2">Seizoensuitslagen (Q · S · F)</h2>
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

    // Animaties alleen als de inhoud echt wisselt, niet bij het openklappen van een kiezer
    const renderKey = [state.view, state.champMode, state.weekendSlug, state.sessionTab, state.driverId].join('|');
    viewport.classList.toggle('animate', renderKey !== lastRenderKey);
    lastRenderKey = renderKey;

    // Deelbare link, bijv. #weekend/melbourne. Na het renderen, zodat een onbekende naam al vervangen is.
    const hashParam = state.view === 'weekend' ? state.weekendSlug : state.view === 'driver' ? state.driverId : null;
    history.replaceState(null, '', `#${state.view}${hashParam ? '/' + encodeURIComponent(hashParam) : ''}`);
}

// Tabelrijen in de timing tower ook met Enter te openen
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const row = event.target.closest?.('.tower-row[data-nav]');
    if (row) navigate(row.dataset.nav, row.dataset.param);
});

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const { championship, rounds } = await loadSeason();
        ROUNDS = rounds;
        STATS = buildStats(championship, rounds);

        const latest = ROUNDS[ROUNDS.length - 1];
        state.weekendSlug = latest?.slug ?? null;
        state.driverId = STATS.drivers[0]?.id ?? null;

        if (latest) {
            document.getElementById('headerRound').textContent = `R${twoDigits(latest.round)} ${latest.name}`;
            document.getElementById('headerLatest').dataset.param = latest.slug;
        }

        readHash();
        window.addEventListener('hashchange', readHash);
    } catch (error) {
        console.error(error);
        document.getElementById('appViewport').innerHTML = `
            <div class="card cut p-6 space-y-2">
                <h2 class="text-2xl text-[#FF5A52]">Data kon niet geladen worden</h2>
                <p class="text-sm text-[#A9B6C9]">${esc(error.message)}</p>
                <p class="text-sm text-[#A9B6C9]">Staan de bestanden in <span class="mono">json/</span>? Die maakt de receiver na elke opgeslagen sessie.</p>
            </div>
        `;
    }
});
