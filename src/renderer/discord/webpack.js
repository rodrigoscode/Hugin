/**
 * Access to Discord's webpack modules and stores, only after the app has mounted.
 */

const stores = {
    selectedChannel: null,
    currentUser: null,
    users: null,
    voiceStates: null,
    mediaEngine: null
};

const REQUIRED_STORES = ["selectedChannel", "currentUser", "users", "voiceStates"];

function acquireWebpackRequire() {
    if (webpackRequire) return webpackRequire;
    const chunks = globalThis[CHUNK_KEY];
    if (!Array.isArray(chunks) || typeof chunks.push !== "function") return null;

    try {
        chunks.push([
            [Symbol("hugin")],
            {},
            r => {
                webpackRequire = r;
            }
        ]);
        chunks.pop();
    } catch (err) {
        log("couldn't get __webpack_require__:", err);
    }

    return webpackRequire;
}

/**
 * Looks up whichever Discord stores are still missing. Returns true once none are left.
 */
function acquireStores() {
    if (!config.enableWebpackHook) {
        setDiscordCompatibility('stores', true, '');
        return true;
    }
    const req = config.enableWebpackHook ? acquireWebpackRequire() : null;

    if (!req?.c) {
        setDiscordCompatibility('stores', false, 'Alguns recursos internos do Discord não puderam ser acessados.');
        return false;
    }

    const previous = REQUIRED_STORES.filter(name => stores[name]).length;
    for (const [name, props] of Object.entries(DISCORD_STORE_CONTRACTS)) {
        if (!discordStoreSupports(stores[name], props)) stores[name] = findByProps(...props);
    }
    const current = REQUIRED_STORES.filter(name => stores[name]).length;
    setDiscordCompatibility('stores', current === REQUIRED_STORES.length, 'Alguns recursos internos do Discord não puderam ser acessados.');

    if (native.debug && (current !== previous || previous === 0)) {
        log(
            "stores:",
            current + "/" + REQUIRED_STORES.length,
            "| cache:",
            Object.keys(req.c).length,
            "| factories:",
            req.m ? Object.keys(req.m).length : "-",
            "| channel=" + Boolean(stores.selectedChannel),
            "user=" + Boolean(stores.currentUser),
            "users=" + Boolean(stores.users),
            "voice=" + Boolean(stores.voiceStates)
        );
    }

    return current === REQUIRED_STORES.length;
}

/**
 * The microphone Discord is using, as its picker summary writes it; empty when the store is
 * unavailable.
 */
function inputDeviceName() {
    const engine = stores.mediaEngine;
    if (!engine) return "";

    try {
        const id = engine.getInputDeviceId?.();
        const devices = engine.getInputDevices?.() ?? {};
        return devices[id]?.name ?? "";
    } catch (err) {
        log("microphone name:", err);
        return "";
    }
}

function findByProps(...props) {
    for (const exports of discordCachedExports()) {
        for (const candidate of discordModuleCandidates(exports)) {
            if (discordStoreSupports(candidate, props)) return candidate;
        }
    }

    return null;
}

let discordLottie = null;

/**
 * Finds Discord's bundled lottie-web among the webpack modules.
 */
function findLottie() {
    if (discordLottie) return discordLottie;
    if (!webpackRequire?.m) return null;

    for (const [id, factory] of Object.entries(webpackRequire.m)) {
        let source;
        try {
            source = String(factory);
        } catch {
            continue;
        }
        if (source.length < 50000 || !source.includes("loadAnimation")) continue;
        if (!source.includes("bodymovin") && !source.includes("lottie")) continue;
        try {
            const webpackModule = webpackRequire(id);
            const lib =
                typeof webpackModule?.loadAnimation === "function"
                    ? webpackModule
                    : typeof webpackModule?.default?.loadAnimation === "function"
                      ? webpackModule.default
                      : null;
            if (lib) {
                discordLottie = lib;
                break;
            }
        } catch {}
    }

    return discordLottie;
}
