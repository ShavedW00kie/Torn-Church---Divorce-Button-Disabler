// ==UserScript==
// @name         Torn Church - Divorce Button Disabler
// @namespace    https://github.com/ShavedW00kie/
// @version      1.00.01
// @description  Blocks recognized Church divorce controls and accidental activation. Persistent settings, animated support UI, and supplied modular debugger.
// @author       ShavedW00kie (Torn: ThaWookie [2954173] )
// @license      BSD-3-Clause
// @homepageURL  https://github.com/ShavedW00kie
// @match        https://www.torn.com/church.php*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_info
// @grant        GM_setClipboard
// @grant        GM.setClipboard
// @run-at       document-start
// @noframes
// ==/UserScript==

/*
// @grant        GM_addStyle
// @run-at       document-end
// ==/UserScript==

/*
 * Donation UI Module
 * Version 1.4
 *
 * Reusable support/donation UI for Torn.com userscripts.
 *
 * Features:
 *   - Animated Buy Me a Coffee button
 *   - Animated coffee cup with squash-and-stretch movement
 *   - Animated steam
 *   - Animated coffee fill
 *   - Hover-to-fill coffee effect
 *   - Periodic diagonal button gleam
 *   - Animated liquid-style label transition
 *   - Torn Xanax-tip button
 *   - MutationObserver persistence against Torn/React DOM changes
 *   - TornPDA/mobile-compatible DOM implementation
 *   - Reduced-motion accessibility support
 *
 * License: BSD-3-Clause
 *
 * Copyright (c) 2026 ShavedW00kie
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 *
 * 2. Redistributions in binary form must reproduce the above copyright
 *    notice, this list of conditions and the following disclaimer in the
 *    documentation and/or other materials provided with the distribution.
 *
 * 3. Neither the name of the copyright holder nor the names of its
 *    contributors may be used to endorse or promote products derived from
 *    this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
 * "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
 * LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
 * A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
 * HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
 * LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
 * DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
 * THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

(function (GM_info) {
    "use strict";
    if (location.pathname !== "/church.php") return;
    GM_info = GM_info && GM_info.script ? GM_info : {
        script: { name: "Torn Church - Divorce Button Disabler", version: "1.00.01" }
    };
    const MyDebug = initializeModularDebugger(GM_info.script.name);
    const VERSION = "1.00.01";
    const STORAGE_KEY = "tcd_divorce_guard_settings_v1";
    const MARK = "tcd-divorce-disabled";
    const CONTROL = 'a,button,input[type="button"],input[type="submit"],input[type="image"],[role="button"],[role="link"]';
    const DIALOG = '[role="dialog"],[role="alertdialog"],.confirm,.confirmation,.modal,[class*="confirm"],[class*="modal"],[class*="dialog"]';
    const OWN = '#tcd-settings-btn,#tcd-settings-panel,#tcd-divorce-guard-styles,[id^="tw-debug-"],[id^="us-debug-"]';
    const ATTRIBUTES = ["href", "disabled", "class", "id", "name", "type", "role", "value", "title", "aria-label", "aria-labelledby", "aria-disabled", "tabindex", "data-action", "data-step", "data-type", "action", "formaction"];
    const tracked = new Map();
    let enabled = true; // Guard immediately, including while async settings load.
    let loaded = false;
    let backend = null;
    let storageName = "memory";
    let ui = null;
    let style = null;
    let supportStyle = null;
    let observer = null;
    let writing = false;
    let saveQueue = Promise.resolve();
    let changeNumber = 0;
    let observedBatches = 0;
    let lastCount = -1;

    function log(event, details = {}, level = "INFO") {
        MyDebug.log({ event, ...details }, level);
    }
    function own(node) {
        const el = node && (node.nodeType === 1 ? node : node.parentElement);
        return Boolean(el && el.closest(OWN));
    }
    function normalize(value) { return String(value || "").replace(/\s+/g, " ").trim(); }
    function words(value) {
        return normalize(String(value || "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " "));
    }
    function hasDivorce(value) { return /\bdivorce\b/i.test(words(value)); }
    function negative(value) {
        return /^(?:no\b|cancel\b|close\b|back\b|never\b|do\s+not\b|don['’]?t\b|keep\b|stay\b)|\b(?:cancel|close|history|guide|help)\b/i.test(value);
    }
    function original(el, attr) {
        const record = tracked.get(el);
        return record && record.attributes.has(attr) ? record.attributes.get(attr).original : el.getAttribute(attr);
    }
    function label(el) {
        const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
        const labelled = ids.map(id => document.getElementById(id)?.textContent || "").join(" ");
        return normalize(el.getAttribute("aria-label") || labelled ||
            (el.tagName === "INPUT" ? el.value || el.getAttribute("alt") : el.textContent) || "");
    }
    function divorceURL(value) {
        if (!value) return false;
        try {
            const url = new URL(value, location.href);
            if (url.origin !== location.origin || url.pathname !== "/church.php") return false;
            return [...url.searchParams].some(([key, val]) =>
                hasDivorce(key) || /^(?:action|step|type|do|sid)$/i.test(key) && hasDivorce(val)) || hasDivorce(url.hash);
        } catch (_) { return false; }
    }
    function explicitAction(el) {
        const hint = ["id", "name", "data-action", "data-step", "data-type"]
            .map(attr => words(el.getAttribute(attr))).join(" ");
        if (/\b(?:cancel|close|back|history|help)\b/i.test(hint)) return false;
        return hasDivorce(hint) || divorceURL(original(el, "href")) ||
            divorceURL(el.getAttribute("action")) || divorceURL(el.getAttribute("formaction"));
    }
    function formAction(form) {
        return explicitAction(form) || Array.from(form.elements || []).some(input =>
            input.type === "hidden" && /^(?:action|step|type|do)$/i.test(input.name) && hasDivorce(input.value));
    }
    function isDivorceControl(el) {
        if (!el || !el.matches(CONTROL) || own(el)) return false;
        const text = label(el);
        if (negative(text)) return false;
        // Action labels and identifiers are preferred to arbitrary ancestor text.
        if (hasDivorce(text) || explicitAction(el)) return true;
        const hint = words((el.getAttribute("class") || "").replace(/\btcd-[\w-]+\b/g, ""));
        if (!negative(hint) && hasDivorce(hint)) return true;
        const title = normalize(original(el, "title"));
        if (!negative(title) && hasDivorce(title)) return true;
        if (/^(?:yes|confirm|ok|okay|accept|proceed|continue)[.!]?$/i.test(text)) {
            const dialog = el.closest(DIALOG);
            const content = dialog ? normalize(dialog.textContent) : "";
            if (dialog && !own(dialog) && content.length <= 1000 && hasDivorce(content)) return true;
            if (el.form && formAction(el.form)) return true;
        }
        return false;
    }

    // Attribute ownership stays in memory, not in page-visible data attributes.
    function setOwned(el, record, attr, value) {
        if (!record.attributes.has(attr)) record.attributes.set(attr, { original: el.getAttribute(attr), applied: value });
        if (el.getAttribute(attr) === value) return;
        if (value === null) el.removeAttribute(attr);
        else el.setAttribute(attr, value);
    }
    function protect(el) {
        let record = tracked.get(el);
        if (!record) {
            record = { attributes: new Map(), hadClass: el.classList.contains(MARK) };
            tracked.set(el, record);
            log("control-protected", { tag: el.tagName.toLowerCase() });
        }
        if (!el.classList.contains(MARK)) el.classList.add(MARK);
        setOwned(el, record, "aria-disabled", "true");
        setOwned(el, record, "tabindex", "-1");
        setOwned(el, record, "title", "Divorce blocked by Church Divorce Guard");
        if (el.matches("button,input")) setOwned(el, record, "disabled", "");
        if (el.tagName === "A") setOwned(el, record, "href", null);
    }
    function restore(el, record) {
        for (const [attr, state] of record.attributes) {
            // Do not overwrite a page change that arrived before our observer ran.
            if (el.getAttribute(attr) !== state.applied) continue;
            if (state.original === null) el.removeAttribute(attr);
            else el.setAttribute(attr, state.original);
        }
        if (!record.hadClass) el.classList.remove(MARK);
        tracked.delete(el); // A later enable must take a fresh snapshot.
    }
    function absorbPageChanges(records) {
        for (const mutation of records) {
            if (mutation.type !== "attributes") continue;
            const state = tracked.get(mutation.target)?.attributes.get(mutation.attributeName);
            if (state && mutation.target.getAttribute(mutation.attributeName) !== state.applied) {
                state.original = mutation.target.getAttribute(mutation.attributeName);
            }
        }
    }
    function observe() {
        observer.observe(document, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ATTRIBUTES
        });
    }
    function scan(records = []) {
        if (writing) return;
        writing = true;
        if (observer) {
            records = records.concat(observer.takeRecords());
            observer.disconnect();
        }
        try {
            absorbPageChanges(records);
            ensureUI();
            for (const [el, record] of tracked) {
                if (!enabled || !el.isConnected || !isDivorceControl(el)) restore(el, record);
            }
            if (enabled) document.querySelectorAll(CONTROL).forEach(el => {
                if (isDivorceControl(el)) protect(el);
            });
            updateStatus();
        } finally {
            writing = false;
            if (observer) observe();
        }
    }
    function updateStatus() {
        if (!ui) return;
        const count = tracked.size;
        const message = !loaded ? "Loading settings; protection ON" : !enabled ? "PAUSED" :
            count ? `ACTIVE (${count} protected)` : "ON; no divorce control detected";
        if (ui.badge.textContent !== message) ui.badge.textContent = message;
        ui.badge.classList.toggle("off", !enabled);
        ui.checkbox.checked = enabled;
        ui.checkbox.disabled = !loaded;
        if (lastCount !== count) {
            lastCount = count;
            log("scan-status", { enabled, protectedControls: count });
        }
    }
    function relevant(mutation) {
        if (own(mutation.target)) return false;
        if (mutation.type !== "childList") return true;
        return [...mutation.addedNodes, ...mutation.removedNodes].some(node => !own(node)) ||
            Boolean(ui && (!ui.button.isConnected || !ui.panel.isConnected)) || Boolean(style && !style.isConnected);
    }
    function intercept(event) {
        if (!enabled || own(event.target)) return;
        if ((event.type === "keydown" || event.type === "keyup") && !["Enter", " ", "Spacebar"].includes(event.key)) return;
        let control = null;
        let blocked = false;
        if (event.type === "submit") {
            const form = event.target;
            if (!(form instanceof HTMLFormElement)) return;
            control = event.submitter;
            blocked = Boolean(control && isDivorceControl(control)) || formAction(form);
            if (!control && !blocked) blocked = Array.from(form.elements).some(isDivorceControl);
        } else {
            const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
            control = path.find(node => node instanceof Element && node.matches(CONTROL) && isDivorceControl(node));
            if (!control && event.target instanceof Element) {
                const candidate = event.target.closest(CONTROL);
                if (candidate && isDivorceControl(candidate)) control = candidate;
            }
            blocked = Boolean(control);
        }
        if (!blocked) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        log("interaction-blocked", { type: event.type }, "WARN");
    }

    async function loadSettings() {
        const candidates = [];
        if (typeof GM_getValue === "function" && typeof GM_setValue === "function") candidates.push({
            name: "GM_storage", get: () => GM_getValue(STORAGE_KEY, null), set: value => GM_setValue(STORAGE_KEY, value)
        });
        if (typeof GM !== "undefined" && typeof GM.getValue === "function" && typeof GM.setValue === "function") candidates.push({
            name: "GM.storage", get: () => GM.getValue(STORAGE_KEY, null), set: value => GM.setValue(STORAGE_KEY, value)
        });
        candidates.push({ name: "localStorage", get: () => JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"),
            set: value => localStorage.setItem(STORAGE_KEY, JSON.stringify(value)) });
        for (const candidate of candidates) {
            try {
                const saved = await candidate.get();
                backend = candidate;
                storageName = candidate.name;
                if (saved && typeof saved.enabled === "boolean") enabled = saved.enabled;
                break;
            } catch (error) { log("storage-read-failed", { backend: candidate.name, message: String(error.message || error) }, "WARN"); }
        }
        loaded = true;
        scan();
        if (!backend && ui) ui.status.textContent = "Settings cannot be saved in this browser session.";
        log("initialized", { version: VERSION, enabled, storage: storageName, protectedControls: tracked.size });
    }
    function saveSettings() {
        const value = { enabled };
        const revision = ++changeNumber;
        if (ui) ui.status.textContent = "Saving setting...";
        // Serialize writes so rapid toggles cannot persist out of order.
        saveQueue = saveQueue.then(async () => {
            try {
                if (!backend) throw new Error("No writable storage available");
                await backend.set(value);
                log("settings-saved", { enabled: value.enabled, storage: storageName });
                if (revision === changeNumber && ui) ui.status.textContent = value.enabled ? "Protection enabled and saved." : "Protection paused and saved.";
            } catch (error) {
                // Do not silently switch backends and resurrect an old GM setting on reload.
                log("storage-save-failed", { message: String(error.message || error) }, "ERROR");
                if (revision === changeNumber && ui) ui.status.textContent = "Applied for this page only. Could not save the setting.";
            }
        });
    }

    function create(tag, text, props = {}) {
        const node = document.createElement(tag);
        if (text) node.textContent = text;
        Object.assign(node, props);
        return node;
    }
    function action(text, id, handler) {
        const node = create("button", text, { type: "button", id });
        node.addEventListener("click", handler);
        return node;
    }
    function closePanel() {
        ui.panel.hidden = true;
        ui.button.setAttribute("aria-expanded", "false");
        ui.button.focus();
    }
    function ensureUI() {
        if (!document.body) return;
        if (!style) {
            style = create("style", `
                .${MARK}{opacity:.45!important;filter:grayscale(.8)!important;text-decoration:line-through!important;cursor:not-allowed!important}
                /* Keep the control as a hit target so capture handlers can block it. */
                .${MARK},.${MARK} *{pointer-events:auto!important}
                #tcd-settings-btn{display:inline-flex;align-items:center;margin-left:10px;padding:9px 12px;min-height:44px;
                  border:1px solid #718096;border-radius:7px;background:#1f2937;color:#eef3fa;font:600 12px system-ui;cursor:pointer;touch-action:manipulation}
                #tcd-settings-btn.tcd-floating{position:fixed;right:12px;bottom:54px;z-index:2147483635}
                #tcd-settings-panel{position:fixed;top:65px;right:12px;width:350px;max-width:calc(100vw - 24px);max-height:calc(100vh - 80px);
                  overflow:auto;padding:16px;box-sizing:border-box;background:#14181c;color:#e6edf3;border:1px solid #55616c;
                  border-radius:10px;z-index:2147483640;font:13px/1.5 system-ui;box-shadow:0 8px 28px #000b;touch-action:manipulation}
                #tcd-settings-panel[hidden]{display:none!important}
                #tcd-settings-panel h3{font-size:16px;color:#8fe3a8;margin:0 0 10px}
                #tcd-settings-panel .tcd-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px;cursor:pointer}
                #tcd-settings-panel input{width:22px;height:22px;accent-color:#8fe3a8}
                #tcd-settings-panel .tcd-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
                #tcd-settings-panel button{min-height:44px;padding:8px 10px;border:1px solid #637181;border-radius:6px;background:#273340;color:#eef3fa;cursor:pointer}
                #tcd-settings-panel button:focus-visible,#tcd-settings-btn:focus-visible{outline:2px solid #8fe3a8;outline-offset:3px}
                #tcd-status-badge{color:#8fe3a8;font-weight:bold}#tcd-status-badge.off{color:#ffb5a7}
                #tcd-save-status{min-height:20px;color:#9ed2fa}
                #tcd-settings-panel .tcd-credit{color:#b4c0cb;font-size:11px;margin-top:12px}
                #tcd-settings-panel hr{border:0;border-top:1px solid #55616c;margin:14px 0}
            `, { id: "tcd-divorce-guard-styles" });
        }
        if (!style.isConnected) (document.head || document.body).appendChild(style);
        if (!ui) {
            const panel = create("section", "", { id: "tcd-settings-panel", hidden: true });
            panel.setAttribute("role", "dialog");
            panel.setAttribute("aria-labelledby", "tcd-panel-title");
            const title = create("h3", `Church Divorce Guard v${VERSION}`, { id: "tcd-panel-title" });
            const badge = create("p", "", { id: "tcd-status-badge" });
            badge.setAttribute("role", "status");
            const checkbox = create("input", "", { id: "tcd-enabled-checkbox", type: "checkbox", checked: enabled, disabled: !loaded });
            const row = create("label", "Disable Divorce Button", { className: "tcd-row", htmlFor: checkbox.id });
            row.appendChild(checkbox); // Native label behavior: exactly one toggle.
            checkbox.addEventListener("change", () => { enabled = checkbox.checked; scan(); saveSettings(); });
            const actions = create("div", "", { className: "tcd-actions" });
            actions.append(action("Rescan Page", "tcd-rescan-btn", () => {
                scan();
                ui.status.textContent = `Rescan complete: ${tracked.size} protected control(s).`;
                log("manual-rescan", { protectedControls: tracked.size, observedBatches });
            }), action("Close", "tcd-close-btn", closePanel));
            const status = create("p", "", { id: "tcd-save-status" });
            status.setAttribute("role", "status");
            const debug = create("div", "", { className: "tcd-actions" });
            debug.append(action("🪲", "tcd-debug-btn", () => MyDebug.toggleView()),
                action("📋 Copy Logs to Clipboard", "tcd-copy-debug-btn", function () { void MyDebug.copy(this); }));
            debug.firstChild.setAttribute("aria-label", "Open or close debugger");
            panel.append(title, badge, row, actions, status, create("hr"), debug, buildDonationSection(),
                create("p", "Created by ShavedW00kie (Torn: ThaWookie [2954173])", { className: "tcd-credit" }));
            const button = action("🛡️ Divorce Guard", "tcd-settings-btn", () => {
                panel.hidden = !panel.hidden;
                button.setAttribute("aria-expanded", String(!panel.hidden));
                if (!panel.hidden) checkbox.focus();
            });
            button.setAttribute("aria-controls", panel.id);
            button.setAttribute("aria-expanded", "false");
            panel.addEventListener("keydown", event => {
                if (event.key === "Escape") { event.stopPropagation(); closePanel(); }
            });
            ui = { panel, button, checkbox, badge, status };
        }
        if (!ui.panel.isConnected) document.body.appendChild(ui.panel);
        const host = document.querySelector(".content-title, #top-page-links, .title-black") || document.body;
        const floating = host === document.body;
        if (ui.button.classList.contains("tcd-floating") !== floating) ui.button.classList.toggle("tcd-floating", floating);
        if (ui.button.parentNode !== host) host.appendChild(ui.button);
        ensureDonationStyles();
    }

    // No network hooks or API requests. This is an accidental UI activation guard.
    ["click", "dblclick", "auxclick", "contextmenu", "pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "keydown", "keyup", "submit"]
        .forEach(type => window.addEventListener(type, intercept, { capture: true, passive: false }));

    
    /* Embedded from Donation_UI_Module v1.4.
       Host adapter: settings placement, scoped animation names, unique SVG IDs,
       tracked style node, and darker tip text. All animation states retained. */
    let coffeeInstanceCount = 0;
    function ensureDonationStyles() {
        if (!supportStyle) supportStyle = create("style", `#tcd-donation-slot { position: fixed; bottom: 20px; right: 20px; z-index: 2147483640; display: flex; flex-direction: column; gap: 10px; font-family: Arial, sans-serif; box-sizing: border-box; touch-action: manipulation; } #tcd-donation-slot .tw-support-btn { box-sizing: border-box; display: flex; align-items: center; justify-content: center; min-height: 40px; padding: 10px 15px; border-radius: 8px; font-size: 13px; font-weight: bold; line-height: 1.2; text-align: center; text-decoration: none !important; cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation; } #tcd-donation-slot .tw-support-btn:focus-visible { outline: 2px solid #ffffff; outline-offset: 2px; } #tcd-donation-slot .tw-bmc { position: relative; overflow: hidden; isolation: isolate; display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; min-width: 170px; min-height: 40px; padding: 6px 12px; background: #FFDD00; color: #000000 !important; border: 1px solid #FFDD00; border-radius: 6px; font-size: 11px; font-weight: 600; line-height: 1.2; text-decoration: none !important; box-sizing: border-box; transition: opacity 0.15s ease, transform 0.15s ease; } #tcd-donation-slot .tw-bmc > * { position: relative; z-index: 1; } #tcd-donation-slot .tw-bmc:hover { opacity: 0.9; } #tcd-donation-slot .tw-bmc:active { transform: scale(0.97); } @keyframes tcd-coffee-cup-hop { 0% { transform: translateY(0) scale(1, 1); } 18% { transform: translateY(0.5px) scale(1.08, 0.9); } 32% { transform: translateY(-2px) scale(0.94, 1.08); } 50% { transform: translateY(-3px) scale(1, 1); } 68% { transform: translateY(0) scale(1.1, 0.88); } 84% { transform: translateY(0) scale(0.97, 1.03); } 100% { transform: translateY(0) scale(1, 1); } } #tcd-donation-slot .tcd-coffee-cup { position: relative; display: inline-flex; flex-shrink: 0; transform-origin: 50% 100%; animation: tcd-coffee-cup-hop 2.4s cubic-bezier(0.4, 0, 0.5, 1) infinite; } #tcd-donation-slot .tcd-coffee-cup > svg { position: relative; z-index: 1; display: block; } #tcd-donation-slot .tcd-coffee-cup::before, #tcd-donation-slot .tcd-coffee-cup::after { content: ""; position: absolute; bottom: 74%; width: 2px; height: 4px; border-radius: 999px; background: linear-gradient( to top, rgba(90, 58, 36, 0.5), rgba(90, 58, 36, 0) ); opacity: 0; pointer-events: none; will-change: transform, opacity; } #tcd-donation-slot .tcd-coffee-cup::before { left: 27%; animation: tcd-coffee-steam 2.8s ease-out infinite; } #tcd-donation-slot .tcd-coffee-cup::after { left: 45%; animation: tcd-coffee-steam 2.8s ease-out infinite; animation-delay: -1.4s; } @keyframes tcd-coffee-steam { 0% { opacity: 0; transform: translateY(2px) scale(0.6, 0.5) skewX(0deg); } 30% { opacity: 0.7; transform: translateY(0) scale(1, 0.9) skewX(4deg); } 65% { opacity: 0.4; transform: translateY(-3px) scale(0.85, 1.2) skewX(-5deg); } 100% { opacity: 0; transform: translateY(-5px) scale(0.5, 1.5) skewX(6deg); } } #tcd-donation-slot .tcd-coffee-fill { transform: scaleY(0.15); transform-origin: 50% 100%; animation: tcd-coffee-refill 7s cubic-bezier(0.45, 0, 0.55, 1) infinite; } @keyframes tcd-coffee-refill { 0% { transform: scaleY(0.15); } 30% { transform: scaleY(0.95); } 55% { transform: scaleY(0.75); } 80% { transform: scaleY(0.3); } 100% { transform: scaleY(0.15); } } #tcd-donation-slot .tw-bmc:hover .tcd-coffee-fill { animation: tcd-coffee-fill-to-full 0.45s cubic-bezier(0.4, 0, 0.2, 1) forwards; } @keyframes tcd-coffee-fill-to-full { to { transform: scaleY(1); } } #tcd-donation-slot .tw-bmc::after { content: ""; position: absolute; top: 0; bottom: 0; left: -60%; width: 45%; pointer-events: none; background: linear-gradient( 100deg, transparent 0%, rgba(255, 255, 255, 0.15) 35%, rgba(255, 255, 255, 0.75) 50%, rgba(255, 255, 255, 0.15) 65%, transparent 100% ); transform: skewX(-18deg); will-change: transform; animation: tcd-coffee-glare 5s cubic-bezier(0.5, 0, 0.5, 1) infinite; } @keyframes tcd-coffee-glare { 0% { transform: translateX(0) skewX(-18deg); } 22%, 100% { transform: translateX(400%) skewX(-18deg); } } #tcd-donation-slot .tcd-coffee-label { display: grid; align-items: center; justify-items: center; min-width: 0; } #tcd-donation-slot .tcd-coffee-label > span { grid-area: 1 / 1; white-space: nowrap; transform-origin: 50% 50%; will-change: opacity, transform, filter; animation: tcd-coffee-label-drip 7s cubic-bezier(0.65, 0, 0.35, 1) infinite; } #tcd-donation-slot .tcd-coffee-label > span:nth-child(2) { animation-delay: -3.5s; } @keyframes tcd-coffee-label-drip { 0%, 34% { opacity: 1; transform: translateY(0) scale(1, 1); filter: blur(0); } 38% { opacity: 0.5; transform: translateY(2px) scale(0.94, 1.08); filter: blur(1.2px); } 42% { opacity: 0; transform: translateY(9px) scale(1.06, 0.5); filter: blur(4px); } 42.01%, 92% { opacity: 0; transform: translateY(-9px) scale(1.06, 0.5); filter: blur(4px); } 96% { opacity: 1; transform: translateY(1px) scale(1.05, 0.9); filter: blur(0); } 98% { opacity: 1; transform: translateY(0) scale(0.99, 1.03); filter: blur(0); } 100% { opacity: 1; transform: translateY(0) scale(1, 1); filter: blur(0); } } #tcd-donation-slot .tw-torn-tip { background-color: #8ab63d; color: #ffffff !important; border: 1px solid #6a8c2f; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3); transition: transform 0.2s ease, background-color 0.2s ease; } #tcd-donation-slot .tw-torn-tip:active { transform: scale(0.95); } @media (prefers-reduced-motion: reduce) { #tcd-donation-slot .tcd-coffee-cup { animation: none; } #tcd-donation-slot .tcd-coffee-cup::before, #tcd-donation-slot .tcd-coffee-cup::after { animation: none; opacity: 0; } #tcd-donation-slot .tcd-coffee-fill { animation: none; transform: scaleY(0.8); } #tcd-donation-slot .tcd-coffee-label > span { animation: none; opacity: 0; filter: none; transform: none; } #tcd-donation-slot .tcd-coffee-label > span:nth-child(2) { opacity: 1; } #tcd-donation-slot .tw-bmc::after { animation: none; opacity: 0; } } @media (max-width: 480px) { #tcd-donation-slot { right: 10px; bottom: 10px; left: 10px; width: auto; } #tcd-donation-slot .tw-support-btn { width: 100%; } #tcd-donation-slot .tw-bmc { min-width: 0; } } #tcd-donation-slot{position:static;inset:auto;width:100%;margin-top:12px;z-index:auto} #tcd-donation-slot .tw-torn-tip{color:#142005!important} #tcd-donation-slot .tw-support-btn{min-height:44px} `, { id: "tcd-donation-styles" });
        if (!supportStyle.isConnected) (document.head || document.body).appendChild(supportStyle);
    }
    function buildCoffeeButton() { coffeeInstanceCount += 1; const clipId = `tcd-coffee-clip-${coffeeInstanceCount}-${Math.random().toString(36).slice(2)}`; const bmcLink = document.createElement("a"); bmcLink.className = "tw-support-btn tw-bmc"; bmcLink.href = `https://www.buymeacoffee.com/${encodeURIComponent( "bittick1c" )}`; bmcLink.target = "_blank"; bmcLink.rel = "noopener noreferrer"; bmcLink.title = "Support ThaWookie"; bmcLink.setAttribute( "aria-label", "Buy me a coffee - support ThaWookie" ); const cup = document.createElement("span"); cup.className = "tcd-coffee-cup"; cup.setAttribute( "aria-hidden", "true" ); const svg = document.createElementNS( "http://www.w3.org/2000/svg", "svg" ); svg.setAttribute( "width", "16" ); svg.setAttribute( "height", "16" ); svg.setAttribute( "viewBox", "0 0 24 24" ); svg.setAttribute( "fill", "none" ); svg.setAttribute( "stroke", "currentColor" ); svg.setAttribute( "stroke-width", "1.5" ); svg.setAttribute( "aria-hidden", "true" ); const defs = document.createElementNS( "http://www.w3.org/2000/svg", "defs" ); const clipPath = document.createElementNS( "http://www.w3.org/2000/svg", "clipPath" ); clipPath.setAttribute( "id", clipId ); const clipShape = document.createElementNS( "http://www.w3.org/2000/svg", "path" ); clipShape.setAttribute( "d", "M5 8h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8z" ); clipPath.appendChild( clipShape ); defs.appendChild( clipPath ); svg.appendChild( defs ); const coffeeFill = document.createElementNS( "http://www.w3.org/2000/svg", "rect" ); coffeeFill.setAttribute( "class", "tcd-coffee-fill" ); coffeeFill.setAttribute( "x", "5" ); coffeeFill.setAttribute( "y", "8" ); coffeeFill.setAttribute( "width", "11" ); coffeeFill.setAttribute( "height", "9" ); coffeeFill.setAttribute( "fill", "#6f4e37" ); coffeeFill.setAttribute( "stroke", "none" ); coffeeFill.setAttribute( "clip-path", `url(#${clipId})` ); svg.appendChild( coffeeFill ); const cupBody = document.createElementNS( "http://www.w3.org/2000/svg", "path" ); cupBody.setAttribute( "stroke-linecap", "round" ); cupBody.setAttribute( "stroke-linejoin", "round" ); cupBody.setAttribute( "d", "M5 8h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8z" ); svg.appendChild( cupBody ); const cupHandle = document.createElementNS( "http://www.w3.org/2000/svg", "path" ); cupHandle.setAttribute( "stroke-linecap", "round" ); cupHandle.setAttribute( "stroke-linejoin", "round" ); cupHandle.setAttribute( "d", "M16 9h2.5a2.5 2.5 0 0 1 0 5H16" ); svg.appendChild( cupHandle ); cup.appendChild( svg ); bmcLink.appendChild( cup ); const label = document.createElement("span"); label.className = "tcd-coffee-label"; label.setAttribute( "aria-hidden", "true" ); const supportLabel = document.createElement("span"); supportLabel.textContent = "Support the project?"; const coffeeLabel = document.createElement("span"); coffeeLabel.textContent = "Buy me a coffee"; label.appendChild( supportLabel ); label.appendChild( coffeeLabel ); bmcLink.appendChild( label ); return bmcLink; }
    function buildDonationSection() {
        const container = create("div", "", { id: "tcd-donation-slot" });
        container.setAttribute("role", "complementary");
        container.setAttribute("aria-label", "Support ThaWookie");
        const tip = create("a", "💊 Send a Xanax Tip", {
            className: "tw-support-btn tw-torn-tip", href: "https://www.torn.com/item.php",
            target: "_blank", rel: "noopener noreferrer",
            title: 'Opens Items: search "Xanax", tap Send, enter ThaWookie [2954173]'
        });
        tip.setAttribute("aria-label", "Send a Xanax tip to ThaWookie [2954173]");
        container.append(buildCoffeeButton(), tip);
        return container;
    }


    observer = new MutationObserver(records => {
        if (!records.some(relevant)) return;
        observedBatches++;
        scan(records);
    });
    scan();
    void loadSettings();

    /**
 * File: userscript-debugger-module.js
 * Version: 1.0.4
 * Advanced Modular Userscript Debugger with optional DOM Inspector
 * Author: ShavedW00kie (Torn: ThaWookie [2954173] )
 * Namespace: https://github.com/ShavedW00kie/
 * Target: Embedded inside a Torn.com userscript IIFE (desktop and TornPDA).
 * License: BSD-3-Clause
 *
 * Copyright (c) 2026 ShavedW00kie
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software
 *    without specific prior written permission.
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
 * POSSIBILITY OF SUCH DAMAGE.
 *
 * Integration inside the host userscript's IIFE, AFTER this function definition:
 *   const MyDebug = initializeModularDebugger(GM_info.script.name);
 *   MyDebug.log("Ready");
 *   bugButton.addEventListener("click", () => MyDebug.toggleView());
 *   copyButton.addEventListener("click", function () { void MyDebug.copy(this); });
 *   // Optional: MyDebug.inspect(), MyDebug.inspectElement(element),
 *   // MyDebug.watchElement(element), MyDebug.stopInspection(), MyDebug.destroy().
 *
 * This file is a source module, not an independently installable userscript.
 * The host userscript supplies its own ==UserScript== metadata and IIFE.
 */
