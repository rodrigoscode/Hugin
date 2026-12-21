const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = path => readFileSync(resolve(__dirname, "..", path), "utf8");

for (const role of ["identify", "announce"]) {
    test(`${role} publishes synthetic video without opening display capture`, async () => {
        let realCaptures = 0;
        const video = { getVideoTracks: () => [{}] };
        const canvas = {
            getContext: () => ({ fillRect() {} }),
            captureStream: fps => {
                assert.equal(fps, 1);
                return video;
            }
        };
        const context = vm.createContext({
            process: { argv: [`--hugin-role=${role}`] },
            require: () => ({
                ipcRenderer: { on() {} },
                contextBridge: { executeInMainWorld: ({ func }) => func() }
            }),
            navigator: { mediaDevices: { getDisplayMedia: async () => { realCaptures++; } } },
            document: { createElement: () => canvas },
            window: { addEventListener() {} },
            setInterval() {}
        });
        vm.runInContext(source("src/preload/view-preload.js"), context);
        const stream = await context.navigator.mediaDevices.getDisplayMedia({ video: true });
        assert.equal(stream, video);
        assert.equal(realCaptures, 0);
        assert.equal(canvas.width, 4);
        assert.equal(canvas.height, 2);
    });
}

function captureSession(role, sources, pending = { sourceId: "screen:1:0", audio: false }) {
    let handler;
    const enumerations = [];
    const diagnostics = [];
    const session = {
        setUserAgent() {},
        setPermissionRequestHandler() {},
        setPermissionCheckHandler() {},
        setDisplayMediaRequestHandler: value => { handler = value; }
    };
    const context = vm.createContext({
        sessionReady: false,
        PARTITION: "test",
        CHROME_UA: "test",
        DEBUG_MODE: false,
        pending,
        electron: {
            session: { fromPartition: () => session },
            desktopCapturer: {
                getSources: async options => { enumerations.push(options); return sources; }
            }
        },
        roleForWebContents: () => role,
        diagnosticCapture: { source: "screen" },
        diagnosticCaptureContext: () => ({}),
        recordDiagnostic: (name, fields) => diagnostics.push({ name, fields }),
        watchSharedWindow() {},
        log() {}
    });
    vm.runInContext(source("src/main/capture/session.js"), context);
    context.prepareSession();
    return {
        enumerations,
        diagnostics,
        replacePending: value => { context.pending = value; },
        request: async () => {
            const replies = [];
            await handler({ frame: {} }, response => replies.push(response));
            assert.equal(replies.length, 1);
            return replies[0];
        }
    };
}

test("identity and viewer windows cannot open a real source even if the preload fails", async () => {
    for (const role of ["identify", "announce", "watch", null]) {
        const session = captureSession(role, [{ id: "screen:1:0" }]);
        assert.deepEqual(Object.keys(await session.request()), []);
        assert.equal(session.enumerations.length, 0);
    }
});

test("broadcast resolves only the chosen source without generating thumbnails", async () => {
    const chosen = { id: "screen:1:0", name: "Screen 1" };
    const session = captureSession("broadcast", [{ id: "screen:2:0" }, chosen]);
    assert.equal((await session.request()).video, chosen);
    assert.equal(session.enumerations.length, 1);
    const options = session.enumerations[0];
    assert.equal(Array.from(options.types).join(","), "screen");
    assert.equal(options.thumbnailSize.width, 0);
    assert.equal(options.thumbnailSize.height, 0);
    assert.equal(options.fetchWindowIcons, false);
    assert.equal(session.diagnostics[0].name, "capture.resolved");
    assert.equal(session.diagnostics[0].fields.source, "screen");
    assert.equal(session.diagnostics[0].fields.audioMode, "none");
    assert.equal(JSON.stringify(session.diagnostics).includes(chosen.name), false);
});

test("a missing capture source does not silently select another screen", async () => {
    const session = captureSession("broadcast", [{ id: "screen:2:0" }]);
    assert.deepEqual(Object.keys(await session.request()), []);
    assert.equal(session.diagnostics[0].name, "capture.failed");
    assert.equal(session.diagnostics[0].fields.reason, "missing_source");
});

test("Wayland uses the portal result once without matching a prior source ID", async () => {
    const chosen = { id: "window:456:0", name: "Portal window" };
    const session = captureSession("broadcast", [chosen], { portal: true });
    const first = session.request();
    const second = session.request();
    assert.equal((await first).video, chosen);
    assert.deepEqual(Object.keys(await second), []);
    assert.equal(session.enumerations.length, 1);
    assert.deepEqual(Array.from(session.enumerations[0].types), ["screen", "window"]);
});

test("cancelling the Wayland picker rejects the pending broadcast", async () => {
    let failure;
    const session = captureSession("broadcast", [], {
        portal: true,
        reject: err => { failure = err; }
    });
    assert.deepEqual(Object.keys(await session.request()), []);
    assert.match(failure.message, /cancelada/);
});

test("a portal selection from a superseded broadcast is discarded", async () => {
    const selection = Promise.withResolvers();
    const session = captureSession("broadcast", selection.promise, { portal: true });
    const request = session.request();
    session.replacePending(null);
    selection.resolve([{ id: "screen:7:0" }]);
    assert.deepEqual(Object.keys(await request), []);
    assert.equal(session.enumerations.length, 1);
});

