'use strict';
// Frame pacing (0.1.3): display rate by default, an even cadence when capped, a step down to 30 fps when frames
// run slow (and back up without flapping), and a trail measured along the path (the same at any frame rate).
// The pacer is pure: these tests feed it requestAnimationFrame timestamps from a fake clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const VA = require('./helpers/subject.js').load();

// Small deterministic random numbers (for timestamp jitter)
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// Drives a pacer like requestAnimationFrame does: one callback per display frame of `hz`, with +-jitter ms noise.
// cost(i, now) -> ms of work for a drawn frame. Returns the drawn frames [{ i, now, dt }].
function run(p, o) {
    const hz = o.hz, ms = o.ms, jitter = o.jitter || 0, rand = rng(o.seed || 1), out = [];
    const period = 1000 / hz, start = o.start || 1000;
    const n = Math.round(ms / period);
    for (let i = 0; i < n; i++) {
        if (o.drop && o.drop(i)) continue;   // a display frame the browser never called back (missed)
        const now = start + i * period + (jitter ? (rand() * 2 - 1) * jitter : 0);
        const dt = p.frame(now);
        if (dt < 0) continue;
        out.push({ i, now, dt });
        if (o.cost) p.cost(o.cost(i, now));
    }
    return out;
}
const gaps = (frames) => frames.slice(1).map((f, k) => f.i - frames[k].i);
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('default: every display frame at 60 Hz and 144 Hz, and motion time equals elapsed time', () => {
    for (const hz of [60, 144]) {
        const p = VA._pacer();
        const f = run(p, { hz, ms: 3000, jitter: 0.4, cost: () => 0.5 });
        assert.equal(f.length, Math.round(3000 / (1000 / hz)), hz + ' Hz: drawn frames');
        assert.ok(gaps(f).every((g) => g === 1), hz + ' Hz: no skipped frame');
        assert.equal(f[0].dt, 0, 'the first frame does not move anything');
        // the sum of dt is the time from the first to the last drawn frame: speed does not depend on the rate
        assert.ok(Math.abs(sum(f.map((x) => x.dt)) - (f[f.length - 1].now - f[0].now)) < 1e-6, hz + ' Hz: dt sum');
        assert.equal(p.state().fps, 0);
        assert.ok(Math.abs(p.state().vsync - 1000 / hz) < 1, hz + ' Hz: measured display interval ' + p.state().vsync);
    }
});

test('a cap keeps an even cadence in whole display frames (also with jittery timestamps)', () => {
    const cases = [[60, 2], [120, 4], [144, 5], [90, 3], [75, 3], [165, 6]];
    for (const [hz, step] of cases) {
        for (const jitter of [0, 0.15 * 1000 / hz]) {   // +-15 % per timestamp, up to +-30 % per interval
            const p = VA._pacer({ maxFps: 30 });
            const f = run(p, { hz, ms: 4000, jitter, seed: hz });
            const g = gaps(f).slice(3);   // after the display interval has been measured
            assert.ok(g.length > 20, hz + ' Hz');
            assert.ok(g.every((x) => x === step), hz + ' Hz jitter ' + jitter.toFixed(1) + ': every ' + step + 'th frame, got ' + JSON.stringify(g.slice(0, 40)));
            assert.ok(1000 / (1000 / hz * step) <= 30.5, hz + ' Hz: at most about 30 fps');
        }
    }
    // the old 30 fps loop on 144 Hz: frames 4-5-5-5-4 apart (uneven). Now: always 5 (28.8 fps), dt ~ 34.7 ms each
    const p = VA._pacer({ maxFps: 30 });
    const f = run(p, { hz: 144, ms: 3000, jitter: 1 }).slice(4);
    f.slice(1).forEach((x) => assert.ok(Math.abs(x.dt - 5000 / 144) < 2.5, 'dt ' + x.dt));
});

test('a missed display frame keeps the capped cadence on the same grid (no burst, no drift)', () => {
    const p = VA._pacer({ maxFps: 30 });
    // 60 Hz, cap 30 -> even frames. The browser skips frame 101: the next callback (102) is still on the grid.
    const f = run(p, { hz: 60, ms: 3000, drop: (i) => i === 101 });
    const odd = f.filter((x) => x.i > 10 && x.i % 2 !== f[f.length - 1].i % 2);
    assert.equal(odd.length, 0, 'drawn frames stay on one parity: ' + JSON.stringify(odd.slice(0, 5)));
});

