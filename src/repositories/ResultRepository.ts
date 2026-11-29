import {execute, executeFirst, executeRun} from "../database/Execute.ts";
import {groupBy, join, orderBy, select, where, whereNull} from "../database/QueryBuilder.ts";
import type {ChampionshipRow, Penalty, RaceResult, SessionRow, TyreStintRow, WeekendRow} from "../types/ResultTypes.ts";

export class ResultRepository {

    public receiveSession(session_uuid: string): SessionRow | undefined {
        return executeFirst<SessionRow>(
            where(select('sessions'), 'session_uuid', session_uuid)
        );
    }

    public receiveSessionResults(session_uuid: string): RaceResult[] {
        return execute<RaceResult>(
            orderBy(
                where(select('race_results'), 'session_uuid', session_uuid),
                ['position']
            )
        );
    }

    public receivePendingPenalties() {
        return execute<Penalty>(
            whereNull(select('penalties'), 'applied_session_uuid'),
        )
    }

    public receiveChampionshipData(): ChampionshipRow[] {
        return execute<ChampionshipRow>(
            orderBy(
                groupBy(
                    select('race_results', [
                        'race_number AS driver_number',
                        'driver_name',
                        'team_name',
                        'SUM(points) AS points'
                    ]),
                    ['race_number', 'driver_name', 'team_name']
                ),
                ['points'],
                'DESC'
            )
        );
    }

    // Alle resultaten van een circuit: eerst Qualifying, dan Sprint, dan Race, daarbinnen op positie
    public receiveWeekendResults(track_name: string): WeekendRow[] {
        return execute<WeekendRow>(
            orderBy(
                where(
                    join(
                        select('race_results', ['race_results.*', 'sessions.session_type', 'sessions.track_name', 'sessions.track_id']),
                        'sessions', 'race_results.session_uuid = sessions.session_uuid'
                    ),
                    'sessions.track_name', track_name
                ),
                ["CASE sessions.session_type WHEN 'Qualifying' THEN 1 WHEN 'Sprint' THEN 2 WHEN 'Race' THEN 3 ELSE 4 END", 'race_results.position']
            )
        );
    }

    public receiveWeekendTyreStints(track_name: string): TyreStintRow[] {
        return execute<TyreStintRow>(
            orderBy(
                where(
                    join(
                        join(
                            select('race_result_tyre_stints', ['race_result_tyre_stints.race_result_id', 'race_result_tyre_stints.compound', 'race_result_tyre_stints.end_lap']),
                            'race_results', 'race_result_tyre_stints.race_result_id = race_results.id'
                        ),
                        'sessions', 'race_results.session_uuid = sessions.session_uuid'
                    ),
                    'sessions.track_name', track_name
                ),
                ['race_result_tyre_stints.race_result_id', 'race_result_tyre_stints.stint_number']
            )
        );
    }

    // Elk circuit één keer, in de volgorde waarin ze voor het eerst gereden zijn
    public receiveTrackNames(): string[] {
        const rows = execute<{ track_name: string }>(
            orderBy(
                groupBy(select('sessions', ['track_name']), ['track_name']),
                ['MIN(created_at)']
            )
        );

        return rows.map(row => row.track_name);
    }

    public applyPendingPenalties(session_uuid: string, results: RaceResult[], penaltyIds: number[]): void {
        executeRun({ query: 'BEGIN', params: [] });

        try {
            this.updateRaceResults(results);
            this.updatePendingPenalties(session_uuid, penaltyIds);
            executeRun({ query: 'COMMIT', params: [] });
        } catch (err) {
            executeRun({ query: 'ROLLBACK', params: [] });
            throw err;
        }
    }

    public updateRaceResults(results: RaceResult[]): void {
        for (const result of results) {
            executeRun({
                query: 'UPDATE race_results SET position = ?, total_race_time = ?, points = ?, status = ? WHERE id = ?',
                params: [result.position, result.total_race_time, result.points, result.status, result.id],
            });
        }
    }

    public updatePendingPenalties(session_uuid: string, penaltyIds: number[]): void {
        for (const id of penaltyIds) {
            executeRun({
                query: 'UPDATE penalties SET applied_session_uuid = ?, applied_at = CURRENT_TIMESTAMP WHERE id = ?',
                params: [session_uuid, id],
            });
        }
    }
}