/**
 * Capture state shared across the main process.
 */

const PORTAL_CAPTURE = process.platform === "linux" &&
    Boolean(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === "wayland");

let pending = null;
let sessionReady = false;
let mainWindow = null;
