export function getResultStatusName(status: number): string {
    switch (status) {
        case 0:
            return 'invalid';
        case 1:
            return 'inactive';
        case 2:
            return 'active';
        case 3:
            return 'finished';
        case 4:
            return 'didnotfinish';
        case 5:
            return 'disqualified';
        case 6:
            return 'not classified';
        case 7:
            return 'retired';
        default:
            return `unknown (${status})`;
    }
}

export function getCompoundName(visual: number): string {
    switch (visual) {
        case 7:
            return 'Intermediate';
        case 8:
        case 15:
            return 'Wet';
        case 16:
        case 20:
            return 'Soft';
        case 17:
        case 21:
            return 'Medium';
        case 18:
        case 22:
            return 'Hard';
        case 19:
            return 'Super Soft';
        default:
            return `unknown (${visual})`;
    }
}

export function formatLapTime(ms: number): string {
    if (ms === 0) {
        return '-';
    }

    const minutes = Math.floor(ms / 60000);
    const seconds = Math.floor((ms % 60000) / 1000);

    return `${minutes}:${pad(seconds, 2)}.${pad(ms % 1000, 3)}`;
}

export function formatRaceTime(seconds: number): string {
    if (seconds <= 0) {
        return '-';
    }

    const total = Math.round(seconds * 1000);
    const ms = total % 1000;
    const whole = Math.floor(total / 1000);
    const hours = Math.floor(whole / 3600);

    if (hours > 0) {
        return `${hours}:${pad(Math.floor((whole % 3600) / 60), 2)}:${pad(whole % 60, 2)}.${pad(ms, 3)}`;
    }

    return `${Math.floor(whole / 60)}:${pad(whole % 60, 2)}.${pad(ms, 3)}`;
}

export function parseRaceTime(time: string): number | null {
    const parts = time.split(':');

    if (parts.length < 2 || parts.length > 3) {
        return null;
    }

    const seconds = Number(parts[parts.length - 1]);

    if (Number.isNaN(seconds)) {
        return null;
    }

    let total = Math.round(seconds * 1000);
    let multiplier = 60_000;

    for (let i = parts.length - 2; i >= 0; i--) {
        const value = Number(parts[i]);

        if (!Number.isInteger(value)) {
            return null;
        }

        total += value * multiplier;
        multiplier *= 60;
    }

    return total;
}

function pad(value: number, length: number): string {
    return value.toString().padStart(length, '0');
}
