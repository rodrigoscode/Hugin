/** Read-only release history. Installing remains an explicit updater action. */
let releaseTray = null;
function closeReleaseTray(restoreFocus = true) {
    if (!releaseTray) return;
    const tray = releaseTray; releaseTray = null;
    document.removeEventListener('pointerdown', tray.outside, true);
    removeEventListener('keydown', tray.onKey, true);
    removeEventListener('resize', tray.place);
    tray.anchor.setAttribute('aria-expanded', 'false'); tray.host.remove();
    if (restoreFocus && tray.anchor.isConnected) tray.anchor.focus();
}

function releaseNotes(container, notes) {
    // Render text only; release notes never become HTML or executable links.
    for (const line of String(notes).split(/\r?\n/)) {
        if (!line.trim()) continue;
        const heading = /^#{1,6}\s+/.test(line);
        const element = document.createElement(heading ? 'h4' : 'p');
        element.textContent = line.replace(/^#{1,6}\s+/, '').replace(/^\s*[-*]\s+/, '• ');
        container.appendChild(element);
    }
}

function openReleaseTray(anchor) {
    if (releaseTray?.anchor === anchor) { closeReleaseTray(); return; }
    closeReleaseTray(false);
    const { host, root } = mountShadow(BASE_CSS + `
        .releases{position:fixed;width:420px;max-width:calc(100vw - 24px);max-height:calc(100vh - 64px);display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;border:1px solid var(--border-subtle,#ffffff0f);border-radius:8px;background:var(--background-floating,#18191c);color:var(--text-normal,#dbdee1);box-shadow:0 8px 24px #0006;font:14px/1.45 var(--font-primary,sans-serif)}
        header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;background:var(--background-secondary,#2b2d31)}
        h2{font-size:16px;line-height:20px;margin:0;color:var(--header-primary,#f2f3f5)}small,time{font-size:12px;color:var(--text-muted,#949ba4)}
        button{border:0;border-radius:4px;background:transparent;color:var(--interactive-normal,#b5bac1);cursor:pointer;font:inherit;padding:6px 8px}button:hover{background:var(--background-mod-subtle,#ffffff14);color:var(--interactive-hover,#dbdee1)}button:focus-visible{outline:2px solid #00a8fc;outline-offset:-2px}
        [data-close]{font-size:22px;line-height:20px}main{overflow:auto;min-height:0;max-height:520px;padding:0 16px;scrollbar-width:thin;scrollbar-color:#1a1b1e transparent}
        article{padding:16px 0;border-bottom:1px solid var(--background-modifier-accent,#ffffff14)}article:last-child{border-bottom:0}.version{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}h3{font-size:14px;margin:0;color:var(--header-primary,#f2f3f5)}h4{font-size:13px;margin:12px 0 4px}p{margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}.badge{font-size:10px;text-transform:uppercase;font-weight:700;padding:2px 6px;border-radius:4px;background:#5865f233;color:var(--text-brand,#b5baff)}
        .message{padding:24px 0;color:var(--text-muted,#949ba4)}footer{padding:10px 16px;border-top:1px solid var(--background-modifier-accent,#ffffff14)}
    `);
    host.setAttribute('data-hugin-release-tray', '');
    const panel = document.createElement('section'); panel.className = 'releases';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Novidades do Hugin');
    panel.innerHTML = '<header><div><h2>Novidades do Hugin</h2><small data-current></small></div><button type="button" data-close aria-label="Fechar novidades">×</button></header><main aria-busy="true"><div class="message" role="status">Carregando releases…</div></main><footer><small>Releases recentes</small><button type="button" data-check>Verificar atualizações</button></footer>';
    root.appendChild(panel);
    const main = panel.querySelector('main');
    const place = () => {
        const box = anchor.getBoundingClientRect();
        panel.style.left = Math.max(12, Math.min(box.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 12)) + 'px';
        panel.style.top = Math.max(12, Math.min(box.bottom + 8, innerHeight - 80)) + 'px';
        panel.style.maxHeight = Math.max(60, innerHeight - parseFloat(panel.style.top) - 12) + 'px';
    };
    const outside = event => { const path = event.composedPath(); if (!path.includes(host) && !path.includes(anchor)) closeReleaseTray(false); };
    const onKey = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeReleaseTray(); } };
    const tray = { host, anchor, outside, onKey, place }; releaseTray = tray;
    anchor.setAttribute('aria-expanded', 'true');
    panel.querySelector('[data-close]').onclick = () => closeReleaseTray();
    panel.querySelector('[data-check]').onclick = () => { closeReleaseTray(); checkHuginUpdates(true); };
    const load = async () => {
        main.setAttribute('aria-busy', 'true');
        try {
            const result = await native.update({ action: 'releases' });
            if (releaseTray !== tray) return;
            main.replaceChildren();
            if (!result?.ok || !Array.isArray(result.releases)) throw new Error('unavailable');
            panel.querySelector('[data-current]').textContent = `Versão instalada: ${result.current || VERSION}`;
            if (result.stale) { const note = document.createElement('p'); note.textContent = 'Sem conexão. Mostrando releases salvas.'; main.appendChild(note); }
            for (const release of result.releases.slice(0, 5)) {
                const article = document.createElement('article'), row = document.createElement('div'), title = document.createElement('h3');
                row.className = 'version'; title.textContent = release.name || release.tag; row.appendChild(title);
                if (String(release.tag).replace(/^v/, '') === result.current) { const badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = 'Instalada'; row.appendChild(badge); }
                article.appendChild(row);
                const date = new Date(release.published);
                if (Number.isFinite(date.getTime())) { const time = document.createElement('time'); time.dateTime = date.toISOString(); time.textContent = date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }); article.appendChild(time); }
                releaseNotes(article, release.notes || 'Esta versão não possui notas de lançamento.'); main.appendChild(article);
            }
            if (!result.releases.length) main.textContent = 'Nenhuma release disponível.';
        } catch {
            if (releaseTray !== tray) return;
            main.replaceChildren(); const message = document.createElement('p'); message.className = 'message'; message.textContent = 'Não foi possível carregar as releases.';
            const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Tentar novamente'; retry.onclick = () => { retry.disabled = true; load(); };
            main.append(message, retry);
        } finally { if (releaseTray === tray) { main.setAttribute('aria-busy', 'false'); place(); } }
    };
    document.addEventListener('pointerdown', outside, true); addEventListener('keydown', onKey, true); addEventListener('resize', place);
    place(); panel.querySelector('[data-close]').focus(); load();
}
