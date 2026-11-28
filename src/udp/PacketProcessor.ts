import { HEADER_SIZE, parseHeader } from '../parsers/PacketHeader.ts';
import { parseSession } from '../parsers/SessionParser.ts';
import {parseParticipants, type Participant} from "../parsers/ParticipantParser.ts";
import {ClassificationService} from "../services/ClassificationService.ts";

export class PacketProcessor {

    #currentSessionType: string = 'Unknown';
    #currentTrackId: number = -1;
    #participants: Participant[] = [];
    #participantsSessionUid: bigint | null = null;
    #classificationService: ClassificationService = new ClassificationService();


    public handle(msg: Buffer): void {
        if (msg.length < HEADER_SIZE) {
            return;
        }

        const header = parseHeader(msg);
        const payload = msg.subarray(HEADER_SIZE);

        try {
            switch (header.packetId) {
                case 1:
                    this.#handleSession(payload);
                    break;
                case 4:
                    this.#handleParticipants(header.sessionUid, payload);
                    break;
                case 8:
                    this.#handleClassification(header.sessionUid, payload);
                    break;
            }
        } catch (err) {
            console.error(`Error in packet ${header.packetId}:`, err);
        }
    }

    #handleSession(payload: Buffer): void {
        const session = parseSession(payload);

        if (!session) {
            return;
        }

        this.#currentSessionType = session.sessionType;
        this.#currentTrackId = session.trackId;
    }

    // Alleen de eerste (niet-lege) deelnemerslijst per sessie bewaren, net als in GoData.
    // Aan het eind van de race meldt de game minder actieve auto's, en dan zou de speler wegvallen.
    #handleParticipants(sessionUid: bigint, payload: Buffer): void {
        if (sessionUid === this.#participantsSessionUid) {
            return;
        }

        const participants = parseParticipants(payload);

        if (participants.length === 0) {
            return;
        }

        this.#participants = participants;
        this.#participantsSessionUid = sessionUid;
    }

    #handleClassification(sessionUid: bigint, payload: Buffer): void {
        if (this.#currentTrackId < 0) {
            return;
        }

        if (!this.#currentSessionType) {
           return;
        }

        if (this.#participants.length < 1) {
            return;
        }

        this.#classificationService.saveClassification(sessionUid, payload, this.#currentTrackId, this.#currentSessionType, this.#participants)
    }
}