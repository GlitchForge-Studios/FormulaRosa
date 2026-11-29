import {ResultRepository} from "../repositories/ResultRepository.ts";
import {formatRaceTime, parseRaceTime} from "../parsers/ResultParser.ts";
import type {ChampionshipRow, Penalty, RaceResult, SessionRow} from "../types/ResultTypes.ts";
import {JSON_DIR, JsonParser} from "../parsers/JsonParser.ts";
import {GitPublisher} from "../git/GitPublisher.ts";

const POINTS_PER_POSITION: Record<string, number[]> = {
    Qualifying: [2],
    Sprint: [10, 8, 6, 5, 4, 3, 2, 1],
    Race: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
};

function basePoints(sessionType: string, position: number): number {
    return POINTS_PER_POSITION[sessionType]?.[position - 1] ?? 0;
}

export class ResultService {

    #resultRepository: ResultRepository = new ResultRepository();
    #jsonParser: JsonParser = new JsonParser();
    #gitPublisher: GitPublisher = new GitPublisher();

    public handle(session_uuid: string) {


        const sessionData = this.#resultRepository.receiveSession(session_uuid);

        if (!sessionData) {
            return;
        }

        const resultData = this.#resultRepository.receiveSessionResults(session_uuid)

        const pendingPenalties = this.#resultRepository.receivePendingPenalties();

        this.#applyPenalties(sessionData, resultData, pendingPenalties);

        const championshipData = this.#resultRepository.receiveChampionshipData();

        this.#exportAndPublish(sessionData, championshipData).catch(err => {
            console.error('[EXPORT] Mislukt:', err);
        });
    }

    async #exportAndPublish(session: SessionRow, championshipData: ChampionshipRow[]): Promise<void> {
        await this.#jsonParser.parseOverallChampionship(championshipData);

        await this.#jsonParser.parseRaceWeekend(
            this.#resultRepository.receiveWeekendResults(session.track_name),
            this.#resultRepository.receiveWeekendTyreStints(session.track_name)
        );

        await this.#jsonParser.parseRaceIndex(this.#resultRepository.receiveTrackNames());

        await this.#gitPublisher.publish(JSON_DIR, `Added race result for ${session.track_name} - ${session.session_type}`);
    }

    #applyPenalties(session: SessionRow, results: RaceResult[], pendingPenalties: Penalty[]): RaceResult[] {
        if (session.session_type !== 'Race' && session.session_type !== 'Sprint') {
            return results;
        }

        const rows = results.map(result => ({ ...result }));
        const appliedIds: number[] = [];

        for (const penalty of pendingPenalties) {
            const index = rows.findIndex(row => row.race_number === penalty.race_number);

            if (index === -1 || rows[index].status !== 'finished') {
                continue;
            }

            const time = parseRaceTime(rows[index].total_race_time);

            if (time === null) {
                continue;
            }

            rows[index].total_race_time = formatRaceTime((time + penalty.seconds * 1000) / 1000);
            this.#moveDown(rows, index);
            appliedIds.push(penalty.id);
        }

        if (appliedIds.length === 0) {
            return results;
        }

        this.#rerank(rows, session.session_type);
        this.#resultRepository.applyPendingPenalties(session.session_uuid, rows, appliedIds);

        return rows;
    }

    #moveDown(rows: RaceResult[], index: number): void {
        const newTime = parseRaceTime(rows[index].total_race_time) ?? Infinity;

        while (index + 1 < rows.length) {
            const next = rows[index + 1];
            const nextTime = parseRaceTime(next.total_race_time) ?? Infinity;

            if (next.status !== 'finished' || next.num_of_laps !== rows[index].num_of_laps || nextTime >= newTime) {
                break;
            }

            [rows[index], rows[index + 1]] = [rows[index + 1], rows[index]];
            index++;
        }
    }

    #rerank(rows: RaceResult[], sessionType: string): void {
        const bonus = new Map<number, number>();

        for (const row of rows) {
            const extra = row.points - basePoints(sessionType, row.position);

            if (extra > 0) {
                bonus.set(row.id, extra);
            }
        }

        rows.forEach((row, i) => {
            row.position = i + 1;
            row.points = 0;

            if (row.status === 'finished') {
                row.points = basePoints(sessionType, row.position);

                if (row.position <= 10) {
                    row.points += bonus.get(row.id) ?? 0;
                }
            }
        });
    }
}