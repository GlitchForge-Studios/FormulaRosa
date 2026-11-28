export const TEAMS_BY_ID = new Map<number, string>([
    [209, "ART Grand Prix"],
    [210, "Campos Racing"],
    [211, "Rodin Motorsport"],
    [212, "AIX Racing"],
    [213, "DAMS Lucas Oil"],
    [214, "Hitech Pulse-Eight"],
    [215, "MP Motorsport"],
    [216, "PREMA Racing"],
    [217, "Trident"],
    [218, "Van Amersfoort Racing"],
    [219, "Invicta Racing"],
]);

export function getTeamNameById(teamId: number): string {
    return TEAMS_BY_ID.get(teamId) ?? "Unknown";
}