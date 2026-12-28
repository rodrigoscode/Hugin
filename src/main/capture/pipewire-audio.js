/**
 * System audio for Wayland broadcasts. The portal carries only video, so Hugin records through a
 * PipeWire stream that WirePlumber leaves unlinked and links every playback stream into it except
 * Discord's own, the same mix the Windows process loopback produces without Discord.
 */

const PIPEWIRE_LINK_INTERVAL = 1500;
const PIPEWIRE_EXCLUDED_CLIENT = /discord|vesktop|webcord|voiceengine/i;

function pipeWireRecorderName() {
    return `hugin-broadcast-${process.pid}`;
}

function pipeWireRecordArgs(name) {
    return [
        "--target", "0",
        "--properties", JSON.stringify({
            "node.name": name,
            "node.description": "Hugin",
            "media.name": "Transmissão do Hugin",
            "node.autoconnect": false,
            "node.dont-reconnect": true
        }),
        "--latency", "1024",
        "--rate", "48000", "--channels", "2", "--channel-map", "FL,FR", "--format", "s16", "--raw", "-"
    ];
}

function pipeWireChannelTargets(channel) {
    if (channel === "MONO" || channel === "FC") return ["FL", "FR"];
    if (/^(FL|SL|RL|FLC|RLC|TFL)$/.test(channel)) return ["FL"];
    if (/^(FR|SR|RR|FRC|RRC|TFR)$/.test(channel)) return ["FR"];
    return [];
}

function pipeWireCapturedPlayback(props) {
    if (props?.["media.class"] !== "Stream/Output/Audio") return false;
    return ![props["application.process.binary"], props["application.name"], props["node.name"]]
        .some(value => typeof value === "string" && PIPEWIRE_EXCLUDED_CLIENT.test(value));
}

/** The [output port, input port] pairs still missing to route playback into the recorder. */
function pipeWireSystemAudioLinks(objects, recorderName) {
    const recorder = objects.find(object => object?.type === "PipeWire:Interface:Node" &&
        object.info?.props?.["node.name"] === recorderName &&
        object.info.props["media.class"] === "Stream/Input/Audio");
    if (!recorder) return [];

    const sources = new Set(objects
        .filter(object => object?.type === "PipeWire:Interface:Node" && pipeWireCapturedPlayback(object.info?.props))
        .map(object => object.id));
    const ports = objects.filter(object => object?.type === "PipeWire:Interface:Port");
    const inputs = new Map(ports
        .filter(port => port.info?.props?.["node.id"] === recorder.id && port.info.direction === "input")
        .map(port => [port.info.props["audio.channel"], port.id]));
    const existing = new Set(objects
        .filter(object => object?.type === "PipeWire:Interface:Link")
        .map(link => `${link.info?.["output-port-id"]}:${link.info?.["input-port-id"]}`));

    const links = [];
    for (const port of ports) {
        if (port.info?.direction !== "output" || !sources.has(port.info.props?.["node.id"])) continue;
        for (const channel of pipeWireChannelTargets(port.info.props["audio.channel"])) {
            const input = inputs.get(channel);
            if (input !== undefined && !existing.has(`${port.id}:${input}`)) links.push([port.id, input]);
        }
    }
    return links;
}

function listPipeWireObjects() {
    return new Promise((resolve, reject) => {
        execFile("pw-dump", { timeout: 4000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
            if (error) return reject(error);
            try {
                resolve(JSON.parse(stdout));
            } catch (err) {
                reject(err);
            }
        });
    });
}

/**
 * Records the system mix without Discord into the broadcast window, linking streams that start
 * playing later as they appear.
 */
function startPipeWireSystemAudio(target) {
    if (!target || target.isDestroyed()) return false;
    const name = pipeWireRecorderName();
    const child = startPCM(target, "pw-record", pipeWireRecordArgs(name));
    let linking = false;

    const link = async () => {
        if (linking || systemAudio !== child) return;
        linking = true;
        try {
            const missing = pipeWireSystemAudioLinks(await listPipeWireObjects(), name);
            if (systemAudio !== child) return;
            await Promise.all(missing.map(([output, input]) => new Promise(resolve => {
                execFile("pw-link", [String(output), String(input)], { timeout: 2000 }, error => {
                    if (error && DEBUG_MODE) log("pw-link failed:", String(error).trim());
                    resolve();
                });
            })));
        } catch (err) {
            log("PipeWire audio links:", String(err));
        } finally {
            linking = false;
        }
    };

    const timer = setInterval(link, PIPEWIRE_LINK_INTERVAL);
    const stop = () => clearInterval(timer);
    child.once("spawn", link);
    child.once("exit", stop);
    child.once("error", stop);
    return true;
}
