/** Only copy the four display metrics out of VDO.Ninja's inbound stats. */
function receivedQuality(stats, streamId) {
    const inbound = stats?.inbound;
    const entry = inbound ? (Object.hasOwn(inbound, streamId) ? inbound[streamId] : null) : stats;
    const empty = { resolution: null, fps: null, bitrate: null, loss: null };
    if (!entry || typeof entry !== 'object') return empty;
    const video = Object.values(entry).find(track => track && typeof track === 'object' && track._type === 'video');
    if (!video) return empty;
    const number = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
    const match = String(video.Resolution ?? entry.resolution ?? '').match(/^(\d+)\s*[x×]\s*(\d+)(?:\s*@\s*([\d.]+))?$/);
    const width = match ? Number(match[1]) : null;
    const height = match ? Number(match[2]) : null;
    return {
        resolution: width > 0 && height > 0 ? `${width} × ${height}` : null,
        fps: number(video.FPS), bitrate: number(video.Bitrate_in_kbps),
        loss: number(video.packetLoss_in_percentage) !== null && number(video.packetLoss_in_percentage) <= 100 ? number(video.packetLoss_in_percentage) : null
    };
}

/** A local disclosure next to stop watching; no sampling while collapsed. */
function mountReceivedQuality(node, frames) {
    const anchor = node.querySelector('button[aria-label="Parar de assistir"]');
    if (!anchor || !frames.length) return () => {};
    const host = document.createElement('div');
    host.setAttribute('data-hugin-received-quality', '');
    host.style.cssText = 'position:relative;display:inline-flex;align-items:center;margin-left:4px;pointer-events:auto';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
        :host{font:13px/1.5 var(--font-primary,sans-serif);color:#dbdee1}
        button{display:grid;place-items:center;width:24px;height:32px;padding:0;border:0;border-radius:6px;background:transparent;color:#b5bac1;cursor:pointer}
        button:hover,button[aria-expanded=true]{background:#ffffff12;color:white}button:focus-visible{outline:2px solid #00a8fc;outline-offset:2px}
        svg{width:14px;height:14px}button[aria-expanded=true] svg{transform:rotate(180deg)}
        section{position:absolute;bottom:calc(100% + 10px);right:0;width:244px;max-width:calc(100vw - 24px);padding:12px;border:1px solid #ffffff14;border-radius:8px;background:#232428;box-shadow:0 8px 24px #0006;box-sizing:border-box;user-select:text}
        section[hidden]{display:none}h3{font-size:13px;margin:0 0 8px;color:#f2f3f5}p{margin:4px 0;color:#b5bac1;font-size:11px}dl{display:grid;grid-template-columns:1fr auto;gap:3px 12px;margin:0 0 8px}dd{margin:0;font-variant-numeric:tabular-nums}dt{color:#b5bac1}
    </style><button type="button" aria-label="Qualidade recebida" aria-expanded="false" aria-controls="quality-panel" title="Qualidade recebida"><svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 10 4-4 4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><section id="quality-panel" aria-label="Qualidade recebida" tabindex="-1" hidden><h3>Qualidade recebida</h3><div id="metrics"></div></section>`;
    const button = root.querySelector('button');
    const panel = root.querySelector('section');
    const metrics = root.querySelector('#metrics');
    const samples = new Map();
    const pendingRequests = new Map();
    let timer = null;
    let sequence = 0;
    let closed = false;
    const origins = new Map(frames.map(frame => [frame, new URL(frame.src, location.href).origin]));
    const redraw = () => {
        metrics.replaceChildren();
        for (const [index, frame] of frames.entries()) {
            if (frames.length > 1) {
                const label = document.createElement('p'); label.textContent = `Transmissão ${index + 1}`; metrics.appendChild(label);
            }
            const sample = samples.get(frame);
            const value = sample && Date.now() - sample.time < 6000 ? sample.value : {};
            const rows = [ ['Resolução', value.resolution], ['FPS', value.fps == null ? null : value.fps.toFixed(0)],
                ['Bitrate', value.bitrate == null ? null : `${value.bitrate.toFixed(0)} kbps`],
                ['Perda de pacotes', value.loss == null ? null : `${value.loss.toFixed(2)}%`] ];
            const list = document.createElement('dl');
            for (const [name, text] of rows) {
                const term = document.createElement('dt'), description = document.createElement('dd');
                term.textContent = name; description.textContent = text ?? 'Indisponível'; list.append(term, description);
            }
            metrics.appendChild(list);
        }
    };
    const poll = () => {
        if (closed || panel.hidden) return;
        for (const frame of frames) {
            const pendingRequest = pendingRequests.get(frame);
            if (pendingRequest && Date.now() - pendingRequest.time < 4000) continue;
            const cib = `hugin-quality-${++sequence}`;
            pendingRequests.set(frame, { cib, time: Date.now() });
            try {
                frame.contentWindow?.postMessage({ getStats: true, streamID: frame.dataset.huginStream, cib }, origins.get(frame));
            } catch { pendingRequests.delete(frame); }
        }
        redraw();
    };
    const onMessage = event => {
        if (panel.hidden || closed || !event.data || typeof event.data !== 'object') return;
        const frame = frames.find(candidate => candidate.contentWindow === event.source && origins.get(candidate) === event.origin);
        const request = frame && pendingRequests.get(frame);
        if (!request || event.data.cib !== request.cib || !Object.hasOwn(event.data, 'stats')) return;
        pendingRequests.delete(frame);
        samples.set(frame, { time: Date.now(), value: receivedQuality(event.data.stats, frame.dataset.huginStream) });
        redraw();
    };
    const collapse = () => {
        panel.hidden = true; button.setAttribute('aria-expanded', 'false'); clearInterval(timer); timer = null;
        pendingRequests.clear(); samples.clear();
    };
    button.addEventListener('click', event => {
        event.stopPropagation();
        if (!panel.hidden) { collapse(); return; }
        panel.hidden = false; button.setAttribute('aria-expanded', 'true'); panel.focus(); poll(); timer = setInterval(poll, 2000);
    });
    const outside = event => { if (!event.composedPath().includes(host)) collapse(); };
    const onKey = event => {
        if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); event.stopPropagation(); collapse(); button.focus(); }
    };
    addEventListener('keydown', onKey, true);
    panel.addEventListener('click', event => event.stopPropagation());
    document.addEventListener('pointerdown', outside, true);
    addEventListener('message', onMessage);
    anchor.parentElement.after(host);
    return () => {
        closed = true; collapse(); document.removeEventListener('pointerdown', outside, true);
        removeEventListener('keydown', onKey, true); removeEventListener('message', onMessage); host.remove();
    };
}