test('slow frames: steps down to 30 fps, comes back when frames are cheap, and waits longer each time', () => {
    const p = VA._pacer();
    let heavy = true;
    const cost = () => (heavy ? 12 : 1);   // 12 ms of work per frame on a 60 Hz display (16.7 ms) is too much
    let f = run(p, { hz: 60, ms: 1500, cost });
    assert.equal(p.state().fps, 0, 'one slow second is not enough');
    f = run(p, { hz: 60, ms: 2000, start: 2500, cost });
    assert.equal(p.state().fps, 30, 'two slow seconds: 30 fps');
    // still heavy at 30 fps: stays down (no flapping) for a long time
    f = run(p, { hz: 60, ms: 30000, start: 4500, cost });
    assert.equal(p.state().fps, 30);
    assert.ok(gaps(f).slice(2).every((g) => g === 2), 'even cadence while stepped down');
    // cheap again: back to the display rate after about 4 s
    heavy = false;
    f = run(p, { hz: 60, ms: 3000, start: 34500, cost });
    assert.equal(p.state().fps, 30, 'not after 3 s');
    f = run(p, { hz: 60, ms: 2500, start: 37500, cost });
    assert.equal(p.state().fps, 0, 'back up after about 4 s');
    // slow again -> down; this time it takes about 8 s to come back
    heavy = true;
    run(p, { hz: 60, ms: 3500, start: 40000, cost });
    assert.equal(p.state().fps, 30);
    heavy = false;
    run(p, { hz: 60, ms: 6000, start: 43500, cost });
    assert.equal(p.state().fps, 30, 'second return waits longer');
    run(p, { hz: 60, ms: 4000, start: 49500, cost });
    assert.equal(p.state().fps, 0, 'second return after about 8 s');
});

test('a cost that is fine at 60 Hz but heavy at 144 Hz steps down on 144 Hz only, and never flaps', () => {
    const p60 = VA._pacer(), p144 = VA._pacer();
    run(p60, { hz: 60, ms: 20000, cost: () => 5 });
    run(p144, { hz: 144, ms: 20000, cost: () => 5 });
    assert.equal(p60.state().fps, 0, '5 ms of 16.7');
    assert.equal(p144.state().fps, 30, '5 ms of 6.9');
    // stepped down on 144 Hz, the drawn frames still cost 5 ms -> it must not go back up
    const f = run(p144, { hz: 144, ms: 60000, start: 21000, cost: () => 5 });
    assert.equal(p144.state().fps, 30);
    assert.ok(gaps(f).slice(1).every((g) => g === 5));
});

test('missed display frames (the page cannot keep up) also step down', () => {
    const p = VA._pacer();
    run(p, { hz: 60, ms: 4000, cost: () => 1, drop: (i) => i % 3 === 2 });   // a third of the frames never come
    assert.equal(p.state().fps, 30);
});

test('maxFps is fixed (no automatic change) and small touch screens stay at 30 fps', () => {
    const fixed = VA._pacer({ maxFps: 60 });
    let f = run(fixed, { hz: 144, ms: 5000, cost: () => 20 });
    assert.equal(fixed.state().fps, 60);
    assert.equal(fixed.state().auto, false);
    // (the first frames run before the display interval is measured)
    assert.ok(gaps(f).slice(6).every((g) => g === 3), '144 Hz / 60 fps cap -> every 3rd (48 fps): ' + JSON.stringify(gaps(f).slice(0, 12)));
    const low = VA._pacer({ low: true });
    f = run(low, { hz: 60, ms: 10000, cost: () => 0.1 });
    assert.equal(low.state().fps, 30, 'stays at 30 even when frames are cheap');
    assert.ok(gaps(f).slice(3).every((g) => g === 2));
    // maxFps wins over the small-screen default; nonsense values mean "auto"
    assert.equal(VA._pacer({ maxFps: 120, low: true }).state().fps, 120);
    for (const v of [0, -5, NaN, '30', null]) assert.equal(VA._pacer({ maxFps: v }).state().auto, true, String(v));
});

