export interface Participant {
    aiControlled: boolean;
    driverId: number;
    teamId: number;
    raceNumber: number;
    name: string;
}

const MAX_PARTICIPANTS = 22;
const NAME_START = 7;
const NAME_END = 55;

export function parseParticipants(payload: Buffer): Participant[] {
    const participants: Participant[] = [];

    if (payload.length < 1) {
        return participants;
    }

    const numCars = Math.min(payload.readUInt8(0), MAX_PARTICIPANTS);
    const body = payload.subarray(1);
    const perCar = Math.floor(body.length / MAX_PARTICIPANTS);

    if (perCar < NAME_END) {
        return participants;
    }

    for (let i = 0; i < numCars; i++) {
        const rec = body.subarray(i * perCar, (i + 1) * perCar);

        participants.push({
            aiControlled: rec.readUInt8(0) === 1,
            driverId: rec.readUInt8(1),
            teamId: rec.readUInt8(3),
            raceNumber: rec.readUInt8(5),
            name: readCString(rec.subarray(NAME_START, NAME_END)),
        });
    }

    return participants;
}

function readCString(buf: Buffer): string {
    const end = buf.indexOf(0);
    return buf.toString('utf8', 0, end === -1 ? buf.length : end);
}
