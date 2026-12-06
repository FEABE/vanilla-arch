'use strict';
// A tiny fake browser for running VanillaArch.create() in Node: elements, a 2D context that records every call,
// a fake clock and a manual requestAnimationFrame. Only what vanilla-arch.js touches; nothing is rendered.
const fs = require('node:fs');
const vm = require('node:vm');
const { file } = require('./subject.js');

// A 2D context: methods are recorded in ctx.log (with the stroke / fill state at the time of the call)
function fakeContext(canvas) {
    const state = { canvas, log: [], lineWidth: 1, strokeStyle: '#000', fillStyle: '#000', globalCompositeOperation: 'source-over', globalAlpha: 1 };
    const stack = [];
    const special = {
        measureText: (s) => ({ width: String(s).length * 6 }),
        createLinearGradient: () => ({ addColorStop() {} }),
        getImageData: () => ({ data: [0, 0, 0, 255] }),
        save: () => { stack.push({ lineWidth: state.lineWidth, strokeStyle: state.strokeStyle, fillStyle: state.fillStyle, globalCompositeOperation: state.globalCompositeOperation }); },
        restore: () => { Object.assign(state, stack.pop() || {}); }
    };
    return new Proxy(state, {
        get(t, k) {
            if (typeof k === 'symbol') return undefined;
            if (k in special) return (...a) => { t.log.push({ op: k, args: a }); return special[k](...a); };
            if (k in t) return t[k];
            return (...a) => { t.log.push({ op: k, args: a, lineWidth: t.lineWidth, strokeStyle: t.strokeStyle, fillStyle: t.fillStyle, gco: t.globalCompositeOperation }); };
        },
        set(t, k, v) { t[k] = v; return true; }
    });
}

function makeElement(tag, created) {
    const props = {};
    const style = {
        setProperty(k, v) { props[k] = v; }, removeProperty(k) { delete props[k]; }, props
    };
    const set = new Set();
    const e = {
        tagName: String(tag).toUpperCase(), children: [], parentNode: null, style, className: '', hidden: false, textContent: '',
        attrs: {}, listeners: {},
        classList: { add(c) { set.add(c); }, remove(c) { set.delete(c); }, contains(c) { return set.has(c); } },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; },
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
        removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); },
        dispatch(t, ev) { (this.listeners[t] || []).slice().forEach((f) => f(ev || {})); },
        getBoundingClientRect() { return { left: 0, top: 0, width: 900, height: 600 }; },
        clientWidth: 900, scrollWidth: 900, scrollLeft: 0, offsetLeft: 0, offsetTop: 0, offsetWidth: 120, offsetHeight: 40,
        click() { this.clicked = (this.clicked || 0) + 1; }
    };
    if (e.tagName === 'CANVAS') {
        e.width = 300; e.height = 150;
        e.getContext = () => e.ctx || (e.ctx = fakeContext(e));
        e.toDataURL = () => 'data:image/png;base64,';
        e.toBlob = (cb, type) => cb({ type, width: e.width, height: e.height });
    }
    if (created) created.push(e);
    return e;
}

/**
 * o.hz: display refresh (default 60), o.media: { '<query>': true } for matchMedia, o.screen: { width, height }
 * -> { VA, host, created, clock, frame(), frames(n), ms(t) }
 */
function browser(o) {
    o = o || {};
    const created = [];
    const clock = { t: 1000 };
    let queue = [], id = 0;
    const html = makeElement('html');
    const document = {
        createElement: (tag) => makeElement(tag, created), documentElement: html, hidden: false,
        body: makeElement('body'), addEventListener() {}, removeEventListener() {}
    };
    const env = {
        document,
        performance: { now: () => clock.t },
        requestAnimationFrame(f) { queue.push({ id: ++id, f }); return id; },
        cancelAnimationFrame(x) { queue = queue.filter((q) => q.id !== x); },
        getComputedStyle(el) {
            const c = el && el.style && /^rgba?\(/.test(String(el.style.color)) ? el.style.color : 'rgb(0, 0, 0)';
            return { color: c, fontFamily: '', backgroundColor: 'rgb(255, 255, 255)', borderLeftWidth: '0px', borderRightWidth: '0px', getPropertyValue: () => '' };
        },
        MutationObserver: class { observe() {} disconnect() {} },
        URL: { createObjectURL: () => 'blob:fake', revokeObjectURL() {} },
        setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 5)),
        devicePixelRatio: 1,
        screen: o.screen || { width: 1920, height: 1080 },
        matchMedia: (q) => ({ matches: !!(o.media && o.media[q]), addEventListener() {}, removeEventListener() {} }),
        addEventListener() {}, removeEventListener() {}
    };
    env.window = env;
    vm.runInContext(fs.readFileSync(file, 'utf8'), vm.createContext(env));
    const host = makeElement('div');
    const period = 1000 / (o.hz || 60);
    // one display frame: the clock moves on and the pending animation callbacks run
    function frame() {
        clock.t += period;
        const q = queue; queue = [];
        q.forEach((x) => x.f(clock.t));
    }
    return {
        VA: env.VanillaArch, host, created, clock, frame,
        frames(n) { for (let i = 0; i < n; i++) frame(); },
        pending: () => queue.length
    };
}

module.exports = { browser };
