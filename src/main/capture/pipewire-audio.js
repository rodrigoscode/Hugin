/**
 * Wayland provides video through the portal. Audio is an explicitly selected
 * PipeWire playback stream, separate from the Discord call and microphone.
 */

function pipeWirePlaybackStreams(nodes) {
    return nodes.flatMap(node => {
        const props = node?.info?.props;
        if (node?.type !== "PipeWire:Interface:Node" || props?.["media.class"] !== "Stream/Output/Audio") return [];
        const serial = props["object.serial"];
        const pid = props["application.process.id"];
        const binary = props["application.process.binary"];
        const name = props["application.name"];
        if (!Number.isSafeInteger(serial) || serial <= 0 || !/^\d+$/.test(pid) ||
            typeof binary !== "string" || !binary || /discord|vesktop|webcord/i.test(binary) ||
            typeof name !== "string" || !name || /discord|vesktop|webcord|voiceengine/i.test(name)) return [];
        return [{ serial, name: name.slice(0, 80) }];
    });
}

function listPipeWirePlayback() {
    return new Promise((resolve, reject) => {
        execFile("pw-dump", { timeout: 4000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
            if (error) return reject(error);
            try {
                resolve(pipeWirePlaybackStreams(JSON.parse(stdout)));
            } catch (err) {
                reject(err);
            }
        });
    });
}

function pipeWireRecordArgs(serial) {
    return [
        "--target", String(serial),
        "--properties", JSON.stringify({ "node.dont-fallback": true, "node.dont-reconnect": true, "node.dont-move": true }),
        "--rate", "48000", "--channels", "2", "--format", "s16", "--raw", "-"
    ];
}

function waitForPCM(child) {
    return new Promise(resolve => {
        const complete = ready => {
            clearTimeout(timer);
            child.stdout.off("data", onData);
            child.off("error", onStop);
            child.off("exit", onStop);
            resolve(ready);
        };
        const onData = () => complete(true);
        const onStop = () => complete(false);
        const timer = setTimeout(onStop, 3000);
        child.stdout.once("data", onData);
        child.once("error", onStop);
        child.once("exit", onStop);
    });
}

let pipeWireAudioPickerOpen = false;

electron.ipcMain.handle("hugin:portalAudio", async (event, action) => {
    const win = views.get("broadcast");
    const capture = pending;
    if (!PORTAL_CAPTURE || !capture?.portal || !capture.settled || !win || win.isDestroyed() ||
        !mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
        event.senderFrame !== event.sender.mainFrame) return "unavailable";

    const sameBroadcast = () => pending === capture && views.get("broadcast") === win && !win.isDestroyed();
    const active = () => Boolean(systemAudio && systemAudio.exitCode === null && !systemAudio.killed);
    if (action === "status") return active() ? "on" : "off";
    if (action === "stop") {
        stopSystemAudio();
        diagnosticCapture.audioRequested = false;
        diagnosticCapture.audioMode = "none";
        return "off";
    }
    if (action !== "choose" || pipeWireAudioPickerOpen) return "unavailable";

    pipeWireAudioPickerOpen = true;
    let child;
    try {
        const sources = (await listPipeWirePlayback()).slice(0, 12);
        if (!sameBroadcast()) return "unavailable";
        if (!sources.length) {
            await electron.dialog.showMessageBox(mainWindow, {
                type: "info", title: "Áudio da transmissão",
                message: "Nenhum aplicativo com saída de áudio disponível.",
                detail: "Reproduza som no aplicativo e tente novamente."
            });
            return "off";
        }

        const { response } = await electron.dialog.showMessageBox(mainWindow, {
            type: "question", title: "Áudio da transmissão",
            message: "Escolha o aplicativo cujo áudio será transmitido.",
            buttons: ["Cancelar", ...sources.map(({ name }, index) => `${index + 1}. ${name}`)],
            defaultId: 0, cancelId: 0, noLink: true
        });
        const source = sources[response - 1];
        if (!source || !sameBroadcast()) return active() ? "on" : "off";
        const current = await listPipeWirePlayback();
        if (!sameBroadcast() || !current.some(entry => entry.serial === source.serial)) return "off";

        child = startPCM(win.webContents, "pw-record", pipeWireRecordArgs(source.serial));
        const receivedPCM = await waitForPCM(child);
        if (!sameBroadcast()) return "off";
        if (!receivedPCM || systemAudio !== child) throw new Error("PipeWire stream produced no audio");

        diagnosticCapture.audioRequested = true;
        diagnosticCapture.audioMode = "application";
        child.once("exit", () => {
            if (sameBroadcast() && !systemAudio) {
                diagnosticCapture.audioRequested = false;
                diagnosticCapture.audioMode = "none";
            }
        });
        return "on";
    } catch (err) {
        if (child && systemAudio === child) stopSystemAudio();
        log("PipeWire audio unavailable:", String(err));
        if (sameBroadcast()) {
            await electron.dialog.showMessageBox(mainWindow, {
                type: "warning", title: "Áudio da transmissão",
                message: "Não foi possível iniciar a captura de áudio pelo PipeWire."
            }).catch(() => {});
        }
        return "off";
    } finally {
        pipeWireAudioPickerOpen = false;
    }
});
