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

const VIEWS = ['raceweek', 'championship', 'weekend', 'drivers', 'driver', 'team', 'h2h'];

const state = {
    view: 'raceweek',          // one of VIEWS; 'championship' is the Season page
    raceweekSlug: null,        // round shown on the Race week page
    seasonSlug: null,          // round selected on the Season timeline
    champMode: 'drivers',      // 'drivers' | 'teams'
    chartLimit: 6,             // 6 | 10 | 99
    pinnedSeries: null,        // driver or team id pinned in the chart
    weekendSlug: null,
    sessionTab: 'race',        // 'qualifying' | 'sprint' | 'race'
    driverId: null,
    driversGroup: 'standings', // Drivers grid: 'standings' | 'teams'
    teamId: null,              // team name on the team page
    h2hA: null,                // driver ids on the Head to Head page
    h2hB: null,
    h2hPicker: null            // null | 'a' | 'b': which side's picker is open
};

// Set when the Season timeline moves, so the standings rows slide to their new place
let flipPending = false;

function firstSessionWithResults(round) {
    return ['race', 'sprint', 'qualifying'].find(key => round.sessions[key].length > 0) ?? 'race';
}

function navigate(view, param = null, param2 = null) {
    state.view = view;
    state.h2hPicker = null;

    if (view === 'weekend' && param) {
        state.weekendSlug = param;
        const round = ROUNDS.find(r => r.slug === param);
        if (round) state.sessionTab = firstSessionWithResults(round);
    }
    if (view === 'driver' && param) state.driverId = param;
    if (view === 'team' && param) state.teamId = param;
    if (view === 'raceweek' && param) state.raceweekSlug = param;
    if (view === 'championship' && param) state.seasonSlug = param;
    if (view === 'h2h') {
        if (param) state.h2hA = param;
        if (param2) state.h2hB = param2;
    }

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function readHash() {
    const [view, param, param2] = location.hash.replace(/^#/, '').split('/');
    if (VIEWS.includes(view)) {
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
        navigate(el.dataset.nav, el.dataset.param ?? null, el.dataset.param2 ?? null);
        return;
    }

    const value = el.dataset.value;
    switch (el.dataset.action) {
        case 'champ-mode':
            state.champMode = value;
            state.pinnedSeries = null;
            render();
            break;
        case 'drivers-group':
            state.driversGroup = value;
            render();
            break;
        case 'season-round':
            state.seasonSlug = value;
            flipPending = true;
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
        case 'step-driver': {
            const list = STATS.drivers;
            const i = list.findIndex(d => d.id === state.driverId);
            navigate('driver', list[(i + Number(value) + list.length) % list.length].id);
            break;
        }
        case 'step-team': {
            const list = STATS.teams;
            const i = list.findIndex(t => t.id === state.teamId);
            navigate('team', list[(i + Number(value) + list.length) % list.length].id);
            break;
        }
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

// Table rows that act as links can also be opened with Enter
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const row = event.target.closest?.('[role="link"][data-nav]');
    if (row) navigate(row.dataset.nav, row.dataset.param, row.dataset.param2 ?? null);
});

function syncNavHighlight() {
    // A weekend's full classification belongs under Race week, a driver profile under Drivers, a team under Season
    const section = { weekend: 'raceweek', driver: 'drivers', team: 'championship' }[state.view] ?? state.view;
    document.querySelectorAll('[data-nav-item]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.navItem === section);
    });
}

// ============================================================================
// 6. VIEW: RACE WEEK
// ============================================================================

const FR_INK = '#0E0E10';

function frLuminance(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Ink or white text on a team colour, whichever has the most contrast
function frOnColor(hex) {
    const l = frLuminance(hex);
    return (l + 0.05) / (frLuminance(FR_INK) + 0.05) >= 1.05 / (l + 0.05) ? FR_INK : '#FFFFFF';
}

function frTeamVars(teamName) {
    const color = teamColor(teamName);
    return `--team:${color};--on-team:${frOnColor(color)}`;
}

function frTeam(teamName) {
    return `<span class="fr-team" style="${frTeamVars(teamName)}" title="${esc(teamName)}">${esc(teamCode(teamName))}</span>`;
}

// Names arrive in mixed case ("BORNINKHOF", "Sebastiaan"). In running text, all-caps names read as shouting.
function frProse(name) {
    const text = String(name ?? '');
    return text === text.toUpperCase()
        ? text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase())
        : text;
}

// "a", "a and b", "a, b and c"
function frJoin(parts) {
    return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

// Championship order after round index i, from the running points. Ties keep the order of the current standings.
function standingsAfter(i) {
    if (i < 0) return [];
    return STATS.drivers
        .map(d => ({ d, pts: d.pointsHistory[i] ?? 0 }))
        .sort((a, b) => b.pts - a.pts || a.d.rank - b.d.rank)
        .map((row, k) => ({ ...row, pos: k + 1 }));
}

// Gap to the winner as plain text: "+2.509s", "+1 lap", "DNF"
function frGap(result, winner) {
    if (!isFinished(result)) return statusLabel(result.status);
    if (result === winner) return result.total_race_time;
    const lapsDown = winner.num_laps - result.num_laps;
    if (lapsDown > 0) return `+${lapsDown} ${lapsDown === 1 ? 'lap' : 'laps'}`;
    const gap = (parseTime(result.total_race_time) ?? 0) - (parseTime(winner.total_race_time) ?? 0);
    return gap > 0 ? `+${(gap / 1000).toFixed(3)}s` : result.total_race_time;
}

// Two-part headline: who won, and what it did to the championship
function raceWeekHeadline(round, winner, after, before) {
    const first = winner ? `${winner.driver_name} wins at ${round.name}` : `${round.name} is in the books`;
    if (after.length < 2) return { first, second: '' };

    const leader = after[0];
    const gap = leader.pts - after[1].pts;
    const hadLeader = before.length > 1 && before[0].pts > 0;
    const prevGap = hadLeader ? before[0].pts - before[1].pts : null;

    let second;
    if (!hadLeader) second = `${leader.d.name} leads the championship`;
    else if (before[0].d.id !== leader.d.id) second = `${leader.d.name} takes the championship lead`;
    else if (gap > prevGap && winner?.driver_name === leader.d.id) second = `lead grows to ${gap} points`;
    else if (gap > prevGap) second = `${leader.d.name} extends the lead to ${gap} points`;
    else if (gap < prevGap) second = `${leader.d.name}'s lead cut to ${gap} points`;
    else second = `${leader.d.name} still ${gap} points clear`;
    return { first, second };
}

function frMove(move, hasBefore) {
    if (!hasBefore) return '<span></span>';
    if (move > 0) return `<span class="fr-row__move fr-gain" aria-label="Up ${move}">▲${move}</span>`;
    if (move < 0) return `<span class="fr-row__move fr-loss" aria-label="Down ${-move}">▼${-move}</span>`;
    return '<span class="fr-row__move is-flat" aria-label="No change">–</span>';
}

// One "what changed" item; links to the driver when there is one.
// secondary items are left out on small screens, where the list would otherwise get long.
function frChange({ label, value, unit = '', valueClass = '', driver = null, detail = '', secondary = false }) {
    const tag = driver ? 'button' : 'div';
    const attrs = driver ? ` type="button" data-nav="driver" data-param="${esc(driver.id)}"` : '';
    return `
        <${tag}${attrs} class="fr-change ${secondary ? 'hide-sm' : ''}">
            <span class="fr-kicker">${esc(label)}</span>
            <span class="fr-change__value ${valueClass}">${esc(value)}${unit ? `<small>${esc(unit)}</small>` : ''}</span>
            ${driver ? `<span class="fr-change__who">${frTeam(driver.team)}<span class="fr-ellipsis">${esc(frProse(driver.name))}</span></span>` : ''}
            ${detail ? `<span class="fr-change__detail">${esc(detail)}</span>` : ''}
        </${tag}>
    `;
}

function renderRaceWeekView() {
    if (!ROUNDS.length) return '<p class="fr-empty">No race weekends yet. As soon as the receiver saves a session, the race week appears here.</p>';

    let i = ROUNDS.findIndex(r => r.slug === state.raceweekSlug);
    if (i < 0) i = ROUNDS.length - 1;
    const round = ROUNDS[i];
    state.raceweekSlug = round.slug;

    const { qualifying: quali, sprint, race: feature } = round.sessions;
    const mainRace = feature.length ? feature : sprint;
    const mainLabel = feature.length ? 'feature race' : 'sprint';
    const winner = mainRace.find(r => r.position === 1) ?? null;
    const after = standingsAfter(i);
    const before = standingsAfter(i - 1);
    const hasBefore = before.length > 0;
    const posBefore = new Map(before.map(row => [row.d.id, row.pos]));
    const head = raceWeekHeadline(round, winner, after, before);

    // Pick any race week
    const strip = `
        <nav class="fr-rounds" aria-label="Race weeks">
            ${ROUNDS.map(r => {
                const active = r.slug === round.slug;
                return `
                    <button type="button" class="fr-round ${active ? 'is-active' : ''}" data-nav="raceweek" data-param="${esc(r.slug)}" ${active ? 'aria-current="page"' : ''}>
                        <span class="fr-round__num">R${twoDigits(r.round)}</span>
                        <span class="fr-round__name">${esc(r.name)}</span>
                    </button>
                `;
            }).join('')}
        </nav>
    `;

    // Standfirst: the rest of the weekend in two sentences
    const pole = quali.find(r => r.position === 1);
    const sprintWinner = sprint.find(r => r.position === 1);
    const runnerUp = mainRace.find(r => r.position === 2);
    const fastest = fastestResult(mainRace);
    const sentences = [];
    if (winner) {
        const margin = runnerUp && isFinished(runnerUp) ? frGap(runnerUp, winner) : '';
        const by = margin.startsWith('+') ? ` by ${esc(margin.slice(1))}` : '';
        sentences.push(`<strong>${esc(frProse(winner.driver_name))}</strong> won the ${mainLabel}${by}.`);
    }
    const extra = [];
    if (feature.length && sprintWinner) extra.push(`the sprint went to <strong>${esc(frProse(sprintWinner.driver_name))}</strong>`);
    if (pole) extra.push(`pole to <strong>${esc(frProse(pole.driver_name))}</strong> with a ${esc(pole.best_lap_time)}`);
    if (fastest) extra.push(`<strong>${esc(frProse(fastest.driver_name))}</strong> set the fastest lap`);
    if (extra.length) {
        const text = frJoin(extra);
        sentences.push(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`);
    }

    const track = trackSvg(round.name, { strokeWidth: 6 });
    const hero = `
        <header class="fr-hero">
            <div>
                <p class="fr-hero__kicker fr-kicker">
                    <span>Race week</span>
                    <span class="is-round">Round ${round.round} of ${ROUNDS.length}</span>
                    <span>${esc(round.name)}</span>
                </p>
                <h1 class="fr-headline">${esc(head.first)}${head.second ? `,<span class="fr-headline__second">${esc(head.second)}</span>` : ''}</h1>
                ${sentences.length ? `<p class="fr-standfirst">${sentences.join(' ')}</p>` : ''}
            </div>
            ${track ? `<div class="fr-hero__track" aria-hidden="true">${track}</div>` : ''}
        </header>
    `;

    // Podium of the main race, in team colours
    const top3 = mainRace.filter(r => r.position <= 3 && isFinished(r)).sort((a, b) => a.position - b.position);
    const podium = top3.length ? `
        <section>
            <div class="fr-section__head">
                <h2 class="fr-section__title">${feature.length ? 'Feature race' : 'Sprint'} podium</h2>
                <button type="button" class="fr-link" data-nav="weekend" data-param="${esc(round.slug)}">Full classification →</button>
            </div>
            <div class="fr-podium">
                ${top3.map(r => `
                    <button type="button" class="fr-podium__item ${r.position === 1 ? 'is-p1' : ''}" style="${frTeamVars(r.team_name)}"
                        data-nav="driver" data-param="${esc(r.driver_name)}">
                        <span class="fr-podium__top">
                            <span class="fr-podium__pos">P${r.position}</span>
                            <span class="fr-podium__pts">+${r.points} pts</span>
                        </span>
                        <span>
                            <span class="fr-podium__name">${esc(r.driver_name)}</span>
                            <span class="fr-podium__meta">${frTeam(r.team_name)}<span class="fr-ellipsis">${esc(r.team_name)}</span><span class="fr-mono">${esc(frGap(r, winner))}</span></span>
                        </span>
                    </button>
                `).join('')}
            </div>
        </section>
    ` : '';

    // What changed this weekend
    const changes = [];
    if (after.length > 1) {
        const gap = after[0].pts - after[1].pts;
        const hadLeader = hasBefore && before[0].pts > 0;
        const leaderChanged = hadLeader && before[0].d.id !== after[0].d.id;
        const prevGap = hadLeader ? before[0].pts - before[1].pts : null;
        const diff = prevGap === null || leaderChanged ? 0 : gap - prevGap;
        changes.push(frChange({
            label: 'Gap at the top',
            value: `${gap}`,
            unit: diff ? `pts · ${diff > 0 ? '▲' : '▼'}${Math.abs(diff)}` : 'pts',
            driver: after[0].d,
            detail: leaderChanged ? `New leader, ${frProse(before[0].d.name)} was ahead before ${round.name}`
                : prevGap === null ? `Ahead of ${frProse(after[1].d.name)} after the first round`
                : `Ahead of ${frProse(after[1].d.name)} · was ${prevGap} before ${round.name}`
        }));
    }
    if (hasBefore) {
        const moves = after.map(row => ({ row, move: (posBefore.get(row.d.id) ?? row.pos) - row.pos }));
        const up = moves.reduce((best, m) => m.move > (best?.move ?? 0) ? m : best, null);
        const down = moves.reduce((worst, m) => m.move < (worst?.move ?? 0) ? m : worst, null);
        if (up) changes.push(frChange({
            label: 'Climber of the week', value: `P${up.row.pos}`, unit: `▲${up.move}`, valueClass: '', driver: up.row.d,
            detail: `Up from P${posBefore.get(up.row.d.id)} with ${up.row.d.weekendPoints[i] ?? 0} points this weekend`
        }));
        if (down) changes.push(frChange({
            label: 'Biggest drop', value: `P${down.row.pos}`, unit: `▼${-down.move}`, driver: down.row.d,
            detail: `Down from P${posBefore.get(down.row.d.id)}`, secondary: true
        }));
    }
    if (feature.length && quali.length) {
        let hero = null, heroGain = 0;
        for (const r of feature) {
            const q = quali.find(x => x.driver_name === r.driver_name)?.position;
            if (q && isFinished(r) && q - r.position > heroGain) { heroGain = q - r.position; hero = { r, q }; }
        }
        if (hero) changes.push(frChange({
            label: 'Race of the day', value: `▲${heroGain}`, unit: 'places', valueClass: 'fr-gain', driver: STATS.driverMap[hero.r.driver_name],
            detail: `Qualified P${hero.q}, finished the feature race P${hero.r.position}`
        }));
    }
    const best = STATS.drivers.reduce((top, d) => (d.weekendPoints[i] ?? 0) > (top?.weekendPoints[i] ?? 0) ? d : top, null);
    if (best) changes.push(frChange({
        label: 'Most points this weekend', value: `+${best.weekendPoints[i]}`, unit: 'pts', driver: best,
        detail: `Now P${after.find(row => row.d === best)?.pos} with ${after.find(row => row.d === best)?.pts} points`
    }));
    if (fastest) changes.push(frChange({
        label: 'Fastest lap', value: fastest.best_lap_time, valueClass: 'fr-fastest', driver: STATS.driverMap[fastest.driver_name],
        detail: `In the ${mainLabel}`, secondary: true
    }));

    const changesSection = changes.length ? `
        <section>
            <div class="fr-section__head"><h2 class="fr-section__title">What changed</h2></div>
            <div class="fr-changes">${changes.join('')}</div>
        </section>
    ` : '';

    // The championship after this round, top 10, with movement since the round before
    const standings = `
        <section>
            <div class="fr-section__head">
                <h2 class="fr-section__title">Standings after R${twoDigits(round.round)}</h2>
                <span class="fr-kicker">Pts this week · total</span>
            </div>
            <ol class="fr-list">
                ${after.slice(0, 10).map(row => {
                    const prev = posBefore.get(row.d.id);
                    const gained = row.d.weekendPoints[i] ?? 0;
                    return `
                        <li>
                            <button type="button" class="fr-row" style="--team:${row.d.color}" data-nav="driver" data-param="${esc(row.d.id)}">
                                <span class="fr-row__pos">${row.pos}</span>
                                ${frMove(prev ? prev - row.pos : 0, hasBefore)}
                                <span class="fr-row__name">${esc(row.d.name)}</span>
                                <span class="fr-row__gain ${gained > 0 ? 'has-points' : ''}">${gained > 0 ? `+${gained}` : '–'}</span>
                                <span class="fr-row__pts">${row.pts}</span>
                            </button>
                        </li>
                    `;
                }).join('')}
            </ol>
            <div class="fr-list__foot"><button type="button" class="fr-link" data-nav="championship">Full standings and season →</button></div>
        </section>
    `;

    // Rest of the weekend: the other sessions, top 5
    const mini = (results, value) => results.slice().sort((a, b) => a.position - b.position).slice(0, 5).map(r => `
        <button type="button" class="fr-mini" style="--team:${teamColor(r.team_name)}" data-nav="driver" data-param="${esc(r.driver_name)}">
            <span class="fr-mini__pos">${r.position}</span>
            <span class="fr-mini__name">${esc(r.driver_name)}</span>
            <span class="fr-mini__val">${esc(value(r))}</span>
        </button>
    `).join('');
    const sprintWinnerRef = sprint.find(r => r.position === 1);
    const otherSessions = [
        feature.length && sprint.length ? `
            <div>
                <h3 class="fr-session__title">Sprint <span class="fr-kicker">${lapsLabel(sprint)}</span></h3>
                ${mini(sprint, r => r === sprintWinnerRef ? r.total_race_time : frGap(r, sprintWinnerRef))}
            </div>
        ` : '',
        quali.length ? `
            <div>
                <h3 class="fr-session__title">Qualifying <span class="fr-kicker">Lap time</span></h3>
                ${mini(quali, r => r.best_lap_time)}
            </div>
        ` : ''
    ].filter(Boolean);

    const prevRound = ROUNDS[i - 1];
    const nextRound = ROUNDS[i + 1];
    const rest = `
        <section>
            <div class="fr-section__head"><h2 class="fr-section__title">Rest of the weekend</h2></div>
            ${otherSessions.length ? `<div class="fr-sessions">${otherSessions.join('')}</div>` : '<p class="fr-empty">No other sessions this weekend.</p>'}
        </section>
        <div class="fr-cta">
            <span class="fr-cta__text">Every lap time, tyre and gap</span>
            <span class="fr-cta__buttons">
                ${prevRound ? `<button type="button" class="fr-button" data-nav="raceweek" data-param="${esc(prevRound.slug)}">← R${twoDigits(prevRound.round)} ${esc(prevRound.name)}</button>` : ''}
                ${nextRound ? `<button type="button" class="fr-button" data-nav="raceweek" data-param="${esc(nextRound.slug)}">R${twoDigits(nextRound.round)} ${esc(nextRound.name)} →</button>` : ''}
                <button type="button" class="fr-button fr-button--primary" data-nav="weekend" data-param="${esc(round.slug)}">Full classification</button>
            </span>
        </div>
    `;

    return `
        <div class="fr-stack">
            <div>${strip}${hero}</div>
            ${podium}
            <div class="fr-split">
                ${changesSection}
                ${standings}
            </div>
            ${rest}
        </div>
    `;
}

function lapsLabel(results) {
    const laps = results.find(r => r.position === 1)?.num_laps;
    return laps ? `${laps} laps` : '';
}

// ============================================================================
// 7. SHARED BUILDING BLOCKS
// ============================================================================

const FR_TEXT = '#F4F4F5';
const FR_MUTED = '#8C8C96';
const FR_LINE = '#2A2A30';
const H2H_SESSIONS = [['q', 'Qualifying'], ['s', 'Sprint'], ['f', 'Feature']];

function frEmpty(text) {
    return `<p class="fr-empty">${esc(text)}</p>`;
}

function frHead(title, meta = '') {
    return `
        <div class="fr-section__head">
            <h2 class="fr-section__title">${esc(title)}</h2>
            ${meta}
        </div>
    `;
}

// A finishing position: P1 filled white, podium outlined, points plain, outside the points muted
function frRes(result, { prefix = '' } = {}) {
    if (!result) return '<span class="fr-res is-none" title="Did not take part">–</span>';
    if (!isFinished(result)) return `<span class="fr-res is-dnf" title="${esc(result.status)}">${esc(statusLabel(result.status))}</span>`;
    const pos = result.position;
    const kind = pos === 1 ? 'is-p1' : pos <= 3 ? 'is-podium' : pos <= 10 ? '' : 'is-out';
    return `<span class="fr-res ${kind}">${prefix}${pos}</span>`;
}

// Positions gained or lost: arrow plus colour, so it doesn't rely on colour alone
function frDelta(gain) {
    if (gain === null || gain === undefined) return '';
    if (gain > 0) return `<span class="fr-delta fr-gain" aria-label="Gained ${gain}">▲${gain}</span>`;
    if (gain < 0) return `<span class="fr-delta fr-loss" aria-label="Lost ${-gain}">▼${-gain}</span>`;
    return '<span class="fr-delta is-flat" aria-label="No change">–</span>';
}

function frTabs(items, active, action, { small = false, label = '' } = {}) {
    return `
        <div class="fr-tabs ${small ? 'fr-tabs--sm' : ''}" role="group" ${label ? `aria-label="${esc(label)}"` : ''}>
            ${items.map(([value, text, disabled]) => {
                const on = String(active) === String(value);
                return `
                    <button type="button" class="fr-tabs__item ${on ? 'is-active' : ''}" data-action="${action}" data-value="${esc(value)}"
                        aria-pressed="${on}" ${disabled ? 'disabled title="No results for this session"' : ''}>${esc(text)}</button>
                `;
            }).join('')}
        </div>
    `;
}

// Label + big figure, optionally linking somewhere. subHtml must already be escaped.
function frFact({ label, value, valueClass = '', subHtml = '', nav = '', param = '' }) {
    const tag = nav ? 'button' : 'div';
    const attrs = nav ? ` type="button" data-nav="${esc(nav)}" data-param="${esc(param)}"` : '';
    return `
        <${tag}${attrs} class="fr-fact">
            <span class="fr-kicker">${esc(label)}</span>
            <span class="fr-fact__value ${valueClass}">${esc(value)}</span>
            ${subHtml ? `<span class="fr-fact__sub">${subHtml}</span>` : ''}
        </${tag}>
    `;
}

// The R01–R12 strip. On Season it moves the timeline (action), elsewhere it navigates.
function frRoundStrip(activeSlug, { nav = '', action = '', label = 'Rounds' } = {}) {
    return `
        <nav class="fr-rounds" aria-label="${esc(label)}">
            ${ROUNDS.map(r => {
                const active = r.slug === activeSlug;
                const attrs = action ? `data-action="${action}" data-value="${esc(r.slug)}"` : `data-nav="${nav}" data-param="${esc(r.slug)}"`;
                return `
                    <button type="button" class="fr-round ${active ? 'is-active' : ''}" ${attrs} ${active ? 'aria-current="true"' : ''}>
                        <span class="fr-round__num">R${twoDigits(r.round)}</span>
                        <span class="fr-round__name">${esc(r.name)}</span>
                    </button>
                `;
            }).join('')}
        </nav>
    `;
}

function tyreIcon(compound, size = 20) {
    const tyre = TYRES[compound] ?? { letter: '?', color: FR_MUTED };
    return `
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" role="img" aria-label="${esc(compound)}" class="fr-tyre">
            <title>${esc(compound)}</title>
            <circle cx="16" cy="16" r="15" fill="#050506" stroke="#3A3A42" stroke-width="1.5"/>
            <circle cx="16" cy="16" r="10.5" fill="none" stroke="${tyre.color}" stroke-width="3.5"/>
            <text x="16" y="16" dy="0.36em" text-anchor="middle" font-family="IBM Plex Sans, sans-serif" font-weight="700"
                font-size="${tyre.letter.length > 1 ? 10 : 13}" fill="${tyre.color}">${tyre.letter}</text>
        </svg>
    `;
}

function tyreStrategy(stints) {
    if (!stints || !stints.length) return '<span class="fr-muted">-</span>';
    let firstLap = 1;
    const compact = stints.length > 3;
    const parts = stints.map((stint, i) => {
        const laps = stint.end_lap - firstLap + 1;
        const title = `${stint.compound} · laps ${firstLap}–${stint.end_lap}`;
        firstLap = stint.end_lap + 1;
        return `
            ${i > 0 ? '<span class="fr-tyres__sep" aria-hidden="true">›</span>' : ''}
            <span class="fr-tyres" title="${esc(title)}">
                ${tyreIcon(stint.compound, compact ? 16 : 20)}
                ${compact ? '' : `<span class="fr-tyres__laps">${laps}</span>`}
            </span>
        `;
    });
    return `<span class="fr-tyres">${parts.join('')}</span>`;
}

// Circuit outline in the current text colour, optionally with a start/finish marker
function trackSvg(trackName, { strokeWidth = 14, withStartFinish = false } = {}) {
    const path = trackSvgPath(trackName);
    if (!path) return '';
    const start = /^M\s*(-?[\d.]+)\s+(-?[\d.]+)/.exec(path);
    const marker = withStartFinish && start ? `
        <circle cx="${start[1]}" cy="${start[2]}" r="14" fill="${FR_INK}" stroke="${FR_TEXT}" stroke-width="5"/>
        <circle cx="${start[1]}" cy="${start[2]}" r="5" fill="${FR_TEXT}"/>
    ` : '';
    return `
        <svg viewBox="0 0 500 400" fill="none" aria-hidden="true">
            <path d="${path}" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>
            ${marker}
        </svg>
    `;
}

// Who won a session duel: 'a', 'b' or null.
// A classified finish beats a DNF; no winner when one of them didn't take part or both retired.
function duelWinner(a, b) {
    if (!a || !b) return null;
    const aFinished = isFinished(a), bFinished = isFinished(b);
    if (aFinished !== bFinished) return aFinished ? 'a' : 'b';
    if (!aFinished) return null;
    return a.position < b.position ? 'a' : 'b';
}

// One comparison line: value A · label · value B, the better value bright, with a share bar in both colours
function frCmpRow(label, va, vb, colorA, colorB, { lowerBetter = false, bar = true, show = (v) => v } = {}) {
    const comparable = va !== null && vb !== null && va !== vb;
    const better = !comparable ? null : (va < vb) === lowerBetter ? 'a' : 'b';
    const value = (v, side) => `<span class="fr-cmp__val ${side === 'b' ? 'is-b' : ''} ${better === side ? 'is-better' : ''}">${esc(v === null ? '-' : show(v))}</span>`;
    const total = (va ?? 0) + (vb ?? 0);
    const pct = total > 0 ? Math.round((va ?? 0) / total * 100) : 50;
    return `
        <div class="fr-cmp__row">
            <div class="fr-cmp__vals">
                ${value(va, 'a')}
                <span class="fr-kicker">${esc(label)}</span>
                ${value(vb, 'b')}
            </div>
            ${bar ? `
                <div class="fr-cmp__bar" aria-hidden="true">
                    ${total > 0 ? `<span style="width:${pct}%;background:${colorA}"></span><span style="width:${100 - pct}%;background:${colorB}"></span>` : ''}
                </div>
            ` : ''}
        </div>
    `;
}

function frCmpNames(a, b, colorA, colorB) {
    return `
        <div class="fr-cmp__vals fr-cmp__names">
            <span class="fr-cmp__name"><span class="fr-swatch" style="background:${colorA}"></span><span class="fr-ellipsis">${esc(a)}</span></span>
            <span></span>
            <span class="fr-cmp__name is-b"><span class="fr-ellipsis">${esc(b)}</span><span class="fr-swatch" style="background:${colorB}"></span></span>
        </div>
    `;
}

// ============================================================================
// 8. CHARTS
// ============================================================================

function chartFrame(W, H, padL, padR, padT, padB) {
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const n = ROUNDS.length;
    const getX = (i) => padL + (n > 1 ? i / (n - 1) : 0.5) * plotW;
    const xLabels = ROUNDS.map((r, i) => `<text x="${getX(i)}" y="${H - 6}" text-anchor="middle" fill="${FR_MUTED}" font-family="IBM Plex Mono, monospace" font-size="9">R${r.round}</text>`).join('');
    return { plotW, plotH, getX, xLabels };
}

function yGridLines(maxValue, getY, left, right) {
    const step = Math.max(20, Math.ceil(maxValue / 5 / 10) * 10);
    const lines = [];
    for (let v = 0; v <= maxValue; v += step) {
        lines.push(`
            <line x1="${left}" y1="${getY(v)}" x2="${right}" y2="${getY(v)}" stroke="${FR_LINE}" stroke-width="1"/>
            <text x="${left - 6}" y="${getY(v) + 3}" text-anchor="end" fill="${FR_MUTED}" font-family="IBM Plex Mono, monospace" font-size="9">${v}</text>
        `);
    }
    return lines.join('');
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

// A chart line in the team colour; hover highlights it, a tap pins it
function chartSeries({ id, label, color, points, dashed, endX, endY, labelY, code, small, pinned, interactive = true }) {
    const attrs = interactive
        ? `data-series="${esc(id)}" data-label="${esc(label)}" data-action="pin-series" data-value="${esc(id)}"`
        : '';
    return `
        <g class="chart-series ${pinned ? 'is-active-series' : ''}" ${attrs} ${interactive ? 'style="cursor:pointer"' : ''}>
            ${interactive ? `<polyline fill="none" stroke="transparent" stroke-width="14" points="${points}"/>` : ''}
            <polyline class="chart-line" fill="none" stroke="${color}" stroke-width="2.4" ${dashed ? 'stroke-dasharray="6 4"' : ''} stroke-linejoin="round" points="${points}"/>
            ${endY !== null ? `<circle cx="${endX}" cy="${endY}" r="3.5" fill="${color}"/>` : ''}
            <text x="${endX + 9}" y="${labelY.toFixed(1)}" fill="${FR_TEXT}" font-family="IBM Plex Mono, monospace" font-weight="600" font-size="${small ? 9 : 10.5}">${esc(code)}</text>
        </g>
    `;
}

// ============================================================================
// 9. VIEW: SEASON (timeline + standings as they were after a round)
// ============================================================================

function teamStandingsAfter(i) {
    if (i < 0) return [];
    return STATS.teams
        .map(t => ({ t, pts: t.pointsHistory[i] ?? 0 }))
        .sort((a, b) => b.pts - a.pts || a.t.rank - b.t.rank)
        .map((row, k) => ({ ...row, pos: k + 1 }));
}

// Feature wins and podiums up to and including round index i
function resultsUpTo(d, i) {
    const features = d.roundDetails.slice(0, i + 1).map(rd => rd.f).filter(f => f && isFinished(f));
    return { wins: features.filter(f => f.position === 1).length, podiums: features.filter(f => f.position <= 3).length };
}

function renderSeasonView() {
    if (!ROUNDS.length) return frEmpty('No results yet. As soon as the receiver saves a session, the season appears here.');

    let i = ROUNDS.findIndex(r => r.slug === state.seasonSlug);
    if (i < 0) i = ROUNDS.length - 1;
    const round = ROUNDS[i];
    state.seasonSlug = round.slug;
    const isDrivers = state.champMode === 'drivers';
    const isLatest = i === ROUNDS.length - 1;

    const head = `
        <header class="fr-pagehead">
            <div>
                <p class="fr-kicker">Season 2026 · ${isDrivers ? 'Drivers' : 'Constructors'} championship</p>
                <h1 class="fr-title">Standings after ${esc(round.name)}</h1>
                <p class="fr-pagehead__meta">${isLatest ? 'The latest standings.' : `Round ${round.round} of ${ROUNDS.length}. Pick a round to see how the championship stood.`}</p>
            </div>
            ${frTabs([['drivers', 'Drivers'], ['teams', 'Constructors']], state.champMode, 'champ-mode', { label: 'Championship' })}
        </header>
    `;

    const timeline = `
        <div class="fr-timeline">
            <p class="fr-kicker">Season timeline</p>
            ${frRoundStrip(round.slug, { action: 'season-round', label: 'Season timeline' })}
        </div>
    `;

    const table = isDrivers ? renderSeasonDrivers(i) : renderSeasonTeams(i);
    const chart = isDrivers ? renderSeasonDriversChart(i) : renderSeasonTeamsChart(i);

    // What happened in the selected round
    const winner = round.sessions.race.find(r => r.position === 1) ?? round.sessions.sprint.find(r => r.position === 1);
    const pole = round.sessions.qualifying.find(r => r.position === 1);
    const fastest = fastestResult(round.sessions.race.length ? round.sessions.race : round.sessions.sprint);
    const who = (r) => r ? `${frTeam(r.team_name)}<span class="fr-ellipsis">${esc(r.driver_name)}</span>` : '';
    const summary = `
        <section class="fr-panel">
            ${frHead(`R${twoDigits(round.round)} ${round.name}`)}
            <div class="fr-facts fr-facts--3">
                ${frFact({ label: 'Winner', value: winner ? winner.driver_name : '-', valueClass: 'is-name', subHtml: winner ? esc(winner.team_name) : '' })}
                ${frFact({ label: 'Pole', value: pole ? pole.best_lap_time : '-', valueClass: 'fr-mono is-small', subHtml: who(pole) })}
                ${frFact({ label: 'Fastest lap', value: fastest ? fastest.best_lap_time : '-', valueClass: 'fr-mono is-small fr-fastest', subHtml: who(fastest) })}
            </div>
            <div class="fr-panel__actions">
                <button type="button" class="fr-button fr-button--primary" data-nav="raceweek" data-param="${esc(round.slug)}">Read the race week</button>
                <button type="button" class="fr-button" data-nav="weekend" data-param="${esc(round.slug)}">Full classification</button>
            </div>
        </section>
    `;

    return `
        <div class="fr-stack">
            <div>${head}${timeline}</div>
            <div class="fr-split">
                ${table}
                <div class="fr-stack fr-split__side">
                    ${chart}
                    ${summary}
                </div>
            </div>
            ${isDrivers ? renderSeasonLeaders(i) : ''}
        </div>
    `;
}

// Two short tables, both up to the selected round: who is in form, and who gains the most places on Sunday
function renderSeasonLeaders(i) {
    const from = Math.max(0, i - 2);
    const form = STATS.drivers
        .map(d => ({ d, parts: d.weekendPoints.slice(from, i + 1) }))
        .map(x => ({ ...x, pts: x.parts.reduce((a, b) => a + b, 0) }))
        .sort((a, b) => b.pts - a.pts || a.d.rank - b.d.rank)
        .slice(0, 5);

    // At least 3 feature races (or all of them early in the season), so one lucky race doesn't top the list
    const minRaces = Math.min(3, i + 1);
    const overtakers = STATS.drivers
        .map(d => ({ d, gains: featureGains(d, i) }))
        .filter(x => x.gains.length >= minRaces)
        .map(x => ({ ...x, avg: x.gains.reduce((a, b) => a + b, 0) / x.gains.length }))
        .sort((a, b) => b.avg - a.avg)
        .slice(0, 5);

    const row = (d, pos, value, detail) => `
        <button type="button" class="fr-mini fr-mini--wide" style="--team:${d.color}" data-nav="driver" data-param="${esc(d.id)}">
            <span class="fr-mini__pos">${pos}</span>
            <span class="fr-mini__name">${esc(d.name)}</span>
            <span class="fr-mini__detail">${esc(detail)}</span>
            <span class="fr-mini__val">${esc(value)}</span>
        </button>
    `;
    const rounds = from === i ? `R${twoDigits(ROUNDS[i].round)}` : `R${twoDigits(ROUNDS[from].round)}–R${twoDigits(ROUNDS[i].round)}`;

    return `
        <div class="fr-sessions">
            <section>
                ${frHead('In form', `<span class="fr-kicker">Points ${rounds}</span>`)}
                ${form.map((x, k) => row(x.d, k + 1, `${x.pts} pts`, x.parts.map(p => `+${p}`).join(' '))).join('')}
            </section>
            <section>
                ${frHead('Best overtakers', '<span class="fr-kicker">Avg places gained, feature</span>')}
                ${overtakers.length
                    ? overtakers.map((x, k) => row(x.d, k + 1, signed(x.avg), `${x.gains.length} races`)).join('')
                    : frEmpty('Not enough feature races yet.')}
            </section>
        </div>
    `;
}

function renderSeasonDrivers(i) {
    const after = standingsAfter(i);
    const before = standingsAfter(i - 1);
    const hasBefore = before.length > 0;
    const posBefore = new Map(before.map(row => [row.d.id, row.pos]));
    const leaderPts = after[0]?.pts ?? 0;

    const rows = after.map(row => {
        const { d, pts, pos } = row;
        const prev = posBefore.get(d.id);
        const { wins, podiums } = resultsUpTo(d, i);
        const gained = d.weekendPoints[i] ?? 0;
        return `
            <li data-flip="${esc(d.id)}">
                <button type="button" class="fr-tr fr-tr--season" style="--team:${d.color}" data-nav="driver" data-param="${esc(d.id)}">
                    <span class="fr-tr__pos">${pos}</span>
                    ${frMove(prev ? prev - pos : 0, hasBefore)}
                    <span class="fr-tr__main">
                        <span class="fr-tr__line">${frTeam(d.team)}<span class="fr-tr__name">${esc(d.name)}</span><span class="fr-tr__num">#${d.number}</span></span>
                    </span>
                    <span class="fr-tr__cell hide-sm ${wins ? '' : 'fr-muted'}">${wins}</span>
                    <span class="fr-tr__cell hide-sm ${podiums ? '' : 'fr-muted'}">${podiums}</span>
                    <span class="fr-tr__cell ${gained ? '' : 'fr-muted'}">${gained ? `+${gained}` : '–'}</span>
                    <span class="fr-tr__pts">${pts}</span>
                    <span class="fr-tr__cell hide-sm fr-muted">${pos === 1 ? '' : `-${leaderPts - pts}`}</span>
                </button>
            </li>
        `;
    }).join('');

    return `
        <section>
            ${frHead('Drivers', `<span class="fr-kicker">${after.length} drivers</span>`)}
            <div class="fr-table">
                <div class="fr-tr fr-tr--season fr-tr--head" aria-hidden="true">
                    <span>Pos</span><span></span><span>Driver</span>
                    <span class="hide-sm is-right" title="Feature wins">W</span><span class="hide-sm is-right" title="Podiums">Pod</span>
                    <span class="is-right" title="Points this round">Rnd</span><span class="is-right">Pts</span><span class="hide-sm is-right">Gap</span>
                </div>
                <ol class="fr-list">${rows}</ol>
            </div>
        </section>
    `;
}

function renderSeasonTeams(i) {
    const after = teamStandingsAfter(i);
    const before = teamStandingsAfter(i - 1);
    const hasBefore = before.length > 0;
    const posBefore = new Map(before.map(row => [row.t.id, row.pos]));
    const leaderPts = after[0]?.pts ?? 0;

    const rows = after.map(row => {
        const { t, pts, pos } = row;
        const prev = posBefore.get(t.id);
        const gained = t.weekendPoints[i] ?? 0;
        const drivers = t.drivers.map(d => `${esc(d.short)} ${d.pointsHistory[i] ?? 0}`).join(' · ');
        return `
            <li data-flip="${esc(t.id)}">
                <button type="button" class="fr-tr fr-tr--teams" style="--team:${t.color}" data-nav="team" data-param="${esc(t.id)}">
                    <span class="fr-tr__pos">${pos}</span>
                    ${frMove(prev ? prev - pos : 0, hasBefore)}
                    <span class="fr-tr__main">
                        <span class="fr-tr__line">${frTeam(t.name)}<span class="fr-tr__name">${esc(t.name)}</span></span>
                        <span class="fr-tr__sub">${drivers}</span>
                    </span>
                    <span class="fr-tr__cell ${gained ? '' : 'fr-muted'}">${gained ? `+${gained}` : '–'}</span>
                    <span class="fr-tr__pts">${pts}</span>
                    <span class="fr-tr__cell hide-sm fr-muted">${pos === 1 ? '' : `-${leaderPts - pts}`}</span>
                </button>
            </li>
        `;
    }).join('');

    return `
        <section>
            ${frHead('Constructors', `<span class="fr-kicker">${after.length} teams</span>`)}
            <div class="fr-table">
                <div class="fr-tr fr-tr--teams fr-tr--head" aria-hidden="true">
                    <span>Pos</span><span></span><span>Constructor</span><span class="is-right" title="Points this round">Rnd</span><span class="is-right">Pts</span><span class="hide-sm is-right">Gap</span>
                </div>
                <ol class="fr-list">${rows}</ol>
            </div>
        </section>
    `;
}

// Points lines up to the selected round; the rest of the season stays empty
function renderSeasonDriversChart(i) {
    const order = standingsAfter(i);
    const shown = order.slice(0, state.chartLimit).map(row => row.d);
    const W = 440, H = 260, padL = 30, padR = 40, padT = 12, padB = 22;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const maxPts = Math.max(10, ...shown.map(d => d.pointsHistory[i] ?? 0)) * 1.08;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const small = shown.length > 10;
    const labels = spreadLabels(shown.map(d => ({ d, y: getY(d.pointsHistory[i] ?? 0) + 3 })), small ? 8.5 : 11, padT + 4, padT + plotH + 3);
    const pinned = shown.find(d => d.id === state.pinnedSeries);

    const lines = shown.map(d => chartSeries({
        id: d.id,
        label: `${d.name} · ${d.pointsHistory[i] ?? 0} pts`,
        color: d.color,
        points: d.pointsHistory.slice(0, i + 1).map((p, k) => `${getX(k).toFixed(1)},${getY(p).toFixed(1)}`).join(' '),
        dashed: d.isSecond,
        endX: getX(i),
        endY: getY(d.pointsHistory[i] ?? 0),
        labelY: labels.find(l => l.d === d).y,
        code: d.short,
        small,
        pinned: pinned === d
    })).join('');

    const marker = `<line x1="${getX(i)}" y1="${padT}" x2="${getX(i)}" y2="${padT + plotH}" stroke="${FR_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>`;
    const readout = pinned ? `${pinned.name} · ${pinned.pointsHistory[i] ?? 0} pts` : `Top ${shown.length} after R${twoDigits(ROUNDS[i].round)}`;

    return `
        <section>
            ${frHead('Points', frTabs(CHART_LIMITS, state.chartLimit, 'chart-limit', { small: true, label: 'Drivers in chart' }))}
            <div class="fr-chart chart-wrap ${pinned ? 'has-active' : ''}">
                <div class="fr-chart__readout">
                    <span data-readout="${esc(readout)}" class="fr-ellipsis">${esc(readout)}</span>
                    ${pinned
                        ? `<button type="button" class="fr-link" data-nav="driver" data-param="${esc(pinned.id)}">Profile →</button>`
                        : '<span class="fr-muted">Tap a line to pin it</span>'}
                </div>
                <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per round up to round ${ROUNDS[i].round}">
                    ${yGridLines(maxPts, getY, padL, W - padR)}${xLabels}${marker}${lines}
                </svg>
            </div>
        </section>
    `;
}

function renderSeasonTeamsChart(i) {
    const teams = STATS.teams;
    const W = 440, H = 260, padL = 30, padR = 40, padT = 12, padB = 22;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const n = Math.max(2, teams.length);
    const getY = (rank) => padT + ((rank - 1) / (n - 1)) * plotH;
    const pinned = teams.find(t => t.id === state.pinnedSeries);

    const yGrid = [...new Set([1, Math.ceil(n / 2), n])].map(rank => `
        <line x1="${padL}" y1="${getY(rank)}" x2="${W - padR}" y2="${getY(rank)}" stroke="${FR_LINE}" stroke-width="1"/>
        <text x="${padL - 6}" y="${getY(rank) + 3}" text-anchor="end" fill="${FR_MUTED}" font-family="IBM Plex Mono, monospace" font-size="9">P${rank}</text>
    `).join('');

    const lines = teams.map(t => chartSeries({
        id: t.id,
        label: `P${t.rankHistory[i]} · ${t.name}`,
        color: t.color,
        points: t.rankHistory.slice(0, i + 1).map((rank, k) => `${getX(k).toFixed(1)},${getY(rank).toFixed(1)}`).join(' '),
        dashed: false,
        endX: getX(i),
        endY: null,
        labelY: getY(t.rankHistory[i] ?? t.rank) + 3,
        code: t.code,
        small: false,
        pinned: pinned === t
    })).join('');

    const marker = `<line x1="${getX(i)}" y1="${padT}" x2="${getX(i)}" y2="${padT + plotH}" stroke="${FR_MUTED}" stroke-width="1" stroke-dasharray="3 3"/>`;
    const readout = pinned ? `P${pinned.rankHistory[i]} · ${pinned.name}` : 'Position after each round';

    return `
        <section>
            ${frHead('Positions')}
            <div class="fr-chart chart-wrap ${pinned ? 'has-active' : ''}">
                <div class="fr-chart__readout">
                    <span data-readout="${esc(readout)}" class="fr-ellipsis">${esc(readout)}</span>
                    ${pinned ? '' : '<span class="fr-muted">Tap a line to pin it</span>'}
                </div>
                <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Championship position of each constructor per round">
                    ${yGrid}${xLabels}${marker}${lines}
                </svg>
            </div>
        </section>
    `;
}

// ============================================================================
// 10. VIEW: DRIVERS (grid), DRIVER (profile) and TEAM
// ============================================================================

// Places gained from qualifying to the feature finish, per classified feature race, up to round index i
function featureGains(d, i) {
    return d.roundDetails.slice(0, i + 1)
        .filter(rd => rd.q && rd.f && isFinished(rd.f))
        .map(rd => rd.q.position - rd.f.position);
}

function signed(value, decimals = 1) {
    const text = value.toFixed(decimals);
    return value > 0 ? `+${text}` : text;
}

function driverCard(d) {
    return `
        <button type="button" class="fr-card" style="${frTeamVars(d.team)}" data-nav="driver" data-param="${esc(d.id)}">
            <span class="fr-card__top">
                <span class="fr-card__num">${d.number}</span>
                <span class="fr-card__pos">P${d.rank}</span>
            </span>
            <span class="fr-card__name">${esc(d.name)}</span>
            <span class="fr-card__team">${frTeam(d.team)}<span class="fr-ellipsis">${esc(d.team)}</span></span>
            <span class="fr-card__stats">
                <span><strong>${d.points}</strong> pts</span>
                <span><strong>${d.wins}</strong> ${d.wins === 1 ? 'win' : 'wins'}</span>
                <span><strong>${d.podiums}</strong> pod</span>
            </span>
            <span class="fr-card__form" title="Last 5 feature races">${d.last5Feature.map(r => frRes(r)).join('')}</span>
        </button>
    `;
}

function renderDriversView() {
    if (!STATS.drivers.length) return frEmpty('No drivers yet.');

    const byTeam = state.driversGroup === 'teams';
    const body = byTeam
        ? `
            <div class="fr-teamgroups">
                ${STATS.teams.map(t => `
                    <section class="fr-teamgroup">
                        <button type="button" class="fr-teamgroup__head" style="--team:${t.color}" data-nav="team" data-param="${esc(t.id)}">
                            ${frTeam(t.name)}<span class="fr-teamgroup__name">${esc(t.name)}</span>
                            <span class="fr-teamgroup__meta">P${t.rank} · ${t.points} pts</span>
                        </button>
                        <div class="fr-cards fr-cards--team">${t.drivers.map(driverCard).join('')}</div>
                    </section>
                `).join('')}
            </div>
        `
        : `<div class="fr-cards">${STATS.drivers.map(driverCard).join('')}</div>`;

    return `
        <div class="fr-stack">
            <header class="fr-pagehead">
                <div>
                    <p class="fr-kicker">Season 2026 · ${STATS.drivers.length} drivers</p>
                    <h1 class="fr-title">Drivers</h1>
                    <p class="fr-pagehead__meta">${byTeam ? 'Grouped by team, in constructors order.' : 'In championship order.'} The boxes are the last five feature races.</p>
                </div>
                ${frTabs([['standings', 'Standings'], ['teams', 'By team']], state.driversGroup, 'drivers-group', { label: 'Group drivers' })}
            </header>
            ${body}
        </div>
    `;
}

// Duel between two teammates. The second driver's side is grey, because both share the team colour.
function teammateDuel(d, mate) {
    const count = (key) => {
        let win = 0, loss = 0;
        for (const r of ROUNDS) {
            const a = r.sessions[key].find(x => x.driver_name === d.id);
            const b = r.sessions[key].find(x => x.driver_name === mate.id);
            if (a && b) a.position < b.position ? win++ : loss++;
        }
        return [win, loss];
    };
    const grey = '#5A5A64';
    const [qa, qb] = count('qualifying'), [sa, sb] = count('sprint'), [fa, fb] = count('race');
    return `
        <div class="fr-cmp">
            ${frCmpNames(d.name, mate.name, d.color, grey)}
            ${frCmpRow('Qualifying', qa, qb, d.color, grey)}
            ${frCmpRow('Sprint', sa, sb, d.color, grey)}
            ${frCmpRow('Feature', fa, fb, d.color, grey)}
            ${frCmpRow('Points', d.points, mate.points, d.color, grey)}
        </div>
    `;
}

function renderDriverView() {
    if (!STATS.drivers.length) return frEmpty('No drivers yet.');

    const d = STATS.driverMap[state.driverId] ?? STATS.drivers[0];
    state.driverId = d.id;
    const list = STATS.drivers;
    const idx = list.indexOf(d);
    const prev = list[(idx - 1 + list.length) % list.length];
    const next = list[(idx + 1) % list.length];
    const leaderPts = list[0].points;
    const abovePts = d.rank > 1 ? list[d.rank - 2].points : d.points;

    const nav = `
        <div class="fr-subnav">
            <button type="button" class="fr-link" data-nav="drivers">← All drivers</button>
            <span class="fr-subnav__step">
                <button type="button" class="fr-button" data-action="step-driver" data-value="-1" aria-label="Previous driver: ${esc(prev.name)}">← ${esc(prev.short)}</button>
                <button type="button" class="fr-button" data-action="step-driver" data-value="1" aria-label="Next driver: ${esc(next.name)}">${esc(next.short)} →</button>
            </span>
        </div>
    `;

    const hero = `
        <header class="fr-profile" style="${frTeamVars(d.team)}">
            <span class="fr-profile__num" aria-hidden="true">${d.number}</span>
            <div class="fr-profile__main">
                <p class="fr-kicker">${frTeam(d.team)} <button type="button" class="fr-link" data-nav="team" data-param="${esc(d.team)}">${esc(d.team)}</button> · #${d.number}</p>
                <h1 class="fr-title fr-profile__name">${esc(d.name)}</h1>
                <p class="fr-profile__line">P${d.rank} in the championship${d.rank === 1 ? '' : `, ${leaderPts - d.points} points behind the leader`}</p>
            </div>
            <div class="fr-profile__pts"><span>${d.points}</span><small>points</small></div>
        </header>
    `;

    // Season story: one column per round with points and the three results
    const maxWk = Math.max(25, ...d.weekendPoints);
    const columns = d.roundDetails.map(rd => `
        <button type="button" class="fr-story__col" data-nav="raceweek" data-param="${esc(rd.slug)}" title="${esc(rd.name)}: ${rd.totalPts} points">
            <span class="fr-story__bar"><span style="height:${Math.round(rd.totalPts / maxWk * 100)}%"></span><em>${rd.totalPts}</em></span>
            ${frRes(rd.f)}${frRes(rd.s)}${frRes(rd.q)}
            <span class="fr-story__round">R${twoDigits(rd.round)}</span>
        </button>
    `).join('');
    const story = `
        <section>
            ${frHead('Season story', '<span class="fr-kicker">Tap a round for its race week</span>')}
            <div class="fr-story" style="${frTeamVars(d.team)}">
                <div class="fr-story__labels" aria-hidden="true">
                    <span class="fr-story__bar">Pts</span><span>F</span><span>S</span><span>Q</span><span></span>
                </div>
                <div class="fr-story__cols" style="--n:${d.roundDetails.length}">${columns}</div>
            </div>
        </section>
    `;

    // Racecraft: average places gained from qualifying to the feature finish
    const gains = featureGains(d, ROUNDS.length - 1);
    const avgGain = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : null;

    const facts = [
        ['Gap to leader', d.rank === 1 ? 'Leader' : `-${leaderPts - d.points}`],
        ['Gap ahead', d.rank === 1 ? '-' : `-${abovePts - d.points}`],
        ['Feature wins', d.wins],
        ['Podiums', d.podiums],
        ['Pole positions', d.poles],
        ['Fastest laps', d.fastestLaps, d.fastestLaps > 0 ? 'fr-fastest' : ''],
        ['Best finish', d.bestFinish < 99 ? `P${d.bestFinish}` : '-'],
        ['DNFs', d.dnfs, d.dnfs > 0 ? 'fr-loss' : ''],
        ['Avg finish', average(d.allFinishes)],
        ['Places gained (feature)', avgGain === null ? '-' : signed(avgGain), avgGain > 0 ? 'fr-gain' : avgGain < 0 ? 'fr-loss' : ''],
        ['Avg feature', average(d.featureFinishes)],
        ['Weekends scored', d.weekendPoints.filter(p => p > 0).length]
    ].map(([label, value, cls = '']) => frFact({ label, value, valueClass: cls }));

    // Points split in shades of the team colour
    const total = Math.max(1, d.qPoints + d.sPoints + d.fPoints);
    const qPct = Math.round(d.qPoints / total * 100);
    const sPct = Math.round(d.sPoints / total * 100);
    const fPct = Math.max(0, 100 - qPct - sPct);
    const split = `
        <div class="fr-splitbar" style="--team:${d.color}">
            <div class="fr-legend">
                <span><span class="fr-swatch" style="background:${d.color};opacity:0.35"></span>Qualifying ${d.qPoints} (${qPct}%)</span>
                <span><span class="fr-swatch" style="background:${d.color};opacity:0.65"></span>Sprint ${d.sPoints} (${sPct}%)</span>
                <span><span class="fr-swatch" style="background:${d.color}"></span>Feature ${d.fPoints} (${fPct}%)</span>
            </div>
            <div class="fr-splitbar__bar" aria-hidden="true">
                <span style="width:${qPct}%;opacity:0.35"></span><span style="width:${sPct}%;opacity:0.65"></span><span style="width:${fPct}%"></span>
            </div>
        </div>
    `;

    const teammate = list.find(x => x.team === d.team && x.id !== d.id);
    const duel = teammate ? teammateDuel(d, teammate) : frEmpty(`No teammate found in ${d.team}.`);
    const duelLink = teammate
        ? `<button type="button" class="fr-link" data-nav="h2h" data-param="${esc(d.id)}" data-param2="${esc(teammate.id)}">Full head to head →</button>`
        : '';

    return `
        <div class="fr-stack">
            <div>${nav}${hero}</div>
            ${story}
            <div class="fr-split">
                <section>
                    ${frHead('In numbers')}
                    <div class="fr-facts fr-facts--4">${facts.join('')}</div>
                    ${split}
                </section>
                <section>
                    ${frHead('Teammate duel', duelLink)}
                    ${duel}
                </section>
            </div>
        </div>
    `;
}

// Team page: both drivers, the team's points over the season and the duel between them
function renderTeamView() {
    if (!STATS.teams.length) return frEmpty('No teams yet.');

    const t = STATS.teams.find(x => x.id === state.teamId) ?? STATS.teams[0];
    state.teamId = t.id;
    const list = STATS.teams;
    const idx = list.indexOf(t);
    const prev = list[(idx - 1 + list.length) % list.length];
    const next = list[(idx + 1) % list.length];
    const leaderPts = list[0].points;

    const nav = `
        <div class="fr-subnav">
            <button type="button" class="fr-link" data-nav="championship">← Season standings</button>
            <span class="fr-subnav__step">
                <button type="button" class="fr-button" data-action="step-team" data-value="-1" aria-label="Previous team: ${esc(prev.name)}">← ${esc(prev.code)}</button>
                <button type="button" class="fr-button" data-action="step-team" data-value="1" aria-label="Next team: ${esc(next.name)}">${esc(next.code)} →</button>
            </span>
        </div>
    `;

    const hero = `
        <header class="fr-profile" style="${frTeamVars(t.name)}">
            <span class="fr-profile__num" aria-hidden="true">P${t.rank}</span>
            <div class="fr-profile__main">
                <p class="fr-kicker">${frTeam(t.name)} Constructors' championship</p>
                <h1 class="fr-title fr-profile__name">${esc(t.name)}</h1>
                <p class="fr-profile__line">${t.wins} ${t.wins === 1 ? 'win' : 'wins'} · ${t.podiums} podiums · ${t.poles} poles${t.rank === 1 ? '' : ` · ${leaderPts - t.points} points behind the leader`}</p>
            </div>
            <div class="fr-profile__pts"><span>${t.points}</span><small>points</small></div>
        </header>
    `;

    // Points over the season: the team in its colour, the drivers in white and grey
    const W = 440, H = 240, padL = 30, padR = 40, padT = 12, padB = 22;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const last = ROUNDS.length - 1;
    const maxPts = Math.max(10, ...t.pointsHistory) * 1.08;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const series = [
        { id: t.id, code: t.code, color: t.color, history: t.pointsHistory, dashed: false },
        ...t.drivers.slice(0, 2).map((d, k) => ({ id: d.id, code: d.short, color: k === 0 ? FR_TEXT : FR_MUTED, history: d.pointsHistory, dashed: k === 1 }))
    ];
    const labels = spreadLabels(series.map(s => ({ s, y: getY(s.history[last] ?? 0) + 3 })), 11, padT + 4, padT + plotH + 3);
    const lines = series.map(s => chartSeries({
        id: s.id, label: s.code, color: s.color, dashed: s.dashed,
        points: s.history.map((p, k) => `${getX(k).toFixed(1)},${getY(p).toFixed(1)}`).join(' '),
        endX: getX(last), endY: getY(s.history[last] ?? 0),
        labelY: labels.find(l => l.s === s).y,
        code: s.code, small: false, pinned: false, interactive: false
    })).join('');
    const chart = `
        <section>
            ${frHead('Points', `<span class="fr-legend">${series.map(s => `<span><span class="fr-swatch" style="background:${s.color}"></span>${esc(s.code)}</span>`).join('')}</span>`)}
            <div class="fr-chart">
                <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per round for ${esc(t.name)} and its drivers">
                    ${yGridLines(maxPts, getY, padL, W - padR)}${xLabels}${lines}
                </svg>
            </div>
        </section>
    `;

    const [d1, d2] = t.drivers;
    const duel = d1 && d2 ? `
        <section>
            ${frHead('Teammate duel', `<button type="button" class="fr-link" data-nav="h2h" data-param="${esc(d1.id)}" data-param2="${esc(d2.id)}">Full head to head →</button>`)}
            ${teammateDuel(d1, d2)}
        </section>
    ` : '';

    // Per round: each driver's points and the team total
    const cols = `grid-template-columns: 34px minmax(0, 1fr) repeat(${t.drivers.length}, 52px) 56px`;
    const rows = ROUNDS.map((r, k) => `
        <div class="fr-tr fr-tr--teamround" style="${cols}" data-nav="raceweek" data-param="${esc(r.slug)}" role="link" tabindex="0">
            <span class="fr-tr__num">R${twoDigits(r.round)}</span>
            <span class="fr-tr__name">${esc(r.name)}</span>
            ${t.drivers.map(d => `<span class="fr-tr__cell ${d.weekendPoints[k] ? '' : 'fr-muted'}">${d.weekendPoints[k] ? `+${d.weekendPoints[k]}` : '–'}</span>`).join('')}
            <span class="fr-tr__cell fr-strong">${t.weekendPoints[k] ? `+${t.weekendPoints[k]}` : '–'}</span>
        </div>
    `).join('');
    const table = `
        <section>
            ${frHead('Round by round')}
            <div class="fr-table">
                <div class="fr-tr fr-tr--head fr-tr--teamround" style="${cols}" aria-hidden="true">
                    <span>Rnd</span><span>Weekend</span>
                    ${t.drivers.map(d => `<span class="is-right">${esc(d.short)}</span>`).join('')}
                    <span class="is-right">Team</span>
                </div>
                ${rows}
            </div>
        </section>
    `;

    return `
        <div class="fr-stack">
            <div>${nav}${hero}</div>
            <div class="fr-cards fr-cards--team">${t.drivers.map(driverCard).join('')}</div>
            <div class="fr-split">
                ${chart}
                ${duel || '<span></span>'}
            </div>
            ${table}
        </div>
    `;
}

// ============================================================================
// 11. VIEW: WEEKEND (full classification)
// ============================================================================

function frInterval(result, leader, isQuali) {
    if (!isFinished(result)) return `<span class="fr-loss" title="${esc(result.status)}">${esc(statusLabel(result.status))}</span>`;
    if (result === leader) return esc(isQuali ? result.best_lap_time : result.total_race_time);
    if (isQuali) {
        const gap = (parseTime(result.best_lap_time) ?? 0) - (parseTime(leader.best_lap_time) ?? 0);
        return gap > 0 ? `+${(gap / 1000).toFixed(3)}` : esc(result.best_lap_time);
    }
    return esc(frGap(result, leader));
}

function renderWeekendView() {
    if (!ROUNDS.length) return frEmpty('No race weekends yet.');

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

    const laps = [['sprint', 'Sprint'], ['race', 'Feature']]
        .map(([key, label]) => [label, lapsLabel(round.sessions[key])])
        .filter(([, text]) => text)
        .map(([label, text]) => `${label} ${text}`)
        .join(' · ');

    const who = (r) => `${frTeam(r.team_name)}<span class="fr-ellipsis">${esc(r.driver_name)}</span>`;
    const finishers = results.filter(isFinished).length;
    const facts = results.length ? `
        <div class="fr-facts fr-facts--4">
            ${leader ? frFact({ label: isQuali ? 'Pole position' : 'Winner', value: leader.driver_name, valueClass: 'is-name', subHtml: esc(leader.team_name), nav: 'driver', param: leader.driver_name }) : ''}
            ${pole ? frFact({ label: 'Pole time', value: pole.best_lap_time, valueClass: 'fr-mono is-small', subHtml: who(pole), nav: 'driver', param: pole.driver_name }) : frFact({ label: 'Pole time', value: '-' })}
            ${fastest ? frFact({ label: 'Fastest lap', value: fastest.best_lap_time, valueClass: 'fr-mono is-small fr-fastest', subHtml: who(fastest), nav: 'driver', param: fastest.driver_name }) : frFact({ label: 'Fastest lap', value: '-' })}
            ${mover
                ? frFact({ label: 'Biggest mover', value: `▲${maxGain}`, valueClass: 'fr-gain', subHtml: who(mover), nav: 'driver', param: mover.driver_name })
                : frFact({ label: 'Classified', value: `${finishers}/${results.length}`, subHtml: 'Finishers' })}
        </div>
    ` : '';

    const rows = results.map(r => {
        const isFastest = fastest && r === fastest;
        const lap = `<span class="${isFastest ? 'fr-fastest' : ''}" ${isFastest ? 'title="Fastest lap"' : ''}>${esc(r.best_lap_time)}</span>`;
        const interval = frInterval(r, leader, isQuali);
        const gain = isQuali ? null : gainOf(r);
        return `
            <div class="fr-tr fr-tr--class ${isQuali ? 'is-quali' : ''}" style="--team:${teamColor(r.team_name)}" data-nav="driver" data-param="${esc(r.driver_name)}" role="link" tabindex="0">
                <span class="fr-tr__pos">${r.position}</span>
                ${isQuali ? '' : `<span class="hide-sm">${frDelta(gain)}</span>`}
                <span class="fr-tr__main">
                    <span class="fr-tr__line">${frTeam(r.team_name)}<span class="fr-tr__name">${esc(r.driver_name)}</span>${isQuali ? '' : `<span class="only-sm">${frDelta(gain)}</span>`}</span>
                    <span class="fr-tr__sub only-sm fr-tr__line">${tyreStrategy(r.tyre_stints)}<span class="fr-mono">${isQuali ? '' : 'FL '}${lap}</span></span>
                </span>
                <span class="fr-tr__cell hide-sm fr-muted">${r.race_number}</span>
                <span class="hide-sm">${tyreStrategy(r.tyre_stints)}</span>
                <span class="fr-tr__cell fr-mono hide-sm">${lap}</span>
                <span class="fr-tr__cell fr-mono hide-sm">${interval}</span>
                <span class="fr-tr__end">
                    <span class="fr-mono only-sm">${interval}</span>
                    <span class="fr-tr__racepts ${r.points ? '' : 'fr-muted'}">${r.points ? `+${r.points}` : '0'}</span>
                </span>
            </div>
        `;
    }).join('');

    const table = `
        <div class="fr-table">
            <div class="fr-tr fr-tr--class fr-tr--head ${isQuali ? 'is-quali' : ''}" aria-hidden="true">
                <span>Pos</span>${isQuali ? '' : '<span class="hide-sm">+/–</span>'}<span>Driver</span>
                <span class="hide-sm is-right">No</span><span class="hide-sm">Tyres</span>
                <span class="hide-sm is-right">${isQuali ? 'Lap time' : 'Fastest'}</span><span class="hide-sm is-right">${isQuali ? 'Gap' : 'Time / gap'}</span>
                <span class="is-right"><span class="only-sm">Gap · </span>Pts</span>
            </div>
            ${rows}
        </div>
    `;

    const map = trackSvg(round.name, { strokeWidth: 8, withStartFinish: true });

    return `
        <div class="fr-stack">
            <div>
                ${frRoundStrip(round.slug, { nav: 'weekend', label: 'Weekends' })}
                <header class="fr-pagehead fr-pagehead--weekend">
                    <div>
                        <p class="fr-kicker">Full classification · Round ${round.round} of ${ROUNDS.length}</p>
                        <h1 class="fr-title">${esc(round.name)}</h1>
                        <p class="fr-pagehead__meta">${laps ? `${esc(laps)} · ` : ''}<button type="button" class="fr-link" data-nav="raceweek" data-param="${esc(round.slug)}">Read the race week →</button></p>
                    </div>
                    ${map ? `<div class="fr-pagehead__track">${map}</div>` : ''}
                </header>
            </div>
            <div>
                ${frTabs(SESSIONS.map(s => [s.key, s.label, !round.sessions[s.key].length]), state.sessionTab, 'session', { label: 'Session' })}
                ${facts}
            </div>
            <section>
                ${frHead(`${sessionLabel(state.sessionTab)} classification`, results.length ? `<span class="fr-kicker">${finishers} of ${results.length} classified</span>` : '')}
                ${results.length ? table : frEmpty('No classification for this session.')}
            </section>
            ${isQuali ? '' : renderStrategies(results, gainOf)}
        </div>
    `;
}

// Tyre strategies in a race: drivers grouped by the order of compounds they ran (e.g. Hard › Soft),
// with how that group finished. Only finishers count for the averages.
function renderStrategies(results, gainOf) {
    const groups = new Map();
    for (const r of results) {
        if (!r.tyre_stints?.length) continue;
        const key = r.tyre_stints.map(st => st.compound).join(' › ');
        if (!groups.has(key)) groups.set(key, { key, stints: r.tyre_stints, drivers: [], finishes: [], gains: [], stops: [] });
        const g = groups.get(key);
        g.drivers.push(r);
        if (isFinished(r)) {
            g.finishes.push(r.position);
            const gain = gainOf(r);
            if (gain !== null) g.gains.push(gain);
        }
        if (r.tyre_stints.length > 1) g.stops.push(r.tyre_stints[0].end_lap);
    }
    if (!groups.size) return '';

    const avg = (list) => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
    const list = [...groups.values()]
        .map(g => ({ ...g, avgFinish: avg(g.finishes), avgGain: avg(g.gains), avgStop: avg(g.stops), best: g.drivers.reduce((b, r) => (!b || r.position < b.position ? r : b), null) }))
        .sort((a, b) => (a.avgFinish ?? 99) - (b.avgFinish ?? 99));

    const rows = list.map(g => `
        <div class="fr-tr fr-tr--strategy">
            <span class="fr-tr__line">${g.stints.map(st => tyreIcon(st.compound, 20)).join('<span class="fr-tyres__sep" aria-hidden="true">›</span>')}<span class="fr-strategy__name hide-sm">${esc(g.key)}</span></span>
            <span class="fr-tr__cell">${g.drivers.length}</span>
            <span class="fr-tr__cell">${g.avgFinish === null ? '-' : `P${g.avgFinish.toFixed(1)}`}</span>
            <span class="fr-tr__cell hide-sm ${g.avgGain > 0 ? 'fr-gain' : g.avgGain < 0 ? 'fr-loss' : ''}">${g.avgGain === null ? '-' : signed(g.avgGain)}</span>
            <span class="fr-tr__cell hide-sm">${g.avgStop === null ? '–' : `L${g.avgStop.toFixed(1)}`}</span>
            <button type="button" class="fr-strategy__best hide-sm" data-nav="driver" data-param="${esc(g.best.driver_name)}">
                <span class="fr-res ${g.best.position === 1 && isFinished(g.best) ? 'is-p1' : ''}">P${g.best.position}</span>
                <span class="fr-ellipsis">${esc(g.best.driver_name)}</span>
            </button>
        </div>
    `).join('');

    return `
        <section>
            ${frHead('Tyre strategies', `<span class="fr-kicker">${list.length} ${list.length === 1 ? 'strategy' : 'strategies'}</span>`)}
            <div class="fr-table">
                <div class="fr-tr fr-tr--strategy fr-tr--head" aria-hidden="true">
                    <span>Strategy</span><span class="is-right">Drivers</span><span class="is-right">Avg finish</span>
                    <span class="is-right hide-sm">Places gained</span><span class="is-right hide-sm">Avg stop</span><span class="hide-sm">Best</span>
                </div>
                ${rows}
            </div>
        </section>
    `;
}

// ============================================================================
// 12. VIEW: HEAD TO HEAD
// ============================================================================

function renderH2hChart(a, b, colorA, colorB) {
    const W = 440, H = 240, padL = 30, padR = 40, padT = 12, padB = 22;
    const { plotH, getX, xLabels } = chartFrame(W, H, padL, padR, padT, padB);
    const maxPts = Math.max(10, ...a.pointsHistory, ...b.pointsHistory) * 1.08;
    const getY = (p) => padT + plotH - (p / maxPts) * plotH;
    const last = ROUNDS.length - 1;
    const labels = spreadLabels([a, b].map(d => ({ d, y: getY(d.pointsHistory[last] ?? 0) + 3 })), 11, padT + 4, padT + plotH + 3);
    const series = (d, color, dashed) => chartSeries({
        id: d.id, label: d.name, color, dashed,
        points: d.pointsHistory.map((p, k) => `${getX(k).toFixed(1)},${getY(p).toFixed(1)}`).join(' '),
        endX: getX(last), endY: getY(d.pointsHistory[last] ?? 0),
        labelY: labels.find(l => l.d === d).y,
        code: d.short, small: false, pinned: false, interactive: false
    });
    const gap = (a.pointsHistory[last] ?? 0) - (b.pointsHistory[last] ?? 0);
    const leader = gap >= 0 ? a : b;

    return `
        <section>
            ${frHead('Points', `<span class="fr-kicker">${gap === 0 ? 'Level on points' : `${esc(leader.short)} +${Math.abs(gap)} pts`}</span>`)}
            <div class="fr-chart">
                <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per round for ${esc(a.name)} and ${esc(b.name)}">
                    ${yGridLines(maxPts, getY, padL, W - padR)}${xLabels}${series(a, colorA, false)}${series(b, colorB, a.team === b.team)}
                </svg>
            </div>
        </section>
    `;
}

function renderHeadToHeadView() {
    if (STATS.drivers.length < 2) return frEmpty('At least two drivers are needed for a head to head.');

    const a = STATS.driverMap[state.h2hA] ?? STATS.drivers[0];
    let b = STATS.driverMap[state.h2hB] ?? STATS.drivers.find(d => d !== a);
    if (b === a) b = STATS.drivers.find(d => d !== a);
    state.h2hA = a.id;
    state.h2hB = b.id;

    // Teammates share a colour: driver two gets white instead
    const colorA = a.color;
    const colorB = a.color === b.color ? FR_TEXT : b.color;
    const colorOf = (winner) => winner === 'a' ? colorA : winner === 'b' ? colorB : null;

    const duels = { q: [0, 0], s: [0, 0], f: [0, 0] };
    const weekendsAhead = [0, 0];
    const weekends = ROUNDS.map((round, k) => {
        const ra = a.roundDetails[k], rb = b.roundDetails[k];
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

    // Selector: two drivers and a swap button, with a picker for the side that is open
    const sideButton = (side, d, color) => `
        <button type="button" class="fr-versus__side ${side === 'b' ? 'is-b' : ''}" style="--team:${color}" data-action="toggle-h2h" data-value="${side}"
            aria-expanded="${state.h2hPicker === side}" aria-label="Choose driver ${side === 'a' ? 'one' : 'two'}, now ${esc(d.name)}">
            ${frTeam(d.team)}<span class="fr-ellipsis">${esc(d.name)}</span><span class="fr-versus__chev" aria-hidden="true">▾</span>
        </button>
    `;
    const side = state.h2hPicker;
    const current = side === 'a' ? a : b;
    const picker = side ? `
        <div class="fr-picker">
            <p class="fr-kicker fr-picker__title">Choose driver ${side === 'a' ? 'one' : 'two'} · picking the other driver swaps them</p>
            ${[...STATS.drivers].sort((x, y) => x.number - y.number).map(drv => `
                <button type="button" class="fr-picker__item ${drv.id === current.id ? 'is-active' : ''}" style="--team:${drv.color}"
                    data-action="h2h-pick" data-side="${side}" data-value="${esc(drv.id)}">
                    ${frTeam(drv.team)}
                    <span class="fr-picker__text"><span class="fr-picker__name">${esc(drv.name)}</span><span class="fr-picker__sub">#${drv.number} · P${drv.rank} · ${drv.points} pts</span></span>
                </button>
            `).join('')}
        </div>
    ` : '';
    const selector = `
        <div>
            <div class="fr-versus">
                ${sideButton('a', a, colorA)}
                <button type="button" class="fr-versus__swap" data-action="h2h-swap" aria-label="Swap drivers">⇄</button>
                ${sideButton('b', b, colorB)}
            </div>
            ${picker}
        </div>
    `;

    const headSide = (d, color, right) => `
        <div class="fr-duel__side ${right ? 'is-b' : ''}" style="--team:${color}">
            <p class="fr-kicker">${frTeam(d.team)} P${d.rank} · #${d.number}</p>
            <button type="button" class="fr-duel__name" data-nav="driver" data-param="${esc(d.id)}">${esc(d.name)}</button>
            <p class="fr-duel__pts">${d.points} pts</p>
        </div>
    `;
    const head = `
        <header class="fr-duel">
            ${headSide(a, colorA, false)}
            <div class="fr-duel__score">
                <p class="fr-kicker">Session duels</p>
                <p class="fr-duel__nums"><span class="${totalA < totalB ? 'fr-muted' : ''}">${totalA}</span>–<span class="${totalB < totalA ? 'fr-muted' : ''}">${totalB}</span></p>
            </div>
            ${headSide(b, colorB, true)}
        </header>
    `;

    const duelSection = `
        <section>
            ${frHead('Duels')}
            <div class="fr-cmp">
                ${frCmpNames(a.name, b.name, colorA, colorB)}
                ${frCmpRow('Qualifying', duels.q[0], duels.q[1], colorA, colorB)}
                ${frCmpRow('Sprint', duels.s[0], duels.s[1], colorA, colorB)}
                ${frCmpRow('Feature', duels.f[0], duels.f[1], colorA, colorB)}
                ${frCmpRow('Weekends ahead', weekendsAhead[0], weekendsAhead[1], colorA, colorB)}
            </div>
        </section>
    `;

    const avg = (values) => values.length ? Number(average(values)) : null;
    const best = (d) => d.bestFinish < 99 ? d.bestFinish : null;
    const statsSection = `
        <section>
            ${frHead('Season stats')}
            <div class="fr-cmp fr-cmp--2">
                ${frCmpRow('Points', a.points, b.points, colorA, colorB)}
                ${frCmpRow('Feature wins', a.wins, b.wins, colorA, colorB)}
                ${frCmpRow('Podiums', a.podiums, b.podiums, colorA, colorB)}
                ${frCmpRow('Pole positions', a.poles, b.poles, colorA, colorB)}
                ${frCmpRow('Fastest laps', a.fastestLaps, b.fastestLaps, colorA, colorB)}
                ${frCmpRow('DNFs', a.dnfs, b.dnfs, colorA, colorB, { lowerBetter: true })}
                ${frCmpRow('Best finish', best(a), best(b), colorA, colorB, { lowerBetter: true, bar: false, show: v => `P${v}` })}
                ${frCmpRow('Avg finish', avg(a.allFinishes), avg(b.allFinishes), colorA, colorB, { lowerBetter: true, bar: false, show: v => v.toFixed(1) })}
            </div>
        </section>
    `;

    // Per weekend: driver one's result left, driver two's right; a line in the winner's colour under the cell
    const sessionCell = ({ resA, resB, winner }, label) => {
        const color = colorOf(winner);
        const title = winner ? ` title="${esc(label)}: ${esc((winner === 'a' ? a : b).short)} ahead"` : '';
        return `
            <span class="fr-h2h__col">
                <span class="fr-kicker only-sm">${esc(label)}</span>
                <span class="fr-h2h__cell" style="${color ? `border-bottom-color:${color}` : ''}"${title}>${frRes(resA, { prefix: 'P' })}${frRes(resB, { prefix: 'P' })}</span>
            </span>
        `;
    };
    const ptsCell = (pA, pB, winner) => `
        <span class="fr-h2h__pts">
            <span class="${winner === 'b' ? 'fr-muted' : ''}">+${pA}</span><span class="fr-muted"> · </span><span class="${winner === 'a' ? 'fr-muted' : ''}">+${pB}</span>
        </span>
    `;
    const score = ([left, right], label) => `
        <span class="fr-h2h__col">
            <span class="fr-kicker only-sm">${esc(label)}</span>
            <span class="fr-h2h__pts is-center"><span class="${left < right ? 'fr-muted' : ''}">${left}</span><span class="fr-muted"> – </span><span class="${right < left ? 'fr-muted' : ''}">${right}</span></span>
        </span>
    `;
    const sumA = weekends.reduce((s, w) => s + w.ptsA, 0);
    const sumB = weekends.reduce((s, w) => s + w.ptsB, 0);

    const rows = weekends.map(w => `
        <div class="fr-tr fr-tr--h2h" data-nav="weekend" data-param="${esc(w.round.slug)}" role="link" tabindex="0">
            <span class="fr-tr__num">R${twoDigits(w.round.round)}</span>
            <span class="fr-tr__name">${esc(w.round.name)}</span>
            <span class="fr-h2h__cells">${w.sessions.map((s, k) => sessionCell(s, H2H_SESSIONS[k][1])).join('')}</span>
            ${ptsCell(w.ptsA, w.ptsB, w.ptsWinner)}
        </div>
    `).join('');

    const legend = `
        <span class="fr-legend">
            <span><span class="fr-swatch" style="background:${colorA}"></span>${esc(a.short)} left</span>
            <span><span class="fr-swatch" style="background:${colorB}"></span>${esc(b.short)} right</span>
        </span>
    `;
    const table = `
        <section>
            ${frHead('Weekend by weekend', legend)}
            <div class="fr-table">
                <div class="fr-tr fr-tr--h2h fr-tr--head" aria-hidden="true">
                    <span>Rnd</span><span>Weekend</span>
                    <span class="fr-h2h__cells hide-sm">${H2H_SESSIONS.map(([, label]) => `<span class="is-center">${label}</span>`).join('')}</span>
                    <span class="is-right">Points</span>
                </div>
                ${rows}
                <div class="fr-tr fr-tr--h2h fr-tr--foot">
                    <span></span><span class="fr-kicker">Season</span>
                    <span class="fr-h2h__cells">${score(duels.q, 'Qualifying')}${score(duels.s, 'Sprint')}${score(duels.f, 'Feature')}</span>
                    ${ptsCell(sumA, sumB, sumA === sumB ? null : sumA > sumB ? 'a' : 'b')}
                </div>
            </div>
        </section>
    `;

    return `
        <div class="fr-stack">
            <div>
                <header class="fr-pagehead">
                    <div>
                        <p class="fr-kicker">Season 2026 · Compare two drivers</p>
                        <h1 class="fr-title">Head to head</h1>
                    </div>
                </header>
                ${selector}
            </div>
            ${head}
            <div class="fr-split">
                ${duelSection}
                ${renderH2hChart(a, b, colorA, colorB)}
            </div>
            ${statsSection}
            ${ROUNDS.length ? table : frEmpty('No race weekends yet.')}
        </div>
    `;
}

// ============================================================================
// 13. RENDER & START
// ============================================================================

// Remember where the season rows were, so they can slide to their new place after a timeline change
function captureFlip(viewport) {
    if (!flipPending || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const tops = new Map();
    viewport.querySelectorAll('[data-flip]').forEach(el => tops.set(el.dataset.flip, el.getBoundingClientRect().top));
    return tops;
}

function playFlip(viewport, tops) {
    if (!tops) return;
    viewport.querySelectorAll('[data-flip]').forEach(el => {
        const before = tops.get(el.dataset.flip);
        if (before === undefined) return;
        const dy = before - el.getBoundingClientRect().top;
        if (!dy) return;
        el.style.transform = `translateY(${dy}px)`;
        el.style.transition = 'none';
        requestAnimationFrame(() => {
            el.style.transition = 'transform 0.5s cubic-bezier(0.2, 0.7, 0.2, 1)';
            el.style.transform = '';
        });
    });
}

function render() {
    const viewport = document.getElementById('appViewport');
    if (!viewport || !STATS) return;

    syncNavHighlight();
    const tops = captureFlip(viewport);
    flipPending = false;

    const views = {
        raceweek: renderRaceWeekView,
        championship: renderSeasonView,
        weekend: renderWeekendView,
        drivers: renderDriversView,
        driver: renderDriverView,
        team: renderTeamView,
        h2h: renderHeadToHeadView
    };
    viewport.innerHTML = (views[state.view] ?? renderRaceWeekView)();
    playFlip(viewport, tops);

    // Shareable link, e.g. #raceweek/monaco or #h2h/Borninkhof/Sebastiaan
    const hashParams = state.view === 'raceweek' ? [state.raceweekSlug]
        : state.view === 'championship' ? [state.seasonSlug]
        : state.view === 'weekend' ? [state.weekendSlug]
        : state.view === 'driver' ? [state.driverId]
        : state.view === 'team' ? [state.teamId]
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
        state.raceweekSlug = latest?.slug ?? null;
        state.seasonSlug = latest?.slug ?? null;
        state.driverId = STATS.drivers[0]?.id ?? null;
        state.h2hA = STATS.drivers[0]?.id ?? null;
        state.h2hB = STATS.drivers[1]?.id ?? null;

        readHash();
        window.addEventListener('hashchange', readHash);
    } catch (error) {
        console.error(error);
        document.getElementById('appViewport').innerHTML = `
            <section class="fr-stack">
                <h1 class="fr-title">Could not load the data</h1>
                <p class="fr-empty">${esc(error.message)}</p>
                <p class="fr-muted">Are the files in <span class="fr-mono">json/</span>? The receiver writes them after every saved session.</p>
            </section>
        `;
    }
});
