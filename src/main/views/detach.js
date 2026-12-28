/**
 * Detaching and reporting on role windows.
 */

electron.ipcMain.handle("hugin:detachView", (_e, request) => {
    const role = request?.role;

    if (role)
        destroyView(role, {
            notifyViewers: true
        });
    else
        for (const key of [...views.keys()])
            destroyView(key, {
                notifyViewers: true
            });

    if (!role || role === "broadcast") {
        Object.assign(diagnosticCapture, { status: "idle", source: "none", audioRequested: false, audioMode: "none" });
        pending = null;
        if (process.platform === "win32") honorTimerResolution(false);
        stopWindowWatcher();
        stopSystemAudio();
        closeAnnotate();
        if (pencilShortcutRegistered) {
            electron.globalShortcut.unregister(PENCIL_SHORTCUT);
            pencilShortcutRegistered = false;
        }
    }

    return true;
});

electron.ipcMain.on("hugin:portalCapture", (event, result) => {
    const win = views.get("broadcast");
    if (!pending?.portal || !pending.requested || !win || win.isDestroyed() ||
        win.webContents.id !== event.sender.id || event.senderFrame !== win.webContents.mainFrame) return;
    if (result === "ready") {
        log("portal video track ready");
        const audio = pending.audio && startPipeWireSystemAudio(win.webContents);
        const audioMode = audio ? "system_excluding_discord" : "none";
        log("broadcast audio:", audio ? "system audio without Discord (PipeWire)" : "none");
        Object.assign(diagnosticCapture, { status: "resolved", audioMode });
        recordDiagnostic("capture.resolved", { ...diagnosticCaptureContext(), source: "screen", audioMode });
        pending.resolve();
    } else if (result === "failed") {
        pending.reject(new Error("O sistema não disponibilizou o vídeo da fonte selecionada."));
    }
});

electron.ipcMain.on("hugin:broadcastSourceEnded", event => {
    const win = views.get("broadcast");
    if (!win || win.isDestroyed() || win.webContents.id !== event.sender.id) return;
    diagnosticCapture.status = "ended";
    recordDiagnostic("capture.ended", { ...diagnosticCaptureContext(), reason: "source_ended" });
    log("broadcast source ended (application closed?)");
    notifyEnded("source-ended");
});

electron.ipcMain.on("hugin:viewVideoCount", (event, payload) => {
    let role = null;

    for (const [key, win] of views) {
        if (!win.isDestroyed() && win.webContents.id === event.sender.id) {
            role = key;
            break;
        }
    }

    if (!mainWindow || mainWindow.isDestroyed()) return;

    try {
        mainWindow.webContents.send("hugin:videoCount", {
            role,
            count: payload?.count ?? 0,
            streams: payload?.streams ?? []
        });
    } catch {}
});