function initializeModularDebugger(scriptNamespace) {
    "use strict";
    if (scriptNamespace === undefined) scriptNamespace = "App";

    const randomId = (() => {
        try {
            if (typeof crypto !== "undefined" && crypto.randomUUID) {
                return crypto.randomUUID().replace(/-/g, "");
            }
        } catch (_) { /* WebView fallback. */ }
        return Math.random().toString(36).slice(2) + Date.now().toString(36);
    })();
    const id = `tw-debug-${randomId}`;
    const LIMITS = Object.freeze({
        buffer: (10 * 1024 * 1024) - (900 * 1024),
        entry: 64 * 1024,
        renderEntries: 180,
        renderChars: 128 * 1024,
        report: 15000,
        html: 6000,
        parents: 6,
        children: 12,
        nodes: 65,
        mutations: 40
    });
    const state = {
        logs: [], head: 0, length: 0, destroyed: false, 
        frames: new Set(), statuses: new Map(), resizeObserver: null,
        root: null, logArea: null, inspector: null, inspectorText: null,
        style: null, statusBar: null, highlight: null,
        panelMode: "logs", selected: null, picking: false,
        watching: false, changeLog: [],
        observer: null, parentObserver: null, uiObserver: null,
        observedBody: null, renderPending: false,
        pendingMutations: 0, mutationLogPending: false,
        viewportListeners: false, highlightPending: false
    };
    const SENSITIVE = /(?:^key$|api[_-]?key|apikey|token|auth|authorization|cookie|secret|passwd|password|csrf|session|bearer|credential|client[_-]?secret|refresh[_-]?token|access[_-]?token)/i;
    const SAFE_ATTRIBUTES = new Set([
        "id", "class", "role", "type", "aria-expanded",
        "aria-hidden", "data-testid", "data-test", "data-role", "data-state"
    ]);

    /* ---------- Redacted, bounded logging ---------- */
    function redact(value) {
        return String(value)
            .replace(/\b(?:Authorization|Proxy-Authorization)\s*:\s*[^\r\n]+/gi, "Authorization: [REDACTED]")
            .replace(/\b[A-Za-z0-9]{16}\b/g, "[POSSIBLE KEY REDACTED]")
            // Bearer tokens and known secret-bearing URL parameters.
            .replace(/(\bBearer\s+)[A-Za-z0-9._~+/-]+/gi, "$1[REDACTED]")
            .replace(/([?&](?:key|api_key|token|access_token|refresh_token|secret|session|csrf)=)[^&#\s\"'<>}\]]+/gi, "$1[REDACTED]")
            // Quoted property values, including embedded spaces.
            .replace(/(["']?(?:api[_-]?key|apikey|token|authorization|cookie|password|passwd|secret|csrf|session|access[_-]?token|refresh[_-]?token)["']?\s*[:=]\s*)(["'])([^"']*)\2/gi,
                (_, prefix, quote) => `${prefix}${quote}[REDACTED]${quote}`)
            // Unquoted key=value patterns.
            .replace(/(["']?(?:api[_-]?key|apikey|token|authorization|cookie|password|passwd|secret|csrf|session|access[_-]?token|refresh[_-]?token)["']?\s*[:=]\s*)(?!["'])([^\s"',;}&\]]+)/gi,
                (_, prefix) => `${prefix}[REDACTED]`);
    }

    // Does not call getters or toJSON. Proxies can still execute traps; never
    // deliberately pass hostile proxies to an in-process diagnostic function.
    function safeSerialize(value) {
        let remaining = 240;
        const path = new WeakSet();
        function visit(item, depth) {
            if (--remaining < 0) return "[Traversal limit]";
            if (typeof item === "string") return redact(item.slice(0, 8192));
            if (item === null || typeof item === "boolean" || typeof item === "number") return item;
            if (typeof item === "undefined") return "[undefined]";
            if (typeof item === "bigint" || typeof item === "symbol") return String(item);
            if (typeof item === "function") return "[Function]";
            if (path.has(item)) return "[Circular]";
            if (depth >= 5) return "[Depth limit]";
            path.add(item);
            try {
                const result = Object.create(null);
                let count = 0;
                if (item instanceof Error) {
                    for (const key of ["name", "message", "stack"]) {
                        const descriptor = Object.getOwnPropertyDescriptor(item, key);
                        result[key] = descriptor && "value" in descriptor
                            ? visit(descriptor.value, depth + 1) : "[Unavailable/accessor]";
                    }
                }
                // for-in permits early exit without allocating Object.keys for
                // every property. Reflection itself is not a hard time limit.
                for (const key in item) {
                    if (!Object.prototype.hasOwnProperty.call(item, key)) continue;
                    if (++count > 40 || remaining <= 0) { result["[Truncated]"] = true; break; }
                    const descriptor = Object.getOwnPropertyDescriptor(item, key);
                    result[redact(key.slice(0, 160))] = SENSITIVE.test(key) ? "[REDACTED]"
                        : descriptor && "value" in descriptor ? visit(descriptor.value, depth + 1) : "[Accessor omitted]";
                }
                return result;
            } catch (_) { return "[Unserializable]"; }
            finally { path.delete(item); }
        }
        try {
            if (typeof value === "string") return redact(value.slice(0, LIMITS.entry));
            return JSON.stringify(visit(value, 0));
        } catch (_) { return "[Unserializable]"; }
    }
    function scheduleFrame(callback) {
        if (state.destroyed) return;
        if (typeof requestAnimationFrame !== "function") { callback(); return; }
        const handle = requestAnimationFrame(() => {
            state.frames.delete(handle);
            if (!state.destroyed) callback();
        });
        state.frames.add(handle);
    }
    function trim(text, max) {
        text = String(text);
        return text.length > max ? `${text.slice(0, Math.max(0, max - 17))}[TRUNCATED]` : text;
    }
    function log(message, level = "INFO") {
        if (state.destroyed) return;
        const label = typeof level === "string" && /^(INFO|WARN|ERROR|DEBUG)$/i.test(level) ? level.toUpperCase() : "INFO";
        const timestamp = new Date().toISOString();
        const entry = trim(`[${timestamp}] [${label}] ${safeSerialize(message)}`, LIMITS.entry);
        const size = entry.length + 1;
        while (state.head < state.logs.length && state.length + size > LIMITS.buffer) {
            state.length -= state.logs[state.head].length + 1;
            state.logs[state.head++] = null; // Release pruned strings immediately.
        }
        if (state.head > 2048) { state.logs = state.logs.slice(state.head); state.head = 0; }
        state.logs.push(entry);
        state.length += size;
        queueRender();
    }
    const info = message => log(message, "INFO");
    const warn = message => log(message, "WARN");
    const error = message => log(message, "ERROR");
    function clear() {
        state.logs.length = 0;
        state.head = 0;
        state.length = 0;
        renderLogs();
    }
    function queueRender() {
        if (!state.logArea || !state.root || state.root.hidden || state.panelMode !== "logs") return;
        if (state.renderPending) return;
        state.renderPending = true;
        scheduleFrame(() => { state.renderPending = false; renderLogs(); });
    }
    function renderLogs() {
        if (state.destroyed || !state.root || state.root.hidden || !state.logArea || !state.logArea.isConnected || state.panelMode !== "logs") return;
        const subset = [];
        let chars = 0;
        for (let i = state.logs.length - 1; i >= state.head && subset.length < LIMITS.renderEntries; i--) {
            if (chars + state.logs[i].length + 1 > LIMITS.renderChars) break;
            subset.unshift(state.logs[i]); chars += state.logs[i].length + 1;
        }
        const skipped = state.logs.length - state.head - subset.length;
        state.logArea.textContent = (skipped ? `[${skipped} earlier entries retained for copying]\n` : "") + subset.join("\n");
        state.logArea.scrollTop = state.logArea.scrollHeight;
    }

    /* ---------- Clipboard (Tampermonkey, TornPDA, browser) ---------- */
    function copyFallback(text) {
        if (!document.body) return false;
        const input = document.createElement("textarea");
        const previousFocus = document.activeElement;
        const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
        const ranges = [];
        if (selection) for (let i = 0; i < selection.rangeCount; i++) ranges.push(selection.getRangeAt(i).cloneRange());
        let caret = null;
        try { if (previousFocus && typeof previousFocus.selectionStart === "number") caret = [previousFocus.selectionStart, previousFocus.selectionEnd, previousFocus.selectionDirection]; } catch (_) {}
        input.value = text;
        input.readOnly = true;
        input.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;z-index:-1";
        try {
            document.body.appendChild(input);
            input.focus();
            input.select();
            input.setSelectionRange(0, text.length);
            return Boolean(document.execCommand("copy"));
        } catch (_) { return false; }
        finally {
            input.remove();
            try { if (previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
                if (caret) previousFocus.setSelectionRange(...caret);
                if (selection) { selection.removeAllRanges(); ranges.forEach(range => selection.addRange(range)); } } catch (_) { /* Non-focusable element. */ }
        }
    }
    async function writeClipboard(text) {
        try {
            if (typeof GM_setClipboard === "function") {
                await Promise.resolve(GM_setClipboard(text, "text"));
                return true;
            }
            if (typeof GM !== "undefined" && typeof GM.setClipboard === "function") {
                await GM.setClipboard(text, "text");
                return true;
            }
        } catch (_) { /* Try browser APIs. */ }
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(text); return true; }
            catch (_) { /* Restricted WebView. */ }
        }
        return copyFallback(text);
    }
    function showCopyResult(button, result) {
        if (state.destroyed || !button || !button.isConnected) return;
        let saved = state.statuses.get(button);
        if (saved) clearTimeout(saved.timer);
        else saved = { nodes: Array.from(button.childNodes), timer: null };
        button.textContent = result;
        // This timer is only UI feedback, never element discovery or polling.
        saved.timer = setTimeout(() => {
            button.replaceChildren(...saved.nodes);
            state.statuses.delete(button);
        }, 1300);
        state.statuses.set(button, saved);
    }
    async function copy(button = null) {
        if (state.destroyed) return false;
        const text = state.logs.slice(state.head).join("\n");
        if (!text) { showCopyResult(button, "Empty"); return false; }
        const success = await writeClipboard(text);
        showCopyResult(button, success ? "Copied!" : "Failed");
        if (!success) warn("Clipboard unavailable. Open debugger to select and copy manually.");
        return success;
    }

    /* ---------- Safe DOM descriptions ---------- */
    function isElement(node) { return Boolean(node && node.nodeType === 1 && node.tagName); }
    function tag(node) { return isElement(node) ? node.tagName.toLowerCase() : "(none)"; }
    function describe(node) {
        if (!isElement(node)) return "(none)";
        let text = tag(node);
        const nodeId = node.getAttribute("id");
        if (nodeId && !SENSITIVE.test(nodeId)) text += `#${trim(redact(nodeId), 50)}`;
        const classes = Array.from(node.classList || []).filter(name => !SENSITIVE.test(name)).slice(0, 3);
        if (classes.length) text += "." + classes.map(name => trim(redact(name), 48)).join(".");
        return trim(text, 180);
    }
    function selectorSegment(node) {
        if (!isElement(node)) return "";
        const nodeId = node.getAttribute("id");
        if (nodeId && /^[A-Za-z_][\w-]{0,60}$/.test(nodeId) && !SENSITIVE.test(nodeId)) {
            return `#${nodeId}`;
        }
        let part = tag(node);
        const classNames = Array.from(node.classList || [])
            .filter(name => /^[A-Za-z_][\w-]{0,45}$/.test(name) && !SENSITIVE.test(name))
            .slice(0, 2);
        part += classNames.map(name => `.${name}`).join("");
        if (node.parentElement) {
            const same = Array.from(node.parentElement.children).filter(sibling => sibling.tagName === node.tagName);
            if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
        }
        return part;
    }
    function makeSelector(element) {
        const segments = [];
        let current = element;
        for (let step = 0; step < LIMITS.parents && isElement(current); step++) {
            const segment = selectorSegment(current);
            segments.unshift(segment);
            if (segment.startsWith("#")) break;
            current = current.parentElement;
        }
        const selector = segments.join(" > ");
        if (selector.length > 500) return "(selector exceeds safe length)";
        if (redact(selector) !== selector) return "(selector omitted: possible credential)";
        return selector;
    }
    function safeAttributeText(element) {
        const result = [];
        if (!isElement(element)) return "";
        for (const attr of Array.from(element.attributes || [])) {
            if (!SAFE_ATTRIBUTES.has(attr.name) || SENSITIVE.test(attr.name)) continue;
            if (SENSITIVE.test(attr.value)) continue;
            result.push(`${attr.name}="${escapeHTML(trim(redact(attr.value), 90))}"`);
            if (result.length >= 8) break;
        }
        return result.length ? ` ${result.join(" ")}` : "";
    }
    function escapeHTML(value) {
        return String(value).replace(/[&<>"']/g, character => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[character]);
    }
    function structuralHTML(element) {
        let budget = LIMITS.nodes;
        const skip = /^(script|style|noscript|template|iframe|object|embed)$/i;
        function recurse(node, depth) {
            if (!isElement(node) || budget-- <= 0) return "";
            const name = tag(node);
            const open = `<${name}${safeAttributeText(node)}>`;
            if (skip.test(name)) return `${open}[contents omitted]</${name}>`;
            if (depth >= 2) return `${open}[descendants omitted]</${name}>`;
            const kids = Array.from(node.children).slice(0, LIMITS.children);
            const nested = kids.map(child => recurse(child, depth + 1)).join("\n");
            const note = node.children.length > LIMITS.children ? "\n[additional children omitted]" : "";
            return `${open}${nested ? `\n${nested}${note}\n` : "[text omitted]"}</${name}>`;
        }
        return trim(recurse(element, 0), LIMITS.html);
    }
    function reactRootHint(element) {
        let node = element;
        for (let i = 0; i < LIMITS.parents && isElement(node); i++, node = node.parentElement) {
            const candidateId = node.getAttribute("id") || "";
            if (/^(?:react-root|root|__next)$/i.test(candidateId) || node.hasAttribute("data-reactroot")) {
                return `${describe(node)} (heuristic only)`;
            }
        }
        return "Not detected (does not rule out React)";
    }
    function getInspectionReport() {
        const element = state.selected;
        if (!isElement(element)) return "No element selected.";
        const ancestors = [];
        let ancestor = element.parentElement;
        for (let i = 0; i < LIMITS.parents && isElement(ancestor); i++, ancestor = ancestor.parentElement) {
            ancestors.push(`  ${i + 1}. ${describe(ancestor)}`);
        }
        const children = Array.from(element.children).slice(0, LIMITS.children)
            .map((child, index) => `  ${index + 1}. ${describe(child)}`);
        const page = typeof location !== "undefined"
            ? (location.origin === "null" ? "(local document)" : `${location.origin}${location.pathname}`)
            : "(unknown)";
        return trim(redact([
            `DOM INSPECTION | ${redact(String(scriptNamespace))}`,
            `Time: ${new Date().toISOString()}`,
            `Page (query omitted): ${redact(page)}`,
            `Selected: ${describe(element)}`,
            `Connected: ${element.isConnected}`,
            `Selector (best effort): ${makeSelector(element)}`,
            `React container hint: ${reactRootHint(element)}`,
            `Parent chain:\n${ancestors.join("\n") || "  (none)"}`,
            `Immediate children (${element.children.length}):\n${children.join("\n") || "  (none)"}`,
            `Sibling context: previous=${describe(element.previousElementSibling)}, next=${describe(element.nextElementSibling)}`,
            `Structural preview (text nodes, form values, URLs and scripts omitted; review attributes before sharing):\n${structuralHTML(element)}`,
            `Recent observed mutations (${state.changeLog.length}):\n${state.changeLog.join("\n") || "  (none)"}`
        ].join("\n\n")), LIMITS.report);
    }

    /* ---------- On-demand DOM selection and mutation watch ---------- */
    function isOurUI(node) {
        return Boolean(isElement(node) && (
            (state.root && state.root.contains(node)) ||
            (state.highlight && state.highlight.contains(node))
        ));
    }
    function ensureHighlight() {
        if (state.destroyed || !state.selected || !state.root || state.root.hidden || state.panelMode !== "inspect") return null;
        if (state.highlight && state.highlight.isConnected) return state.highlight;
        if (!document.body) return null;
        const node = document.createElement("div");
        node.setAttribute("aria-hidden", "true");
        node.style.cssText = "position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #00dbff;box-shadow:0 0 0 1px #001e28;box-sizing:border-box;display:none";
        document.body.appendChild(node);
        state.highlight = node;
        return node;
    }
    function updateHighlight() {
        const marker = ensureHighlight();
        if (!marker) return;
        const node = state.selected;
        if (!isElement(node) || !node.isConnected || !state.root || state.root.hidden || state.panelMode !== "inspect") {
            marker.style.display = "none";
            return;
        }
        const rect = node.getBoundingClientRect();
        marker.style.display = "block";
        marker.style.top = `${rect.top}px`;
        marker.style.left = `${rect.left}px`;
        marker.style.width = `${rect.width}px`;
        marker.style.height = `${rect.height}px`;
    }
    function onViewportChanged() {
        if (state.destroyed || !state.selected || state.highlightPending || state.panelMode !== "inspect") return;
        state.highlightPending = true;
        scheduleFrame(() => {
            state.highlightPending = false;
            updateHighlight();
        });
    }
    function setViewportListeners(enable) {
        if (typeof window === "undefined" || enable === state.viewportListeners) return;
        state.viewportListeners = enable;
        const method = enable ? "addEventListener" : "removeEventListener";
        window[method]("scroll", onViewportChanged, true);
        window[method]("resize", onViewportChanged);
    }
    function removeHighlight() {
        if (state.highlight) { state.highlight.remove(); state.highlight = null; }
    }
    function updateInspector() {
        if (!state.inspectorText) return;
        state.inspectorText.textContent = state.selected ? trim([
            `Selected: ${describe(state.selected)}`,
            `Parent: ${describe(state.selected.parentElement)}`,
            `Children: ${state.selected.children.length}`,
            `Selector: ${makeSelector(state.selected)}`,
            `Connected: ${state.selected.isConnected}`,
            `Watch: ${state.watching ? "ON" : "OFF"} | Changes: ${state.changeLog.length}`
        ].join("\n"), 1100) : "Tap Pick, then tap a Torn page element.\nNo page data is collected until inspection is used.";
        if (state.statusBar) state.statusBar.textContent = state.picking ? "PICK MODE: tap a page element or press Esc" : "Inspector idle";
        updateHighlight();
    }
    function suppressPickAction(event) {
        if (isOurUI(event.target)) return;
        event.stopImmediatePropagation();
        // Preserve the browser synthetic click needed for tap selection.
    }
    function onPickClick(event) {
        if (isOurUI(event.target)) return;
        // Capture before Torn/React click handlers so selecting a link does not navigate.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (isElement(event.target)) inspectElement(event.target);
        stopPicker();
    }
    function onPickKey(event) {
        if (event.key === "Escape") {
            event.preventDefault();
            stopPicker();
            updateInspector();
        }
    }
    function startPicker() {
        if (state.destroyed || !state.root || !state.root.isConnected || state.root.hidden || state.picking) return;
        state.picking = true;
        document.addEventListener("click", onPickClick, true);
        ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"].forEach(type => document.addEventListener(type, suppressPickAction, { capture: true, passive: false }));
        document.addEventListener("keydown", onPickKey, true);
        updateInspector();
    }
    function stopPicker() {
        if (!state.picking) return;
        state.picking = false;
        document.removeEventListener("click", onPickClick, true);
        ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"].forEach(type => document.removeEventListener(type, suppressPickAction, true));
        document.removeEventListener("keydown", onPickKey, true);
        updateInspector();
    }
    function stopWatch() {
        if (state.observer) state.observer.disconnect();
        if (state.parentObserver) state.parentObserver.disconnect();
        state.observer = null;
        state.parentObserver = null;
        state.watching = false;
        state.pendingMutations = 0;
        updateInspector();
    }
    function handleMutations(mutations) {
        if (!state.watching) return;
        const stamp = new Date().toISOString();
        let changed = 0;
        for (const mutation of mutations) {
            if (changed >= 8) break;
            const detail = mutation.type === "characterData" ? "text node changed (content omitted)" : mutation.type === "attributes"
                ? `attribute ${mutation.attributeName} on ${describe(mutation.target)}`
                : `childList (+${mutation.addedNodes.length}/-${mutation.removedNodes.length}) on ${describe(mutation.target)}`;
            state.changeLog.push(`[${stamp}] ${detail}`);
            changed++;
        }
        while (state.changeLog.length > LIMITS.mutations) state.changeLog.shift();
        if (changed) {
            state.pendingMutations += changed;
            if (!state.mutationLogPending) {
                state.mutationLogPending = true;
                scheduleFrame(() => {
                    state.mutationLogPending = false;
                    const count = state.pendingMutations;
                    state.pendingMutations = 0;
                    if (count && state.watching) log(`DOM watch: ${count} sampled change(s) near ${describe(state.selected)}`, "DEBUG");
                });
            }
        }
        if (state.selected && !state.selected.isConnected) {
            warn(`DOM watch: selected element detached: ${describe(state.selected)}`);
            stopWatch();
        }
        updateInspector();
    }
    function watchElement(element = state.selected) {
        if (state.destroyed || !isElement(element) || !element.isConnected || element === document.documentElement || element === document.body) {
            warn("DOM watch requires a specific element, not the document root/body.");
            return false;
        }
        if (typeof MutationObserver === "undefined") {
            warn("MutationObserver is unavailable in this WebView.");
            return false;
        }
        stopWatch();
        if (element !== state.selected && !inspectElement(element)) return false;
        state.changeLog.length = 0;
        // Observe the chosen subtree and direct child lists along its ancestor chain.
        state.observer = new MutationObserver(handleMutations);
        state.observer.observe(element, {
            attributes: true, childList: true, characterData: true, subtree: true,
            attributeFilter: ["class", "id", "role", "aria-expanded", "hidden", "disabled", "data-state"]
        });
        if (element.parentElement) {
            state.parentObserver = new MutationObserver(handleMutations);
            let ancestor = element.parentElement;
            while (ancestor) {
                state.parentObserver.observe(ancestor, { childList: true });
                ancestor = ancestor.parentNode;
            }
        }
        state.watching = true;
        info(`DOM watch enabled: ${describe(element)}`);
        updateInspector();
        return true;
    }
    function moveSelection(direction) {
        const selected = state.selected;
        if (!isElement(selected)) return;
        const next = direction === "parent" ? selected.parentElement : selected.firstElementChild;
        if (next && next !== document.body && next !== document.documentElement) inspectElement(next);
    }
    function inspectElement(element) {
        if (state.destroyed || !isElement(element) || isOurUI(element) || !ensureUI()) return false;
        if (state.watching && state.selected !== element) stopWatch();
        state.selected = element;
        if (state.resizeObserver) state.resizeObserver.disconnect();
        if (typeof ResizeObserver === "function") {
            state.resizeObserver = new ResizeObserver(onViewportChanged);
            state.resizeObserver.observe(element);
        }
        state.changeLog.length = 0;
        showPanel("inspect");
        updateInspector();
        info(`DOM selected: ${describe(element)} | ${makeSelector(element)}`);
        return true;
    }
    function inspect() {
        if (!showPanel("inspect")) return false;
        startPicker();
        return true;
    }
    function stopInspection() {
        stopPicker();
        stopWatch();
        state.selected = null;
        if (state.resizeObserver) state.resizeObserver.disconnect();
        state.resizeObserver = null;
        state.changeLog.length = 0;
        removeHighlight();
        setViewportListeners(false);
        if (state.root && !state.root.hidden) showPanel("logs");
    }
    async function copyInspection(button = null) {
        if (state.destroyed) return false;
        if (!state.selected) { showCopyResult(button, "No selection"); return false; }
        const result = await writeClipboard(getInspectionReport());
        showCopyResult(button, result ? "Copied!" : "Failed");
        return result;
    }

    /* ---------- Compact UI, created on first use ---------- */
    function createButton(text, label, handler) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = text;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.className = `${id}-btn`;
        button.addEventListener("click", handler);
        return button;
    }
    function ensureStyles() {
        if (state.destroyed) return;
        if (state.style && state.style.isConnected) return;
        if (!document.head && !document.body) return;
        const style = document.createElement("style");
        style.id = `${id}-styles`;
        style.textContent = `
          @keyframes ${id}-reset {from{opacity:.7}to{opacity:1}}
          .${id}-flash{animation:${id}-reset 1.3s ease 1}
          #${id}{position:fixed;right:12px;bottom:12px;width:min(430px,calc(100vw - 24px));
            height:320px;max-height:70vh;display:flex;flex-direction:column;gap:8px;padding:10px;
            background:#191919;color:#e2ffe7;border:1px solid #46db85;border-radius:8px;
            box-shadow:0 6px 25px #0009;box-sizing:border-box;font:12px/1.45 monospace;
            z-index:2147483647;touch-action:manipulation}
          #${id}[hidden],#${id} [hidden]{display:none!important}
          #${id} button{font:11px/1.2 sans-serif;min-height:30px;cursor:pointer}
          #${id} .${id}-btn{border:1px solid #616161;border-radius:4px;background:#292929;
            color:#fff;padding:6px;touch-action:manipulation}
          #${id} .${id}-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
          #${id} .${id}-title{font-weight:bold;flex:1 1 120px;min-width:0;overflow:hidden;text-overflow:ellipsis}
          #${id} .${id}-body{flex:1;min-height:0;overflow:auto;white-space:pre-wrap;
            overflow-wrap:anywhere;user-select:text}
          #${id} .${id}-actions{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:5px}
          #${id} .${id}-status{font-size:11px;color:#ace3fc}
          #${id} button:focus-visible{outline:2px solid #91dfff;outline-offset:2px}
          @media(max-width:480px){#${id}{right:8px;bottom:8px;width:calc(100vw - 16px);
            height:290px;font-size:11px}}
          @media(prefers-reduced-motion:reduce){.${id}-flash{animation:none}}
        `;
        (document.head || document.body).appendChild(style);
        state.style = style;
    }
    function ensureUI() {
        if (state.destroyed) return false;
        if (state.root && state.root.isConnected) { ensureStyles(); return true; }
        if (!document.body) return false;
        ensureStyles();
        const root = document.createElement("section");
        root.id = id;
        root.hidden = true;
        root.setAttribute("aria-label", `Debug console: ${String(scriptNamespace)}`);
        const toolbar = document.createElement("div");
        toolbar.className = `${id}-toolbar`;
        const title = document.createElement("span");
        title.className = `${id}-title`;
        title.textContent = `🪲 ${String(scriptNamespace)}`;
        toolbar.append(title,
            createButton("Copy", "Copy logs", function () { void copy(this); }),
            createButton("Clear", "Clear logs", clear),
            createButton("🔍", "Inspect Torn DOM element", inspect),
            createButton("Hide", "Hide debugger", () => toggleView()));
        const logArea = document.createElement("pre");
        logArea.className = `${id}-body`;
        logArea.style.margin = "0";
        const inspector = document.createElement("div");
        inspector.className = `${id}-body`;
        inspector.hidden = true;
        const actions = document.createElement("div");
        actions.className = `${id}-actions`;
        actions.append(
            createButton("Pick", "Pick element by tapping it", startPicker),
            createButton("↑ Parent", "Inspect parent element", () => moveSelection("parent")),
            createButton("↓ Child", "Inspect first child element", () => moveSelection("child")),
            createButton("Watch", "Watch selected element for DOM mutations", () => { watchElement(); }),
            createButton("Stop watch", "Disconnect mutation observers", stopWatch),
            createButton("Copy DOM", "Copy sanitized DOM report", function () { void copyInspection(this); }),
            createButton("Exit", "Close inspector", stopInspection));
        const status = document.createElement("div");
        status.className = `${id}-status`;
        const details = document.createElement("pre");
        details.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0;font:inherit";
        inspector.append(actions, status, details);
        root.append(toolbar, logArea, inspector);
        document.body.appendChild(root);
        Object.assign(state, { root, logArea, inspector, inspectorText: details, statusBar: status });
        attachUIObserver();
        return true;
    }
    function attachUIObserver() {
        if (typeof MutationObserver === "undefined" || !document.body) return;
        if (state.uiObserver) state.uiObserver.disconnect();
        // Only direct children of body, not the constantly changing React subtree.
        state.uiObserver = new MutationObserver(() => {
            if (state.root && (!state.root.isConnected || state.observedBody !== document.body)) {
                stopPicker();
                stopWatch();
                removeHighlight();
                setViewportListeners(false);
                if (state.root) state.root.remove();
                if (state.resizeObserver) state.resizeObserver.disconnect();
                state.resizeObserver = null;
                state.selected = null;
                state.root = state.logArea = state.inspector = state.inspectorText = state.statusBar = null;
                state.uiObserver.disconnect();
            }
        });
        state.uiObserver.observe(document.body, { childList: true });
        if (document.documentElement) state.uiObserver.observe(document.documentElement, { childList: true });
        state.observedBody = document.body;
    }
    function showPanel(panel) {
        if (!ensureUI()) return false;
        state.root.hidden = false;
        state.panelMode = panel;
        setViewportListeners(panel === "inspect");
        state.logArea.hidden = panel !== "logs";
        state.inspector.hidden = panel !== "inspect";
        if (panel === "logs") renderLogs();
        else updateInspector();
        return true;
    }
    function toggleView() {
        if (!ensureUI()) return false;
        if (!state.root.hidden) {
            // A hidden debugger must not keep an active DOM picker or watch.
            stopInspection();
            state.root.hidden = true;
            return false;
        }
        showPanel("logs");
        return true;
    }

    function destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        stopInspection();
        if (state.uiObserver) state.uiObserver.disconnect();
        if (state.resizeObserver) state.resizeObserver.disconnect();
        for (const handle of state.frames) {
            if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
        }
        state.frames.clear();
        for (const [button, saved] of state.statuses) {
            clearTimeout(saved.timer);
            button.replaceChildren(...saved.nodes);
        }
        state.statuses.clear();
        if (state.root) state.root.remove();
        if (state.style) state.style.remove();
        removeHighlight();
        state.root = state.logArea = state.inspector = state.inspectorText = state.statusBar = state.style = null;
        clear();
    }

    return Object.freeze({
        log, info, warn, error, copy, clear, toggleView,
        inspect, inspectElement, watchElement, stopInspection,
        getInspectionReport, copyInspection, destroy
    });
}

})(typeof GM_info !== "undefined" ? GM_info : (typeof GM !== "undefined" && GM.info ? GM.info : null));
