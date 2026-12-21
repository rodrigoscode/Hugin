const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const source = path => readFileSync(resolve(__dirname, '..', path), 'utf8');

function runtime() {
    const config = { enableWebpackHook: true };
    const req = { c: {} };
    let now = 100;
    const chunks = [];
    chunks.push = entry => { entry[2](req); return Array.prototype.push.call(chunks, entry); };
    const context = vm.createContext({ config, native: { debug: false }, webpackRequire: null, CHUNK_KEY: 'chunks', chunks, log() {}, Date: { now: () => now } });
    vm.runInContext(source('src/renderer/discord/compatibility.js') + '\n' + source('src/renderer/discord/webpack.js') + '\n' +
        source('src/renderer/stage/received-quality.js') + '\n globalThis.api = { receivedQuality, acquireStores, stores, findByProps, discordMessageLabels, setDiscordCompatibility, discordCompatibilityIssues };', context);
    return { api: context.api, req, config, now: () => now, advance: ms => { now += ms; } };
}

const video = { _type: 'video', Resolution: '1920 x 1080', FPS: 59, Bitrate_in_kbps: 5400, packetLoss_in_percentage: 0.12 };
test('received quality reads only the selected inbound video and retains only display metrics', () => {
    const { api } = runtime();
    const stats = { inbound: { a: { track: video, remoteIP: 'private', token: 'secret' }, b: { track: { ...video, FPS: 12 } } }, outbound: { track: { ...video, FPS: 100 } } };
    assert.deepEqual(JSON.parse(JSON.stringify(api.receivedQuality(stats, 'a'))), { resolution: '1920 × 1080', fps: 59, bitrate: 5400, loss: 0.12 });
    assert.equal(api.receivedQuality(stats, 'b').fps, 12);
    assert.equal(api.receivedQuality(stats, 'missing').fps, null);
    assert.equal(api.receivedQuality({ outbound: { track: video } }, 'a').fps, null);
    assert.equal(api.receivedQuality({ track: { ...video, _type: 'audio' } }, 'a').fps, null);
});
test('quick stats support track resolution, legacy connection resolution and missing values without inventing quality', () => {
    const { api } = runtime();
    assert.equal(api.receivedQuality({ resolution: '1280 x 720 @ 30', track: { ...video, Resolution: undefined } }, 'a').resolution, '1280 × 720');
    const missing = api.receivedQuality(null, 'a');
    assert.ok(Object.values(missing).every(value => value === null));
    const invalid = api.receivedQuality({ track: { ...video, Resolution: '0 x 0', FPS: NaN, Bitrate_in_kbps: Infinity, packetLoss_in_percentage: 101 } }, 'a');
    assert.ok(Object.values(invalid).every(value => value === null));
    const zero = api.receivedQuality({ track: { ...video, FPS: 0, Bitrate_in_kbps: '0', packetLoss_in_percentage: 0 } }, 'a');
    assert.equal(zero.fps, 0); assert.equal(zero.bitrate, 0); assert.equal(zero.loss, 0);
    for (const value of [null, false, '', ' ', -1, 'bad']) assert.equal(api.receivedQuality({ track: { ...video, FPS: value } }, 'a').fps, null);
});
test('store discovery tolerates throwing exports and requires callable contracts', () => {
    const { api, req } = runtime();
    const trap = {};
    Object.defineProperty(trap, 'default', { get() { throw Error('unloaded'); } });
    req.c.trap = { exports: trap };
    req.c.invalid = { exports: { getVoiceChannelId: true } };
    const store = { getVoiceChannelId() { return '123'; } };
    req.c.valid = { exports: { Z: store } };
    assert.equal(api.acquireStores(), false);
    assert.equal(api.stores.selectedChannel, store);
    assert.equal(api.findByProps('getVoiceChannelId'), store);
});
test('missing integration reports after startup grace, recovers, and honors disabled hooks', () => {
    const { api, req, config, advance } = runtime();
    assert.equal(api.acquireStores(), false);
    assert.equal(api.discordCompatibilityIssues().length, 0);
    advance(15000);
    assert.equal(api.discordCompatibilityIssues().length, 1);
    for (const method of ['getVoiceChannelId', 'getCurrentUser', 'getUser', 'getUsers', 'getVoiceStatesForChannel']) {
        req.c[method] = { exports: { [method]() {} } };
    }
    req.c.getUser.exports.getUsers = () => {};
    assert.equal(api.acquireStores(), true);
    assert.equal(api.discordCompatibilityIssues().length, 0);
    api.stores.currentUser.getCurrentUser = null;
    api.acquireStores(); advance(15000);
    assert.equal(api.discordCompatibilityIssues().length, 1);
    config.enableWebpackHook = false;
    api.acquireStores();
    assert.equal(api.discordCompatibilityIssues().length, 0);
});
test('translated module labels remain available when unrelated getters fail', () => {
    const { api, req } = runtime();
    const trap = {};
    Object.defineProperty(trap, 'default', { get() { throw Error('unloaded'); } });
    req.c.trap = { exports: trap };
    req.c.messages = { exports: { default: { DKHhec: ['Ask to Stream'] } } };
    api.acquireStores();
    assert.deepEqual(Array.from(api.discordMessageLabels('DKHhec')), ['Ask to Stream']);
});

test('a working call fallback clears the optional store warning and keeps actionable warnings', () => {
    const { api, advance, now } = runtime();
    api.setDiscordCompatibility('stores', false, 'Discord stores');
    api.setDiscordCompatibility('share', false, 'Missing share button');
    advance(15000);
    assert.deepEqual(Array.from(api.discordCompatibilityIssues(now(), false)), ['Discord stores', 'Missing share button']);
    assert.deepEqual(Array.from(api.discordCompatibilityIssues(now(), true)), ['Missing share button']);
    api.setDiscordCompatibility('share', true, '');
    assert.deepEqual(Array.from(api.discordCompatibilityIssues(now(), true)), []);
});
