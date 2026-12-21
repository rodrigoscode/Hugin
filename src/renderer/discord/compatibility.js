/** Discord integration contracts. Keep native DOM and module assumptions here. */
const DISCORD_SELECTORS = Object.freeze({
    page: '[class^="page_"], [class*=" page_"]',
    callContainer: '[class*="callContainer_"]',
    centerControls: '[class*="centerControls"]',
    labelledButtons: "button[aria-label], div[role='button'][aria-label]",
    shareCandidates: "button[aria-label], button[aria-describedby], [role='button'][aria-label], [role='button'][aria-describedby]",
    buttons: "button, [role='button']",
    chatContent: '[id^="chat-messages-"], [id^="message-accessories-"], [class*="embedFull"]',
    voiceRows: '[class*="voiceUser_"] [class*="content_"], [class*="content__07f91"]',
    channelLink: 'a[href*="/channels/"]',
    avatars: 'img[src*="/avatars/"]',
    allAvatars: 'img[src*="/avatars/"], img[src*="/embed/avatars/"]',
    disconnect: 'button[aria-label="Desconectar"], button[aria-label="Disconnect"]',
    userPanel: 'section[class*="panels__"]',
    wrapper: '[class*="wrapper_"]', base: '[class*="base_"]', sidebar: '[class*="sidebar_"]',
    nativeCallTile: '[data-call-tile]', callList: '[class*="listItems_"]', callTile: '[class*="tile_d6271c"]',
    activityScroller: '[class*="experimentContainer_d7bc5d"] [class*="scroller_d7bc5d"]',
    activityCard: '[class*="container_d7bc5d"]', layer: '[class*="layer_"]', layers: '[class*="layerContainer_"]',
    nativeChatButton: 'button[aria-label="Mostrar chat"], button[aria-label="Show Chat"], button[aria-label="Show chat"]',
    chatIcon: '[class*="chatIcon__"]',
    inbox: '[aria-label="Inbox" i], [aria-label="Caixa de entrada" i], [title="Inbox" i], [title="Caixa de entrada" i]'
});
const DISCORD_STORE_CONTRACTS = Object.freeze({
    selectedChannel: ['getVoiceChannelId'], currentUser: ['getCurrentUser'],
    users: ['getUser', 'getUsers'], voiceStates: ['getVoiceStatesForChannel'],
    mediaEngine: ['getInputDeviceId', 'getInputDevices']
});
const DISCORD_SHARE_LABELS = [/^compartilhar (a |sua )?tela/i, /^compartilhamento de tela/i, /^share (your )?screen/i, /^screen share/i];
const DISCORD_DISCONNECT_LABELS = [/desconectar/i, /sair do canal/i, /disconnect/i, /leave (voice|call)/i];
const DISCORD_SHARE_ICON = 'M19 2a3 3 0 0 1 3 3v6.88';
const DISCORD_SETTINGS_LABELS = [/configura[cc\u00e7][oo\u00f5]es de usu[aa\u00e1]rio/i, /user settings/i, /configura/i];

function discordFiber(element) {
    const key = Object.keys(element).find(name => name.startsWith('__reactFiber$'));
    return key ? element[key] : null;
}

function discordStoreSupports(store, props) {
    try { return props.every(prop => typeof store?.[prop] === 'function'); }
    catch { return false; }
}

function discordModuleCandidates(exports) {
    const candidates = [];
    for (const key of [null, 'default', 'Z', 'ZP', 'A']) {
        try {
            const candidate = key === null ? exports : exports?.[key];
            if (candidate && (typeof candidate === 'object' || typeof candidate === 'function')) candidates.push(candidate);
        } catch {}
    }
    return candidates;
}

function discordCachedExports() {
    const modules = [];
    for (const id in webpackRequire?.c ?? {}) {
        try { modules.push(webpackRequire.c[id]?.exports); } catch {}
    }
    return modules;
}

