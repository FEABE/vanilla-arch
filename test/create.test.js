'use strict';
// create() in a fake browser (test/helpers/fakedom.js): the animation loop on 60 / 144 Hz displays, hover not
// stalling the packets, the flow highlight, toPNG() / download(). Nothing is rendered; the fake 2D context
// records the calls, which is what these tests look at.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browser } = require('./helpers/fakedom.js');
const shop = require('../examples/shop.json');

function setup(o, opts) {
    const b = browser(o);
    const d = b.VA.create(b.host, shop, opts || {});
    const canvas = b.host.children.find((c) => c.className === 'va-canvas');
    return Object.assign(b, { d, canvas, ctx: canvas.getContext('2d') });
}
// one display frame; returns the main canvas calls made during it
function frameLog(b) { b.ctx.log.length = 0; b.frame(); return b.ctx.log.slice(); }
const heads = (log) => log.filter((c) => c.op === 'arc' && c.args[2] === 3.6).map((c) => c.args[0].toFixed(3) + ',' + c.args[1].toFixed(3)).sort().join(' ');
const drew = (log) => log.some((c) => c.op === 'drawImage');

test('144 Hz: every display frame is drawn while packets move, and every frame moves them', () => {
    const b = setup({ hz: 144 });
    b.d.setScenario('checkout');
    b.frames(144);   // 1 s: packets are under way
    let drawn = 0, still = 0, n = 0, prev = null;
    for (let i = 0; i < 288; i++) {
        const log = frameLog(b), h = heads(log);
        if (!h) { prev = null; continue; }
        n++;
        if (drew(log)) drawn++;
        if (prev !== null && h === prev) still++;
        prev = h;
    }
    assert.equal(n, 288, 'packets drawn on every display frame (0.1.2: every 5th)');
    assert.equal(drawn, n);
    assert.equal(still, 0, 'packets moved on every frame');
    b.d.destroy();
});

test('hovering (mousemove on every frame) does not stall the packets', () => {
    const b = setup({ hz: 60 });
    b.d.setScenario('checkout');
    b.frames(60);
    let still = 0, n = 0, prev = null;
    for (let i = 0; i < 120; i++) {
        b.canvas.dispatch('mousemove', { clientX: 1, clientY: 1 });   // over empty space: wake(), no redraw
        const h = heads(frameLog(b));
        if (!h) continue;
        n++;
        if (prev !== null && h === prev) still++;
        prev = h;
    }
    assert.ok(n > 60, String(n));
    assert.equal(still, 0, 'frames where no packet moved');
    b.d.destroy();
});

test('maxFps and small touch screens: an even capped cadence in the real loop', () => {
    const count = (b, frames) => {
        const at = [];
        for (let i = 0; i < frames; i++) if (drew(frameLog(b))) at.push(i);
        return at.slice(1).map((x, k) => x - at[k]);
    };
    let b = setup({ hz: 144 }, { maxFps: 30 });
    b.d.setScenario('checkout'); b.frames(144);
    let g = count(b, 288);
    assert.ok(g.length > 40 && g.every((x) => x === 5), '144 Hz, maxFps 30: every 5th frame ' + JSON.stringify(g.slice(0, 20)));
    b.d.destroy();
    b = setup({ hz: 60, media: { '(pointer: coarse)': true }, screen: { width: 390, height: 844 } });
    b.d.setScenario('checkout'); b.frames(60);
    g = count(b, 180);
    assert.ok(g.length > 40 && g.every((x) => x === 2), 'phone at 60 Hz: every 2nd frame ' + JSON.stringify(g.slice(0, 20)));
    b.d.destroy();
    // a coarse pointer on a big screen (touch laptop, tablet) is not treated as a phone
    b = setup({ hz: 60, media: { '(pointer: coarse)': true }, screen: { width: 1366, height: 1024 } });
    b.d.setScenario('checkout'); b.frames(60);
    g = count(b, 120);
    assert.ok(g.length > 60 && g.every((x) => x === 1), 'tablet: every frame');
    b.d.destroy();
});

test('nothing moving: frames are not redrawn; the 18 s nap still stops the loop', () => {
    const b = setup({ hz: 60 });
    b.canvas.dispatch('mousemove', { clientX: 1, clientY: 1 });   // the loop runs, but no scenario is playing
    b.frames(5);
    assert.equal(b.pending(), 1, 'loop running');
    let n = 0;
    for (let i = 0; i < 60; i++) if (drew(frameLog(b))) n++;
    assert.equal(n, 0, 'no scenario: the canvas is left as it is');
    b.d.setScenario('checkout');
    b.frames(19 * 60);
    assert.equal(b.pending(), 0, 'napping after 18 s without input');
    b.canvas.dispatch('mousemove', { clientX: 1, clientY: 1 });
    assert.equal(b.pending(), 1, 'input wakes it');
    b.d.destroy();
});

