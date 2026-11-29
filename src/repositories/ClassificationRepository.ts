import type {ClassificationSession, FinalClassification, TyreStint} from "../services/ClassificationService.ts";
import {insert} from "../database/QueryBuilder.ts";
import {executeRun} from "../database/Execute.ts";

export class ClassificationRepository {

    public saveSession(payload: ClassificationSession) {
        executeRun(insert('sessions', { ...payload }));
    }

    public saveRaceResult(classification: FinalClassification): number {
        const { lastInsertRowid } = executeRun(insert('race_results', {
            session_uuid: classification.session_uuid,
            position: classification.position,
            race_number: classification.race_number,
            driver_name: classification.driver_name,
            num_of_laps: classification.numLaps,
            total_race_time: classification.total_race_time,
            best_lap_time: classification.best_lap_time,
            points: classification.points,
            status: classification.status,
            team_name: classification.team_name,
        }));

        return Number(lastInsertRowid);
    }

    public saveTireStints(raceResultId: number, tyreStints: TyreStint[]) {
        let startLap = 1;

        tyreStints.forEach((stint, index) => {
            executeRun(insert('race_result_tyre_stints', {
                race_result_id: raceResultId,
                stint_number: index + 1,
                compound: stint.compound,
                start_lap: startLap,
                end_lap: stint.endLap,
            }));

            startLap = stint.endLap + 1;
        });
    }

    public savePenalties(classification: FinalClassification ) {
        executeRun(insert( 'penalties',
            {
                race_number: classification.race_number,
                driver_name: classification.driver_name,
                seconds: 5,
                origin_session_uuid: classification.session_uuid,
                applied_session_uuid: null,
                applied_at: null
            }
        ))
    }


}