test('pauses: a long gap or reset() starts over with dt 0, and dt is clamped', () => {
    const p = VA._pacer();
    p.frame(1000); assert.ok(p.frame(1016.7) > 16);
    assert.equal(p.frame(5000), 0, 'tab was hidden: start over');
    assert.ok(Math.abs(p.frame(5016.7) - 16.7) < 1e-9);
    p.reset();
    assert.equal(p.frame(5033.4), 0, 'after reset()');
    assert.ok(p.frame(5033.4 + 200) <= 64, 'a 200 ms hitch moves at most 64 ms');
    assert.equal(p.frame(5233.4), -1, 'the same timestamp twice draws once');
    // a very low fixed cap keeps its motion speed (dt is not cut to 64 ms)
    const slow = VA._pacer({ maxFps: 10 });
    const f = run(slow, { hz: 60, ms: 3000 });
    assert.ok(f.slice(3).every((x) => Math.abs(x.dt - 100) < 1), JSON.stringify(f.slice(0, 6).map((x) => x.dt)));
});

// ---------------------------------------------------------------- trail

const SPEED = 0.30, GAP = 1000 / 30 * SPEED;   // px between trail dots (what 0.1.2 drew at 30 fps)
function route(pts) {
    const segs = [];
    let len = 0;
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(l); len += l; }
    return { pts, segs, len };
}
const hop = (pts) => { const c = route(pts); return { c, len: c.len }; };

test('trail: nine dots 10 px apart behind the packet, the same whatever the frame rate', () => {
    const segs = [hop([[0, 0], [200, 0]])];
    // the same packet after 400 ms of travel, stepped at 30, 60 and 144 fps
    const at = (fps) => { let d = 0; const dt = 1000 / fps; for (let t = 0; t + 1e-9 < 400; t += dt) d += Math.min(dt, 400 - t) * SPEED; return VA._trail(segs, 0, d); };
    const a = at(30), b = at(60), c = at(144);
    assert.equal(a.length, 9);
    for (let k = 0; k < 9; k++) {
        assert.ok(Math.abs(a[k][0] - b[k][0]) < 1e-6 && Math.abs(a[k][0] - c[k][0]) < 1e-6, 'dot ' + k);
        assert.ok(Math.abs(a[k][0] - (120 - (9 - k) * GAP)) < 1e-6, 'dot ' + k + ' at ' + a[k][0]);   // oldest first
    }
});

test('trail: reaches back into the previous hop and stops at the start of the path', () => {
    const segs = [hop([[0, 0], [30, 0]]), hop([[100, 0], [100, 100]])];
    const t = VA._trail(segs, 1, 15);   // 15 px into the second hop
    assert.equal(t.length, 4, JSON.stringify(t));   // 5 and (into hop 0) 25, 15, 5 px ... the rest is before the start
    assert.deepEqual(t[t.length - 1].map((v) => Math.round(v * 1000) / 1000), [100, 5]);
    assert.deepEqual(t[0].map((v) => Math.round(v * 1000) / 1000), [5, 0]);
    assert.equal(VA._trail(segs, 0, 0).length, 0, 'just spawned: no trail');
    assert.equal(VA._trail(segs, 0, 25).length, 2);
    assert.deepEqual(VA._trail(segs, 5, 1), [], 'no such hop');
});

// ---------------------------------------------------------------- export size

test('exportScale: wanted scale, lowered to fit the pixel cap and the side cap', () => {
    const { maxPixels, maxSide } = VA.LIMITS;
    assert.equal(VA._exportScale(900, 600, 2), 2);
    assert.equal(VA._exportScale(900, 600), 2, 'default 2');
    assert.equal(VA._exportScale(900, 600, 3), 3);
    for (const [w, h, s] of [[900, 600, 10], [8192, 8192, 2], [8192, 300, 8], [300, 8192, 4], [4000, 3000, 2], [1, 1, 1e6], [8192, 1, 100]]) {
        const k = VA._exportScale(w, h, s);
        assert.ok(k > 0 && k <= s, w + 'x' + h + ' ' + k);
        assert.ok(Math.round(w * k) * Math.round(h * k) <= maxPixels, w + 'x' + h + '@' + k + ' pixels');
        assert.ok(Math.round(w * k) <= maxSide * 2 && Math.round(h * k) <= maxSide * 2, w + 'x' + h + '@' + k + ' side');
    }
    for (const args of [[NaN, NaN, NaN], [0, 0, 0], [-1, 5, -2], [Infinity, 10, 2]]) assert.ok(VA._exportScale(...args) > 0, JSON.stringify(args));
});