function discordMessageLabels(key) {
    const labels = [];
    for (const exports of discordCachedExports()) {
        for (const candidate of discordModuleCandidates(exports)) {
            try {
                const message = candidate[key];
                if (Array.isArray(message) && message.length === 1 && typeof message[0] === 'string') labels.push(message[0]);
            } catch {}
        }
    }
    return labels;
}

const discordCompatibility = new Map();
function setDiscordCompatibility(feature, healthy, message) {
    const previous = discordCompatibility.get(feature);
    const failedAt = healthy ? null : previous?.failedAt ?? Date.now();
    discordCompatibility.set(feature, { healthy, message, failedAt });
}
function discordCompatibilityIssues(now = Date.now(), callIdentified = false) {
    return [...discordCompatibility.entries()]
        .filter(([feature, entry]) =>
            !entry.healthy && now - entry.failedAt >= 15000 && !(feature === 'stores' && callIdentified))
        .map(([, entry]) => entry.message);
}

/** Only test DOM capabilities when the native call is actually visible. */
function checkDiscordCompatibility() {
    acquireStores();
    if (discordCompatibility.has('stage') && chatPage()) setDiscordCompatibility('stage', true, '');
    const call = [...document.querySelectorAll(DISCORD_SELECTORS.callContainer)]
        .find(node => !node.closest('[data-hugin-watch-screen]'));
    const expected = Boolean(call?.getClientRects().length && !watchScreen && (config.replaceShareButton || config.hijackShareButton));
    const share = document.querySelector('[data-hugin-btn], [data-hugin-call-share]') ||
        [...document.querySelectorAll(DISCORD_SELECTORS.shareCandidates)].find(element => element.__huginHijacked);
    setDiscordCompatibility('share', !expected || Boolean(share), 'O atalho de compartilhar tela não foi encontrado no Discord.');
    setDiscordCompatibility('voiceRows', !expected || !document.querySelector(DISCORD_SELECTORS.voiceRows) || voiceRowsByUser().size > 0,
        'A identificação dos participantes do Discord está indisponível.');
    renderDiscordCompatibility();
}

function renderDiscordCompatibility() {
    // Gateway and DOM fallbacks can identify the current call even when optional stores are missing.
    const issues = discordCompatibilityIssues(Date.now(), Boolean(state.channelId && state.userId));
    let indicator = document.querySelector('[data-hugin-compatibility]');
    let details = document.getElementById('hugin-compatibility-details');
    if (!issues.length) { indicator?.remove(); details?.remove(); return; }
    if (!indicator) {
        indicator = document.createElement('button');
        indicator.setAttribute('data-hugin-compatibility', '');
        indicator.type = 'button';
        indicator.textContent = '⚠';
        indicator.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:10000;width:28px;height:28px;border:0;border-radius:50%;background:var(--background-secondary,#232428);color:#f0b232;cursor:help;font-size:14px';
        details = document.createElement('div');
        details.id = 'hugin-compatibility-details';
        details.setAttribute('popover', 'auto');
        details.setAttribute('role', 'status');
        details.style.cssText = 'position:fixed;inset:auto 12px 48px auto;margin:0;padding:12px;max-width:min(300px,calc(100vw - 48px));border:1px solid #ffffff18;border-radius:8px;background:#232428;color:#dbdee1;font:13px/1.5 var(--font-primary,sans-serif);box-shadow:0 8px 24px #0006';
        indicator.setAttribute('aria-controls', details.id);
        indicator.setAttribute('aria-expanded', 'false');
        details.addEventListener('toggle', event => indicator?.setAttribute('aria-expanded', String(event.newState === 'open')));
        indicator.addEventListener('click', () => details.togglePopover());
        document.body.appendChild(details);
        document.body.appendChild(indicator);
    }
    const message = 'Hugin: integração com o Discord limitada. ' + issues.join(' ') + ' Verifique se há uma atualização do Hugin.';
    indicator.title = message;
    indicator.setAttribute('aria-label', message);
    details.textContent = message;
}