test('flow highlight: the travelled edge glows under the static layer, once per edge; flowHighlight: false turns it off', () => {
    const glowOf = (log) => log.filter((c) => c.op === 'stroke' && c.lineWidth === 5);
    let b = setup({ hz: 60 });
    b.d.setScenario('checkout');
    b.frames(90);
    let seen = 0;
    for (let i = 0; i < 120; i++) {
        const log = frameLog(b), glow = glowOf(log), blit = log.findIndex((c) => c.op === 'drawImage');
        if (!glow.length) continue;
        seen++;
        assert.ok(log.indexOf(glow[glow.length - 1]) < blit, 'drawn before the static layer is copied on top');
        glow.forEach((c) => assert.match(c.strokeStyle, /^rgba\(.*,0(\.\d+)?\)$/, 'translucent'));
        const alphas = glow.map((c) => +/,([\d.]+)\)$/.exec(c.strokeStyle)[1]);
        assert.ok(Math.max(...alphas) <= 0.2 + 1e-9, 'light theme: at most 0.2 alpha ' + alphas);
        assert.ok(glow.length <= heads(log).split(' ').length, 'never more glows than packets');
    }
    assert.ok(seen > 60, String(seen));
    b.d.destroy();
    b = setup({ hz: 60 }, { flowHighlight: false });
    b.d.setScenario('checkout');
    b.frames(90);
    for (let i = 0; i < 120; i++) assert.equal(glowOf(frameLog(b)).length, 0);
    b.d.destroy();
});

test('toPNG(): a temporary canvas at the asked scale with the palette background, gone afterwards', async () => {
    const b = setup({ hz: 60 });
    const size = b.d.toDataURL();
    const children = b.host.children.length;
    b.ctx.log.length = 0;
    const blob = await b.d.toPNG({ scale: 3 });
    assert.equal(blob.type, 'image/png');
    assert.equal(blob.width, Math.round(size.width * 3));
    assert.equal(blob.height, Math.round(size.height * 3));
    assert.equal(b.host.children.length, children, 'temporary canvas removed');
    assert.equal(b.ctx.log.length, 0, 'the visible canvas was not touched');
    const tmp = b.created.filter((e) => e.tagName === 'CANVAS').pop();
    const bg = tmp.ctx.log.filter((c) => c.op === 'fillRect' && c.gco === 'destination-over');
    assert.equal(bg.length, 1);
    assert.equal(bg[0].fillStyle, b.VA.LIGHT.bg);
    // default scale 2, transparent background, custom color
    let t = await b.d.toPNG({ background: false });
    assert.equal(t.width, Math.round(size.width * 2));
    assert.equal(b.created.filter((e) => e.tagName === 'CANVAS').pop().ctx.log.filter((c) => c.op === 'fillRect' && c.gco === 'destination-over').length, 0);
    await b.d.toPNG({ background: 'rgb(1, 2, 3)' });
    assert.equal(b.created.filter((e) => e.tagName === 'CANVAS').pop().ctx.log.filter((c) => c.gco === 'destination-over' && c.op === 'fillRect')[0].fillStyle, 'rgb(1, 2, 3)');
    // the pixel cap
    t = await b.d.toPNG({ scale: 1000 });
    assert.ok(t.width * t.height <= b.VA.LIMITS.maxPixels, t.width + 'x' + t.height);
    // packets: true also draws the moving layer (with the highlight under the diagram)
    b.d.setScenario('checkout'); b.frames(90);
    await b.d.toPNG({ packets: true });
    const log = b.created.filter((e) => e.tagName === 'CANVAS').pop().ctx.log;
    assert.ok(log.some((c) => c.op === 'arc' && c.args[2] === 3.6), 'packets drawn');
    assert.ok(log.some((c) => c.op === 'stroke' && c.lineWidth === 5 && c.gco === 'destination-over'), 'highlight under the diagram');
    b.d.destroy();
    await assert.rejects(b.d.toPNG(), /destroy/);
});

test('download(): saves toPNG() through a temporary link', async () => {
    const b = setup({ hz: 60 });
    const blob = await b.d.download('shop');
    const a = b.created.filter((e) => e.tagName === 'A').pop();
    assert.equal(a.download, 'shop.png');
    assert.equal(a.clicked, 1);
    assert.equal(a.parentNode, null, 'never added to the page');
    assert.equal(blob.type, 'image/png');
    await b.d.download('x.PNG');
    assert.equal(b.created.filter((e) => e.tagName === 'A').pop().download, 'x.PNG');
    b.d.destroy();
});
