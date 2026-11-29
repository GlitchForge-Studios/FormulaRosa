export interface RaceSession {
    session_uuid: string;
    track_name: string;
    track_id: number;
    session_type: string;
    created_at: string;
    results: RaceResult[];
}

export type SessionRow = Omit<RaceSession, 'results'>;

export interface RaceResult {
    id: number;
    position: number;
    race_number: number;
    driver_name: string;
    num_of_laps: number;
    total_race_time: string;
    best_lap_time: string;
    points: number;
    status: string;
    team_name: string;
}

export interface WeekendRow extends RaceResult {
    session_type: string;
    track_name: string;
    track_id: number;
}

export interface TyreStintRow {
    race_result_id: number;
    compound: string;
    end_lap: number;
}

export interface Penalty {
    id: number;
    race_number: number;
    driver_name: string;
    seconds: number;
    origin_session_uuid: string;
    applied_session_uuid: string | null;
    created_at: string;
    applied_at: string | null;
}

export interface ChampionshipRow {
    driver_number: number;
    driver_name: string;
    team_name: string;
    points: number;
}