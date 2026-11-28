import { UdpReceiver } from './udp/UdpReceiver.ts';
import { PacketProcessor } from './udp/PacketProcessor.ts';
import {databaseInitialize} from "./database/Database.ts";

startup();

function startup() {

    databaseInitialize();

    const udpReceiver = new UdpReceiver(new PacketProcessor());
    udpReceiver.setup();

    process.on('SIGINT', () => {
        udpReceiver.stop();
    });
}
