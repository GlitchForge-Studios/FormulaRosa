import type {ChampionshipRow, TyreStintRow, WeekendRow} from "../types/ResultTypes.ts";
import type {RaceIndex, RaceWeekend, WeekendResult, WeekendTyreStint} from "../types/ExportTypes.ts";
import { writeFile, mkdir } from 'fs/promises';
import { dirname } from 'path';

export const JSON_DIR = 'json';

export class JsonParser {

    public async parseOverallChampionship(data: ChampionshipRow[]): Promise<void> {
        await this.#writeJson(`${JSON_DIR}/championship.json`, data);
    }

    public async parseRaceWeekend(rows: WeekendRow[], stints: TyreStintRow[]): Promise<void> {
        if (rows.length === 0) {
            return;
        }

        const stintsByResult = new Map<number, WeekendTyreStint[]>();

        for (const stint of stints) {
            const list = stintsByResult.get(stint.race_result_id) ?? [];
            list.push({ compound: stint.compound, end_lap: stint.end_lap });
            stintsByResult.set(stint.race_result_id, list);
        }

        const weekend: RaceWeekend = {
            track_name: rows[0].track_name,
            track_id: rows[0].track_id,
            qualifying: [],
            sprint: [],
            race: [],
        };

        for (const row of rows) {
            const result: WeekendResult = {
                position: row.position,
                race_number: row.race_number,
                driver_name: row.driver_name,
                team_name: row.team_name,
                num_laps: row.num_of_laps,
                total_race_time: row.total_race_time,
                best_lap_time: row.best_lap_time,
                points: row.points,
                status: row.status,
            };

            const resultStints = stintsByResult.get(row.id);
            if (resultStints && resultStints.length > 0) {
                result.tyre_stints = resultStints;
            }

            switch (row.session_type) {
                case 'Qualifying':
                    weekend.qualifying.push(result);
                    break;
                case 'Sprint':
                    weekend.sprint.push(result);
                    break;
                case 'Race':
                    weekend.race.push(result);
                    break;
            }
        }

        await this.#writeJson(`${JSON_DIR}/races/${raceFileName(weekend.track_name)}`, weekend);
    }

    public async parseRaceIndex(trackNames: string[]): Promise<void> {
        const index: RaceIndex[] = trackNames.map(track_name => ({
            track_name,
            file: raceFileName(track_name),
        }));

        await this.#writeJson(`${JSON_DIR}/races/index.json`, index);
    }

    async #writeJson(filePath: string, data: unknown): Promise<void> {
        await mkdir(dirname(filePath), { recursive: true });
        await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
    }
}

function raceFileName(trackName: string): string {
    return `${trackName.toLowerCase()}.json`;
}
