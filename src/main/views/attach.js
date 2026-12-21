/**
 * Creating role windows, probing them and taking frames for previews.
 */

electron.ipcMain.handle("hugin:attachView", async (_e, request) => {
    const { role, url, bounds, visible, sourceId, audio, captureMode } = request ?? {};
    if (!role || !url) throw new Error("role and url are required");
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error("main window unavailable");

    const portal = captureMode === "portal";
    if (portal && (role !== "broadcast" || !PORTAL_CAPTURE)) throw new Error("System capture is unavailable");
    if (portal && pending?.portal && !pending.settled) throw new Error("System capture is already pending");
    const captureReady = portal ? Promise.withResolvers() : null;
    if (portal) log("portal broadcast requested");
    if (role === "broadcast") {
        Object.assign(diagnosticCapture, {
            run: diagnosticAlias(request.diagnosticContext?.run, "run"),
            operation: diagnosticAlias(request.diagnosticContext?.operation, "operation"),
            status: "requested", source: portal ? "screen" : sourceId ? (String(sourceId).startsWith("screen:") ? "screen" : "window") : "camera",
            audioRequested: !portal && Boolean(audio), audioMode: "none"
        });
        pending = portal || sourceId
            ? {
                  sourceId,
                  audio: !portal && Boolean(audio),
                  portal,
                  ...(captureReady ?? {}),
                  systemAudio: !portal && Boolean(audio) && String(sourceId).startsWith("screen:") && processLoopbackSupported()
              }
            : null;
        if (process.platform === "win32") honorTimerResolution(Boolean(sourceId));
        stopWindowWatcher();
        stopSystemAudio();
        if (!portal && !pencilShortcutRegistered) {
            pencilShortcutRegistered = electron.globalShortcut.register(PENCIL_SHORTCUT, () => {
                toggleAnnotate().catch(err => log("pencil:", String(err)));
            });
            log("pencil shortcut registered:", pencilShortcutRegistered);
        }
    }

    prepareSession();
    destroyView(role);

    const win = new OriginalBrowserWindow({
        parent: mainWindow,
        show: false,
        frame: false,
        transparent: false,
        backgroundColor: "#000000",
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hasShadow: false,
        roundedCorners: false,
        focusable: true,
        acceptFirstMouse: false,
        webPreferences: {
            partition: PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
            preload: join(__dirname, "viewPreload.js"),
            additionalArguments: [
                `--hugin-role=${role}`,
                ...(portal ? ["--hugin-portal-capture"] : []),
                ...(role === "broadcast" && (portal || pending?.systemAudio) ? ["--hugin-system-audio"] : [])
            ]
        }
    });

    const capture = portal ? pending : null;
    views.set(role, win);
    recordDiagnostic("view.created", { role });
    win.setMenuBarVisibility(false);
    allowClose(win);
    win.webContents.setAudioMuted(true);

    win.on("closed", () => {
        captureReady?.reject(new Error("Captura encerrada."));
        if (portal && pending === capture) pending = null;
        recordDiagnostic("view.closed", { role, reason: "closed" });
        if (views.get(role) === win) views.delete(role);
    });
    win.webContents.on("did-fail-load", (_event, code) => recordDiagnostic("view.failed", { role, reason: "load_failed", code }));
    win.webContents.on("render-process-gone", (_event, details) => {
        captureReady?.reject(new Error("O processo de captura foi encerrado."));
        recordDiagnostic("view.failed", { role, reason: "process_gone", processReason: details?.reason });
    });

    if (visible !== false && bounds) applyViewBounds(role, bounds, true);

    const captureTimeout = portal
        ? setTimeout(() => captureReady.reject(new Error("Tempo esgotado ao iniciar a captura.")), 120000)
        : null;
    try {
        const loaded = win.loadURL(url, { userAgent: CHROME_UA });
        if (portal) await Promise.all([loaded, captureReady.promise]);
        else await loaded;
        recordDiagnostic("view.loaded", { role });
    } catch (err) {
        if (role === "broadcast" && (!portal || pending === capture)) diagnosticCapture.status = "failed";
        recordDiagnostic("view.failed", { role, reason: portal ? "capture_failed" : "load_failed" });
        if (portal && views.get(role) === win) {
            if (pending === capture) pending = null;
            destroyView(role);
        }
        throw err;
    } finally {
        if (captureTimeout) clearTimeout(captureTimeout);
        if (capture) capture.settled = true;
    }

    log(`window "${role}" loaded`, visible === false ? "(hidden)" : "(in panel)");
    if (DEBUG_MODE) setTimeout(() => probeView(role), 6000);
    return true;
});

const PROBE = `(() => {
    const videos = [...document.querySelectorAll("video")].map(v => {
        const r = v.getBoundingClientRect();
        return {
            vw: v.videoWidth, vh: v.videoHeight, ready: v.readyState,
            paused: v.paused, muted: v.muted,
            box: Math.round(r.width) + "x" + Math.round(r.height),
            visible: r.width > 0 && r.height > 0
        };
    });
    let mirror = "no canvas";
    const target = document.getElementById("hugin-mirror");
    if (target) mirror = target.width + "x" + target.height;
    return JSON.stringify({
        title: document.title,
        videos,
        mirror,
        text: (document.body?.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 120)
    });
})()`;

async function probeView(role) {
    const win = views.get(role);
    if (!win || win.isDestroyed()) return;

    try {
        const result = await win.webContents.executeJavaScript(PROBE, true);
        log(`probe "${role}":`, String(result).slice(0, 500));
    } catch (err) {
        log(`probe "${role}" failed:`, String(err));
    }
}

/**
 * Script returning one JPEG frame from a stream's <video>, or from the first one.
 */
const snapshotScript = streamId => `(() => {
    const target = ${JSON.stringify(streamId ?? null)};
    const videos = [...document.querySelectorAll("video")];
    const v = target
        ? videos.find(x => (x.dataset.sid || x.parentElement?.dataset?.sid) === target)
        : videos[0];
    if (!v || !v.videoWidth || v.readyState < 2) return null;
    const w = 480;
    const h = Math.max(1, Math.round(w * v.videoHeight / v.videoWidth));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    try {
        c.getContext("2d").drawImage(v, 0, 0, w, h);
        return c.toDataURL("image/jpeg", 0.7);
    } catch { return null; }
})()`;

electron.ipcMain.handle("hugin:snapshotView", async (_e, request) => {
    const win = views.get(request?.role);
    if (!win || win.isDestroyed()) return null;

    try {
        return await win.webContents.executeJavaScript(snapshotScript(request?.streamId), true);
    } catch {
        return null;
    }
});
