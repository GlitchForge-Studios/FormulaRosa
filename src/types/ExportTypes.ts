export interface RaceWeekend {
    track_name: string;
    track_id: number;
    qualifying: WeekendResult[];
    sprint: WeekendResult[];
    race: WeekendResult[];
}

export interface WeekendResult {
    position: number;
    race_number: number;
    driver_name: string;
    team_name: string;
    num_laps: number;
    total_race_time: string;
    best_lap_time: string;
    points: number;
    status: string;
    tyre_stints?: WeekendTyreStint[];
}

export interface WeekendTyreStint {
    compound: string;
    end_lap: number;
}

export interface RaceIndex {
    track_name: string;
    file: string;
}
