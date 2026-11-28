import * as dgram from "node:dgram";
import type { PacketProcessor } from './PacketProcessor.ts';

export class UdpReceiver {

    #socket: dgram.Socket;
    #processor: PacketProcessor;

    constructor(processor: PacketProcessor) {
        this.#socket = dgram.createSocket('udp4');
        this.#processor = processor;
    }

    public setup() {
        this.#socket.on('message', (msg) => {
            this.#processor.handle(msg);
        });

        this.#socket.on('error', (err) => console.error('UDP error:', err));
        this.#socket.bind(20777, '0.0.0.0');
    }

    public stop() {
        this.#socket.close();
    }
}