export interface FinalClassificationPacket {
    session: ClassificationSession;
    numCars: number;
    classifications: FinalClassification[];
}

export interface ClassificationSession {
    session_uuid: string;
    track_name: string;
    track_id: number;
    session_type: string;
}


export interface FinalClassification {
    session_uuid: string;
    race_number: number;
    driver_name: string;
    team_name: string;
    status: string;
    best_lap_time: string;
    total_race_time: string;
    position: number;
    numLaps: number;
    gridPosition: number;
    points: number;
    numPitStops: number;
    resultStatus: number;
    resultReason: number;
    bestLapTimeInMS: number;
    totalRaceTime: number;
    penaltiesTime: number;
    numPenalties: number;
    numTyreStints: number;
    tyreStints: TyreStint[];
}


export interface TyreStint {
    compound: string;
    compoundActual: number;
    compoundVisual: number;
    endLap: number;
}
