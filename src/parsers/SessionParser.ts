const TRACK_NAMES: ReadonlyMap<number, string> = new Map([
    [0, 'Melbourne'],
    [2, 'Shanghai'],
    [3, 'Sakhir'],
    [4, 'Catalunya'],
    [5, 'Monaco'],
    [6, 'Montreal'],
    [7, 'Silverstone'],
    [9, 'Hungaroring'],
    [10, 'Spa'],
    [11, 'Monza'],
    [12, 'Singapore'],
    [13, 'Suzuka'],
    [14, 'Abu Dhabi'],
    [15, 'Texas'],
    [16, 'Brazil'],
    [17, 'Austria'],
    [19, 'Mexico'],
    [20, 'Baku'],
    [26, 'Zandvoort'],
    [27, 'Imola'],
    [29, 'Jeddah'],
    [30, 'Miami'],
    [31, 'Las Vegas'],
    [32, 'Losail'],
    [39, 'Silverstone (Reverse)'],
    [40, 'Austria (Reverse)'],
    [41, 'Zandvoort (Reverse)'],
]);

export function parseTrack(trackId: number): string {
    return TRACK_NAMES.get(trackId) ?? 'Unknown';
}

export function parseSessionType(sessionType: number): string {
    switch (sessionType) {
        case 5:
        case 6:
        case 7:
        case 8:
        case 9:
            return 'Qualifying';
        case 15:
            return 'Sprint';
        case 16:
            return 'Race';
        default:
            return 'Practice';
    }
}

export interface SessionInfo {
    sessionType: string;
    trackId: number;
}

export function parseSession(payload: Buffer): SessionInfo | null {
    if (payload.length < 9) {
        return null;
    }

    return {
        sessionType: parseSessionType(payload.readUInt8(6)),
        trackId: payload.readInt8(7),
    };
}
