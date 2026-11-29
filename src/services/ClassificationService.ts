import type {Participant} from "../parsers/ParticipantParser.ts";
import {ClassificationRepository} from "../repositories/ClassificationRepository.ts";
import {getTrackNameById} from "../parsers/TrackParser.ts";
import {getTeamNameById} from "../parsers/TeamParser.ts";
import {formatLapTime, formatRaceTime, getCompoundName, getResultStatusName} from "../parsers/ResultParser.ts";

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

export class ClassificationService {

    #lastSessionId: bigint | null = null;
    #classificationRepository: ClassificationRepository = new ClassificationRepository();

    public saveClassification(sessionUid: bigint, payload: Buffer, currentTrackId: number, currentSessionType: string, participants: Participant[]) {

        if (sessionUid === this.#lastSessionId)
        {
            return;
        }


        const formattedPayload = this.#parsePayload(payload, {
            session_uuid: sessionUid.toString(),
            track_name: getTrackNameById(currentTrackId) ?? 'Unknown',
            track_id: currentTrackId,
            session_type: currentSessionType,
        }, participants);

        this.#processFinalClassification(formattedPayload);

        this.#lastSessionId = sessionUid;
    }

    #processFinalClassification(payload: FinalClassificationPacket) {
        this.#classificationRepository.saveSession(payload.session);

        for (let classification of payload.classifications) {
            const raceResultId = this.#classificationRepository.saveRaceResult(classification);
            this.#classificationRepository.saveTireStints(raceResultId, classification.tyreStints);

            if (classification.penaltiesTime <= 0) {
                continue;
            }

            this.#classificationRepository.savePenalties(classification)
        }

        console.log(`parsed results for ${payload.session.track_name}:  ${payload.session.session_type}`);
    }

    #parsePayload(msg: Buffer, session: ClassificationSession, participants: Participant[]): FinalClassificationPacket {
        const CAR_SIZE = 46;
        const MAX_STINTS = 8;

        const numCars = Math.min(msg.readUInt8(0), 22);
        const classifications: FinalClassification[] = [];

        for (let i = 0; i < numCars; i++) {
            const car = msg.subarray(1 + i * CAR_SIZE, 1 + (i + 1) * CAR_SIZE);

            if (car.length < CAR_SIZE) {
                break;
            }

            const participant = participants[i];
            const resultStatus = car.readUInt8(5);
            const bestLapTimeInMS = car.readUInt32LE(7);
            const totalRaceTime = car.readDoubleLE(11);

            const classification: FinalClassification = {
                session_uuid: session.session_uuid,
                race_number: participant?.raceNumber ?? 0,
                driver_name: participant?.name ?? 'Unknown',
                team_name: participant ? getTeamNameById(participant.teamId) ?? 'Unknown' : 'Unknown',
                status: getResultStatusName(resultStatus),
                best_lap_time: formatLapTime(bestLapTimeInMS),
                total_race_time: formatRaceTime(totalRaceTime),
                position: car.readUInt8(0),
                numLaps: car.readUInt8(1),
                gridPosition: car.readUInt8(2),
                points: car.readUInt8(3),
                numPitStops: car.readUInt8(4),
                resultStatus,
                resultReason: car.readUInt8(6),
                bestLapTimeInMS,
                totalRaceTime,
                penaltiesTime: car.readUInt8(19),
                numPenalties: car.readUInt8(20),
                numTyreStints: Math.min(car.readUInt8(21), MAX_STINTS),
                tyreStints: [],
            };

            for (let j = 0; j < classification.numTyreStints; j++) {
                const compoundVisual = car.readUInt8(22 + MAX_STINTS + j);
                const endLap = car.readUInt8(22 + MAX_STINTS * 2 + j);

                classification.tyreStints.push({
                    compound: getCompoundName(compoundVisual),
                    compoundActual: car.readUInt8(22 + j),
                    compoundVisual,
                    endLap: endLap === 255 ? classification.numLaps : endLap,
                });
            }

            classifications.push(classification);
        }

        return {
            session,
            numCars,
            classifications,
        };
    }
}