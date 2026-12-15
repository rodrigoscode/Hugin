/** Add a sibling control without cloning React handlers or changing the Inbox. */
function syncUpdateShortcut() {
    const existing = [...document.querySelectorAll('[data-hugin-update-shortcut]')];
    const inbox = [...document.querySelectorAll(DISCORD_SELECTORS.inbox)]
        .filter(node => !node.closest('[data-hugin], [data-hugin-watch-screen]'))
        .map(node => node.closest('button, [role="button"]'))
        .find(node => node?.isConnected);
    if (releaseTray && !releaseTray.anchor.isConnected) closeReleaseTray(false);
    if (!native.update || !inbox) { existing.forEach(node => node.remove()); return; }
    let button = existing.find(node => node.parentElement === inbox.parentElement);
    existing.filter(node => node !== button).forEach(node => node.remove());
    if (!button) {
        button = document.createElement(inbox.tagName === 'BUTTON' ? 'button' : 'div');
        if (button.tagName === 'BUTTON') button.type = 'button';
        button.setAttribute('role', 'button');
        button.tabIndex = 0;
        button.setAttribute('data-hugin-update-shortcut', '');
        button.setAttribute('aria-label', 'Novidades do Hugin');
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-expanded', 'false');
        button.title = 'Novidades do Hugin';
        button.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a1 1 0 0 1 .93.63l2.42 6.02 6.02 2.42a1 1 0 0 1 0 1.86l-6.02 2.42-2.42 6.02a1 1 0 0 1-1.86 0l-2.42-6.02-6.02-2.42a1 1 0 0 1 0-1.86l6.02-2.42 2.42-6.02A1 1 0 0 1 12 2Z"/></svg>';
        button.addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation(); openReleaseTray(button);
        });
        if (button.tagName !== 'BUTTON') button.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault(); event.stopPropagation(); if (!event.repeat) button.click();
        });
    }
    if (button.className !== inbox.className) button.className = inbox.className;
    const box = inbox.getBoundingClientRect();
    const nativeStyle = getComputedStyle(inbox);
    button.style.cssText = 'position:relative;display:flex;align-items:center;justify-content:center;align-self:center;box-sizing:border-box;flex:none;line-height:0;padding:0;border:0;cursor:pointer;-webkit-app-region:no-drag';
    button.style.margin = [nativeStyle.marginTop, nativeStyle.marginRight, nativeStyle.marginBottom, nativeStyle.marginLeft].join(' ');
    button.style.width = (box.width || 24) + 'px';
    button.style.height = (box.height || 24) + 'px';
    const nativeIcon = inbox.querySelector('svg')?.getBoundingClientRect();
    const icon = button.querySelector('svg');
    icon.style.width = (nativeIcon?.width || 16) + 'px'; icon.style.height = (nativeIcon?.height || 16) + 'px';
    if (nativeIcon?.width && nativeIcon?.height) {
        icon.style.position = 'absolute'; icon.style.display = 'block';
        icon.style.left = (nativeIcon.left - box.left) + 'px';
        icon.style.top = (nativeIcon.top - box.top) + 'px';
    }
    if (button.tagName === 'BUTTON') {
        button.style.border = '0'; button.style.background = 'transparent'; button.style.padding = '0';
    }
    if (button.nextElementSibling !== inbox) inbox.before(button);
    // Discord can give Help its own leading margin. Match the visible icon spacing,
    // rather than assuming that copying Inbox's margins produces equal gaps.
    const neighbor = inbox.nextElementSibling;
    const nextIcon = (neighbor?.matches('svg') ? neighbor : neighbor?.querySelector('svg'))?.getBoundingClientRect();
    const inboxIcon = inbox.querySelector('svg')?.getBoundingClientRect();
    const ourIcon = icon.getBoundingClientRect();
    if (nextIcon?.width && inboxIcon?.width && ourIcon.width) {
        const target = nextIcon.left + nextIcon.width / 2 - inboxIcon.left - inboxIcon.width / 2;
        const current = inboxIcon.left + inboxIcon.width / 2 - ourIcon.left - ourIcon.width / 2;
        if (target > 0 && target < 96 && Math.abs(nextIcon.top - inboxIcon.top) < box.height) {
            button.style.marginRight = ((parseFloat(nativeStyle.marginRight) || 0) + target - current) + 'px';
        }
    }
}

let updateShortcutObserver = null;
function watchUpdateShortcut() {
    if (updateShortcutObserver || !native.update) return;
    let scheduled = false;
    updateShortcutObserver = new MutationObserver(() => {
        if (scheduled) return;
        scheduled = true;
        setTimeout(() => { scheduled = false; syncUpdateShortcut(); }, 100);
    });
    updateShortcutObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'title'] });
    syncUpdateShortcut();
}