test("viewer windows never invoke the portal even while a portal broadcast is pending", async () => {
    const session = captureSession("watch", [{ id: "screen:7:0" }], { portal: true });
    assert.deepEqual(Object.keys(await session.request()), []);
    assert.equal(session.enumerations.length, 0);
});

function sharePicker({ portalCapture, beginBroadcast, state = { room: "room-a", broadcasting: false } }) {
    const context = vm.createContext({
        native: { portalCapture },
        beginBroadcast,
        state,
        closeLivePreview() {},
        log() {}
    });
    vm.runInContext(source("src/renderer/ui/share-modal.js"), context);
    let customPickerCalls = 0;
    context.openShareModal = () => { customPickerCalls++; };
    return { open: () => context.openSharePicker(), customPickerCalls: () => customPickerCalls };
}

test("Wayland enters portal capture directly and ignores repeat clicks until the attempt ends", async () => {
    const first = Promise.withResolvers();
    const requests = [];
    const picker = sharePicker({
        portalCapture: true,
        beginBroadcast(choice) {
            requests.push(choice);
            return requests.length === 1 ? first.promise : true;
        }
    });
    const sharing = picker.open();
    await picker.open();
    assert.equal(picker.customPickerCalls(), 0);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].captureMode, "portal");
    assert.equal(requests[0].source.kind, "screen");
    assert.equal(requests[0].source.id, undefined);
    first.resolve(false);
    assert.equal(await sharing, false);
    assert.equal(await picker.open(), true);
    assert.equal(requests.length, 2);
});

test("a failed direct picker can be retried and the custom picker remains the fallback", async () => {
    let attempts = 0;
    const direct = sharePicker({
        portalCapture: true,
        beginBroadcast() {
            if (++attempts === 1) throw new Error("capture unavailable");
            return true;
        }
    });
    await direct.open();
    assert.equal(await direct.open(), true);

    const fallback = sharePicker({
        portalCapture: false,
        beginBroadcast: () => assert.fail("fallback should wait for a source")
    });
    await fallback.open();
    assert.equal(fallback.customPickerCalls(), 1);
});

test("portal preload requests video once and reports when the track ends", async () => {
    let nativeCalls = 0;
    let videoEnded;
    const sent = [];
    const listeners = new Map();
    const track = { addEventListener(name, handler) {
        if (name === "ended") videoEnded = handler;
    } };
    const stream = { getVideoTracks: () => [track] };
    const window = {
        addEventListener: (name, handler) => listeners.set(name, handler),
        postMessage: data => listeners.get("message")({ source: window, data })
    };
    const context = vm.createContext({
        process: { argv: ["--hugin-role=broadcast", "--hugin-portal-capture"] },
        require: () => ({
            ipcRenderer: { on() {}, send: (...args) => sent.push(args) },
            contextBridge: { executeInMainWorld: ({ func }) => func() }
        }),
        window,
        navigator: { mediaDevices: { getDisplayMedia: async constraints => {
            nativeCalls++;
            assert.equal(constraints.audio, false);
            return stream;
        } } },
        setInterval() {}
    });
    vm.runInContext(source("src/preload/view-preload.js"), context);
    const capture = context.navigator.mediaDevices.getDisplayMedia;
    assert.deepEqual(await Promise.all([capture({ audio: true }), capture({ audio: true })]), [stream, stream]);
    assert.equal(nativeCalls, 1);
    assert.equal(track.contentHint, "motion");
    videoEnded();
    assert.deepEqual(sent, [["hugin:portalCapture", "ready"], ["hugin:broadcastSourceEnded"]]);
});

test("PipeWire offers playback sources and excludes Discord, voice inputs and invalid targets", () => {
    const handlers = new Map();
    const context = vm.createContext({
        electron: { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } }
    });
    vm.runInContext(source("src/main/capture/pipewire-audio.js"), context);
    const node = (serial, binary, name, mediaClass = "Stream/Output/Audio") => ({
        type: "PipeWire:Interface:Node",
        info: { props: {
            "object.serial": serial,
            "application.process.id": "42",
            "application.process.binary": binary,
            "application.name": name,
            "media.class": mediaClass
        } }
    });
    const sources = context.pipeWirePlaybackStreams([
        node(10, "chrome", "Google Chrome"),
        node(11, "Discord", "WEBRTC VoiceEngine"),
        node(12, "Vesktop", "Vesktop"),
        node(13, "recorder", "Recorder", "Stream/Input/Audio"),
        node(14, "player", "Discord"),
        node("invalid", "player", "Player"),
        node(15, "", "Unknown")
    ]);
    assert.deepEqual(Array.from(sources, entry => entry.serial), [10]);
    const args = context.pipeWireRecordArgs(10);
    assert.deepEqual(Array.from(args.slice(0, 2)), ["--target", "10"]);
    assert.deepEqual(JSON.parse(args[3]), {
        "node.dont-fallback": true,
        "node.dont-reconnect": true,
        "node.dont-move": true
    });
});
