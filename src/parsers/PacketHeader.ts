export const HEADER_SIZE = 29;

export interface PacketHeader {
    packetFormat: number;
    gameYear: number;
    gameMajor: number;
    gameMinor: number;
    packetVersion: number;
    packetId: number;
    sessionUid: string;
    playerCarIndex: number;
}

export function parseHeader(msg: Buffer): PacketHeader {
    return {
        packetFormat: msg.readUInt16LE(0),
        gameYear: msg.readUInt8(2),
        gameMajor: msg.readUInt8(3),
        gameMinor: msg.readUInt8(4),
        packetVersion: msg.readUInt8(5),
        packetId: msg.readUInt8(6),
        sessionUid: msg.readBigUInt64LE(7).toString(),
        playerCarIndex: msg.readUInt8(27),
    };
}
