// content/widget.js — J-Dock floating widget
(function () {
    "use strict";

    if (window.__J_DOCK_LOADED__) return;
    window.__J_DOCK_LOADED__ = true;

    // ─── State ──────────────────────────────────────────────────────────────

    let cfg = null; // full storage data
    let widgetEl = null;

    // ─── Boot ────────────────────────────────────────────────────────────────

    let _lucide = null; // lucide loaded in isolated world context

    async function loadLucide() {
        if (_lucide) return;

        const src = chrome.runtime.getURL("icons/lucide-icons.json");

        try {
            const res = await fetch(src);
            const icons = await res.json();
            if (icons && typeof icons === "object") {
                _lucide = icons;
                if (widgetEl) renderTab(false);
            }
        } catch (e) {
            console.warn("[J-Dock] Lucide load failed:", e);
        }
    }

    async function init() {
        // Bail out before touching storage at all if we're not the top frame —
        // avoids a wasted runtime message from every single iframe on the page.
        if (window.top !== window.self) {
            return;
        }
        cfg = await getStorage();

        // Auto-Fill Rules are independent of the widget's allowed-domain gate
        // below — cfg.widget.allowedDomains only controls whether the floating
        // widget itself is shown, not whether a rule's own urlPattern matches.
        runAutofillRules(cfg.autofill);

        if (!cfg.widget.enabled || !isAllowedDomain(cfg.widget.allowedDomains)) {
            // FIX #13: cfg must NOT stay populated on disallowed domains — the global
            // keydown listener below only checks `if (!cfg) return;`, so leaving cfg set
            // here let hotkeys (and the Jira context they insert) fire on ANY website.
            cfg = null;
            return;
        }
        // Завжди відкривати першу табу (Prompts) — і при завантаженні сторінки,
        // і після розгортання (expand() скидає окремо)
        cfg.widget.activeTab = 0;
        await loadLucide();
        createWidget();
        applyTheme();
        applyContextButtonTheme();
        applyOpacity();
        applyWidgetSize();
        updateLockedState();
        renderTab(false);
        setPosition();
        setupDrag();
        setupCollapse();
        setupMessageListener();
    }

    init();

    // ─── Storage ─────────────────────────────────────────────────────────────

    // FIX #1: handle chrome.runtime.lastError to silence MV3 "service worker
    // waking up" errors and prevent unchecked-error crashes in the console.
    async function getStorage() {
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: "GET_ALL_STORAGE" }, (data) => {
                // Must read lastError to suppress "Unchecked runtime.lastError" warnings
                void chrome.runtime.lastError;
                resolve(
                    data || {
                        templates: [],
                        redirects: [],
                        variables: {},
                        widget: {},
                        context: null,
                        autofill: [],
                    }
                );
            });
        });
    }

    // ─── Domain check ────────────────────────────────────────────────────────

    function isAllowedDomain(domainsStr) {
        if (!domainsStr) return false;
        const hostname = location.hostname;
        return domainsStr
            .split(",")
            .map((d) => d.trim())
            .some((pattern) => {
                try {
                    const rx = new RegExp("^" + pattern.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$");
                    return rx.test(hostname);
                } catch {
                    return false;
                }
            });
    }

    // ─── Auto-Fill Rules ────────────────────────────────────────────────────
    // Silently fills a specific field with a fixed value when the page URL
    // matches a saved rule. Runs once per rule per page load — no toast, no
    // on-page indicator (intentionally none, per design decision).

    // Mirrors storage-schema.js's urlPatternMatches() — content scripts can't
    // import that ES module, so this is kept as a separate copy. Matched
    // against the *full* URL (not just hostname), so "*\/login" or
    // "https://*.my-staging-app.com/login" both work.
    function matchesUrlPattern(pattern, url) {
        if (!pattern || !url) return false;
        try {
            const rx = new RegExp("^" + pattern.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$");
            return rx.test(url);
        } catch {
            return false;
        }
    }

    // Client portals are typically SPAs — the target field often isn't in the
    // DOM yet at document_idle. Check immediately, then watch for it via
    // MutationObserver (with a timeout so a rule that never matches doesn't
    // leave an observer running forever).
    function waitForElement(selector, timeoutMs = 8000) {
        return new Promise((resolve) => {
            const existing = document.querySelector(selector);
            if (existing) {
                resolve(existing);
                return;
            }
            const obs = new MutationObserver(() => {
                const el = document.querySelector(selector);
                if (el) {
                    obs.disconnect();
                    resolve(el);
                }
            });
            obs.observe(document.documentElement, { childList: true, subtree: true });
            setTimeout(() => {
                obs.disconnect();
                resolve(document.querySelector(selector)); // last-chance check
            }, timeoutMs);
        });
    }

    // Writes through the framework-tracked native value setter, not a plain
    // el.value= assignment — React (and similar libraries) install their own
    // setter on the instance and silently ignore/overwrite a direct write,
    // so the field would look filled but submit empty.
    function setNativeValue(el, value) {
        const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) {
            setter.call(el, value);
        } else {
            el.value = value;
        }
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    // Rule ids already applied on this page load — guards against re-firing
    // on every subsequent MutationObserver-observed DOM change (our own fill
    // triggers a mutation too, and SPAs re-render often).
    const _autofillDone = new Set();

    async function runAutofillRules(rules) {
        if (!Array.isArray(rules) || rules.length === 0) return;
        const url = location.href;
        for (const rule of rules) {
            if (!rule.enabled) continue;
            if (_autofillDone.has(rule.id)) continue;
            if (!matchesUrlPattern(rule.urlPattern, url)) continue;

            const el = await waitForElement(rule.selector);
            if (!el) {
                console.warn("[J-Dock] Auto-fill: selector not found:", rule.selector);
                continue;
            }
            _autofillDone.add(rule.id);
            setNativeValue(el, rule.value ?? "");
        }
    }

    // ─── Create widget DOM ───────────────────────────────────────────────────

    function createWidget() {
        widgetEl = document.createElement("div");
        widgetEl.id = "qa-pm-widget";

        const isH = cfg.widget.orientation === "horizontal";

        widgetEl.innerHTML = `
      <div class="qa-pm-shell ${isH ? "horizontal" : ""}">
        <div class="qa-pm-context ${isH ? "horizontal" : ""}" id="qa-pm-ctx">
          <div class="qa-pm-context-info" style="width:100%">
            <div class="qa-pm-context-head" style="display:flex;align-items:center;justify-content:space-between;gap:2px">
              <div class="qa-pm-context-key" id="qa-pm-ctx-key"></div>
            </div>
            <div class="qa-pm-context-title" id="qa-pm-ctx-title"></div>
            <button class="qa-pm-context-clear" id="qa-pm-ctx-clear" title="Clear context">✕</button>
            <button class="qa-pm-ctx-action" id="qa-pm-ctx-action"></button>
          </div>
        </div>
        ${
            isH
                ? `<div class="qa-pm-main">
               <div class="qa-pm-buttons-wrap">
                 <div class="qa-pm-buttons" id="qa-pm-buttons"></div>
                 <div class="qa-pm-page-indicator horizontal" id="qa-pm-page-ind"></div>
               </div>
               <div class="qa-pm-tabnav horizontal" id="qa-pm-tabnav"></div>
             </div>`
                : `<div class="qa-pm-tabnav" id="qa-pm-tabnav"></div>
             <div class="qa-pm-buttons-wrap">
               <div class="qa-pm-buttons" id="qa-pm-buttons"></div>
               <div class="qa-pm-page-indicator vertical" id="qa-pm-page-ind"></div>
             </div>`
        }
      </div>`;

        document.body.appendChild(widgetEl);
        setupContextMenu();

        // Context clear
        document.getElementById("qa-pm-ctx-clear").addEventListener("click", async () => {
            await chrome.runtime.sendMessage({ type: "CLEAR_CONTEXT" });
            void chrome.runtime.lastError;
            updateContextDisplay(null);
        });

        // Context action button (Get Context / No Context)
        document.getElementById("qa-pm-ctx-action").addEventListener("click", async () => {
            if (!isJiraPage()) return;
            const ctx = captureJiraContext();
            if (!ctx.key) return;
            const resp = await chrome.runtime.sendMessage({ type: "SAVE_CONTEXT", context: ctx });
            void chrome.runtime.lastError;
            // FIX context-transfer: always update local cfg.context after save,
            // so subsequent prompt clicks use the freshly captured context
            if (resp?.context) {
                cfg.context = resp.context;
                updateContextDisplay(resp.context);
                // Check which builtin vars came back empty — selectors may be broken
                // after a Jira layout update. Toast warning will be shown here once
                // showToast() is added to widget.js as part of the Quick Copy feature.
                const missing = [];
                if (!ctx.title) missing.push("jira_title");
                if (!ctx.desc)  missing.push("jira_desc");
                if (!ctx.ac)    missing.push("jira_ac");
                // TODO(feature-3): showToast(`⚠ Not found: ${missing.join(", ")}`) when missing.length > 0
            }
            // Work with buffer: auto-copy context to clipboard after Get Context
            if (cfg.widget.workWithBuffer && resp?.context) {
                const c = resp.context;
                const parts = [];
                if (c.key)   parts.push(c.key);
                if (c.title) parts.push(c.title);
                if (c.desc)  parts.push(c.desc);
                if (c.ac)    parts.push(c.ac);
                try {
                    await navigator.clipboard.writeText(parts.join("\n\n"));
                } catch (_) {}
            }
        });

        // Scroll wheel: Shift = switch Prompts/Links tab (debounced).
        // Normal scroll is forwarded to the buttons list for smooth native scrolling.
        // FIX scroll: use larger multiplier and remove scroll-behavior:smooth so fast
        // wheel events don't get swallowed/queued by CSS smooth-scroll animation.
        let wheelTabLocked = false;
        widgetEl.addEventListener("wheel", (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) {
                if (wheelTabLocked) return;
                wheelTabLocked = true;
                // FIX (Mac Shift+scroll): on macOS the OS/browser converts a
                // Shift+wheel (or Shift+trackpad) gesture into a horizontal scroll,
                // so e.deltaY arrives as 0 and the real magnitude is in e.deltaX.
                // On Windows deltaY stays populated as before, so this only changes
                // behavior on Mac — Windows keeps using deltaY exactly as before.
                const rawDelta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
                const delta = rawDelta > 0 ? 1 : -1;
                switchTab(delta);
                setTimeout(() => { wheelTabLocked = false; }, 260);
                return;
            }
            const btnsEl = document.getElementById("qa-pm-buttons");
            if (!btnsEl) return;
            const isH = cfg.widget.orientation === "horizontal";
            // Use a multiplier for fast/trackpad scrolling; scrollBy is instant (no CSS smooth)
            const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
            if (isH) {
                btnsEl.scrollLeft += delta;
            } else {
                btnsEl.scrollTop += delta;
            }
        }, { passive: false });

        // Init tab indicators
        renderTabNav();

        // Init context display
        updateContextDisplay(cfg.context);
    }

    // ─── Theme & Opacity ─────────────────────────────────────────────────────

    // KEEP IN SYNC with THEMES in background/storage-schema.js (text + widgetColor
    // per theme). This content script can't import that ES module directly, so the
    // values are duplicated here on purpose — any change to a theme's text/widgetColor
    // in storage-schema.js must be mirrored here too, or the widget and the options
    // page will silently disagree on what a theme looks like.
    const THEMES = {
        dark: { text: "#ffffff", widgetColor: "#1F1F21" },
        light: { text: "#1a1a2e", widgetColor: "#FFFFFF" },
        purple: { text: "#ffffff", widgetColor: "#3C3489" },
        red: { text: "#ffffff", widgetColor: "#5A1E1E" },
        green: { text: "#ffffff", widgetColor: "#1E4628" },
    };

    function updateLockedState() {
        const locked = !!cfg.widget.locked;
        widgetEl.classList.toggle("locked-pos", locked);
    }

    function applyTheme() {
        const w = cfg.widget;
        const theme = THEMES[w.theme] || THEMES.dark;
        const shell = widgetEl.querySelector(".qa-pm-shell");

        // Widget Color — solid background (no blur/transparency)
        const widgetColor = w.widgetColor || theme.widgetColor;
        shell.style.background = widgetColor;
        shell.style.color = theme.text;
        widgetEl.style.setProperty("--qa-pm-widget-bg", widgetColor);

        // Widget Global Border Color
        widgetEl.style.setProperty("--qa-pm-shell-border", w.borderColor || widgetColor);

        const textHex = theme.text.startsWith('#') ? theme.text : '#ffffff';
        widgetEl.style.setProperty("--qa-pm-scroll-color", hexToRgba(textHex, 0.35));
        widgetEl.style.setProperty("--qa-pm-ctx-title-color", w.contextTitleColor || textHex);
        widgetEl.style.setProperty("--qa-pm-clear-btn-color", textHex);
        widgetEl.style.setProperty("--qa-pm-tab-active", w.activeTabColor || "#7F77DD");
        widgetEl.style.setProperty("--qa-pm-tab-inactive", w.inactiveTabColor || "#888888");
        widgetEl.style.setProperty("--qa-pm-btn-hover-border", hexToRgba(w.buttonHoverColor || "#7F77DD", 0.5));
        // Button title + Lucide icon color — explicit, overrides shell color inherit
        const btnTitleColor = w.buttonTitleColor || textHex;
        widgetEl.style.setProperty("--qa-pm-btn-title-color", btnTitleColor);
        // Lucide icon color — separate from button title
        widgetEl.style.setProperty("--qa-pm-lucide-color", w.lucideIconColor || textHex);
    }

    function applyContextButtonTheme() {
        const bg = cfg.widget.contextButtonBg || "#8a8a8a";
        // Get Context Title Accent Color — also drives the Get Context button text
        const text = cfg.widget.accentColor || "#ffffff";
        widgetEl.style.setProperty("--qa-pm-ctx-btn-bg", hexToRgba(bg, 0.2));
        widgetEl.style.setProperty("--qa-pm-ctx-btn-bg-hover", hexToRgba(bg, 0.32));
        widgetEl.style.setProperty("--qa-pm-ctx-btn-border", hexToRgba(bg, 0.55));
        widgetEl.style.setProperty("--qa-pm-ctx-btn-text", text);
    }

    function applyOpacity() {
        const op = (cfg.widget.opacity ?? 100) / 100;
        widgetEl.style.opacity = op;
    }

    function applyWidgetSize() {
        const w = cfg.widget;
        widgetEl.style.setProperty("--qa-pm-shell-width", (w.shellWidth ?? 55) + "px");
        widgetEl.style.setProperty("--qa-pm-shell-height", (w.shellHeight ?? 73) + "px");
        widgetEl.style.setProperty("--qa-pm-tab-thickness", (w.tabIndicatorThickness ?? 2) + "px");
    }

    // ─── Context display ─────────────────────────────────────────────────────

    function updateContextDisplay(ctx) {
        // FIX context-transfer: sync cfg.context so prompts always use latest data
        cfg.context = ctx;
        const keyEl = document.getElementById("qa-pm-ctx-key");
        const titleEl = document.getElementById("qa-pm-ctx-title");
        const ctxEl = document.getElementById("qa-pm-ctx");
        const clearBtn = document.getElementById("qa-pm-ctx-clear");
        const actionBtn = document.getElementById("qa-pm-ctx-action");
        if (!keyEl) return;

        if (ctx?.key) {
            ctxEl?.classList.remove("action-visible");
            // Context loaded — show key + title, clear only on hover
            const accent = cfg.widget.accentColor || "#7F77DD";
            keyEl.textContent = ctx.key;
            keyEl.style.color = accent;
            keyEl.style.fontSize = "8px";
            keyEl.style.textAlign = "center";
            titleEl.textContent = ctx.title || "";
            titleEl.title = ctx.title || "";
            titleEl.style.textAlign = "center";
            // clearBtn visibility handled by CSS hover
            if (actionBtn) {
                actionBtn.style.display = "none";
            }
        } else {
            ctxEl?.classList.add("action-visible");
            // No context — hide key/title, show action button
            keyEl.textContent = "";
            keyEl.style.color = "";
            titleEl.textContent = "";
            // clearBtn visibility handled by CSS hover
            if (actionBtn) {
                actionBtn.style.display = "";
                if (isJiraPage()) {
                    actionBtn.textContent = "Get Context";
                    actionBtn.className = "qa-pm-ctx-action get-context";
                } else {
                    actionBtn.textContent = "No Context";
                    actionBtn.className = "qa-pm-ctx-action no-context";
                }
            }
        }
        renderTab(false);
    }

    // ─── Tab switching ───────────────────────────────────────────────────────

    const TABS = ["prompts", "links"];

    function currentTabIdx() {
        return cfg.widget.activeTab ?? 0;
    }

    function switchTab(dir) {
        const newIdx = Math.max(0, Math.min(TABS.length - 1, currentTabIdx() + dir));
        if (newIdx === currentTabIdx()) return;
        const outClass = dir > 0 ? "qa-pm-slide-out-left" : "qa-pm-slide-out-right";
        const inClass = dir > 0 ? "qa-pm-slide-in-left" : "qa-pm-slide-in-right";
        const btns = document.getElementById("qa-pm-buttons");
        btns.classList.add(outClass);
        setTimeout(() => {
            btns.classList.remove(outClass);
            cfg.widget.activeTab = newIdx;
            chrome.storage.local.set({ widget: cfg.widget });
            renderTab(true, inClass);
        }, 180);
    }

    // Renders the two tab indicator dashes in #qa-pm-tabnav
    function renderTabNav() {
        const navEl = document.getElementById("qa-pm-tabnav");
        if (!navEl) return;
        navEl.innerHTML = "";
        TABS.forEach((tab, i) => {
            const dash = document.createElement("div");
            dash.className = "qa-pm-tab-indicator" + (i === currentTabIdx() ? " active" : "");
            // Active/inactive colors come from --qa-pm-tab-active / --qa-pm-tab-inactive (set in applyTheme)
            dash.addEventListener("click", () => {
                if (i !== currentTabIdx()) switchTab(i - currentTabIdx());
            });
            navEl.appendChild(dash);
        });
    }

    // ─── Render tab content ──────────────────────────────────────────────────

    function renderTab(animate, animClass) {
        const tab = TABS[currentTabIdx()];
        const btnsEl = document.getElementById("qa-pm-buttons");
        if (!btnsEl) return;

        const isPrompts = tab === "prompts";
        const style = cfg.widget.buttons_style;
        const promptsPerPage   = cfg.widget.buttons_style?.buttonsPerPage ?? 5;
        const redirectsPerPage = cfg.widget.buttons_style?.buttonsPerPage ?? 5;
        const maxPerPage = Math.max(promptsPerPage, redirectsPerPage);

        // FIX #6: use spread before sort so cfg.templates is never mutated in-place
        const allItems = isPrompts
            ? [...(cfg.templates || [])].filter((t) => t.showInWidget).sort((a, b) => a.order - b.order)
            : [...(cfg.redirects || [])].filter((r) => r.showInWidget).sort((a, b) => a.order - b.order);

        // Fixed visible-area size (based on buttonsPerPage) — content scrolls inside it
        const BTN_H = 55;
        const BTN_W = 55;
        const GAP = 0;
        const isHorizontal = cfg.widget.orientation === "horizontal";

        // Render buttons
        btnsEl.innerHTML = "";
        const isCircle = style?.shape === "circle";
        btnsEl.classList.toggle("circle-mode", isCircle);

        // FIX scroll: remove scroll-behavior:smooth so wheel events scroll instantly
        // instead of being queued/swallowed during CSS smooth-scroll animation
        btnsEl.style.scrollBehavior = "auto";

        if (!isHorizontal) {
            const fixedH = maxPerPage * BTN_H + (maxPerPage - 1) * GAP;
            btnsEl.style.height = fixedH + "px";
            btnsEl.style.minHeight = fixedH + "px";
            btnsEl.style.maxHeight = fixedH + "px";
        } else {
            const shell = widgetEl.querySelector(".qa-pm-shell");
            const TAB_NAV_W = 6; // tabnav strip
            const HPAD = 4; // .qa-pm-buttons horizontal padding (1px 2px → 2+2)
            const shellW = maxPerPage * BTN_W + (maxPerPage - 1) * GAP + HPAD + TAB_NAV_W;
            shell.style.width = shellW + "px";
            shell.style.minWidth = shellW + "px";
            shell.style.maxWidth = shellW + "px";
        }

        allItems.forEach((item) => {
            const btn = isPrompts ? makePromptBtn(item, style) : makeRedirectBtn(item, style);
            btnsEl.appendChild(btn);
        });

        if (animate && animClass) {
            btnsEl.classList.add(animClass);
            btnsEl.addEventListener("animationend", () => btnsEl.classList.remove(animClass), { once: true });
        }

        setupScrollIndicator(btnsEl, isHorizontal);
        renderTabNav();
    }

    // ─── Prompt button ───────────────────────────────────────────────────────

    // Hover highlight: minimal — border only, in the button's own accent color
    // (Prompt/Redirector Button Accent Color) at a fixed opacity.
    // ─── Icon renderer ───────────────────────────────────────────────────────

    function renderIcon(iconStr, fallback = "📋") {
        const str = iconStr || fallback;
        if (str.startsWith("lucide:")) {
            const name = str.slice(7);
            const key = name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())
                            .replace(/^([a-z])/, c => c.toUpperCase());
            if (_lucide) {
                const svg = lucideToSvg(key, 15);
                if (svg) return svg;
            }
            // lucide not loaded or icon not found — placeholder
            return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="2" stroke-linecap="round"
                stroke-linejoin="round" style="opacity:0.4">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12" y2="16"/>
            </svg>`;
        }
        return escHtml(str);
    }

    // FIX #4 (XSS): sanitise SVG attribute values before inserting into innerHTML.
    // Lucide icons are from our own bundled JSON, but defence-in-depth is cheap.
    function sanitizeAttrValue(v) {
        return String(v ?? "").replace(/['"<>&]/g, (c) => ({
            "'": "&#39;", '"': "&quot;", "<": "&lt;", ">": "&gt;", "&": "&amp;"
        }[c]));
    }

    function lucideToSvg(key, size = 15) {
        try {
            const iconDef = _lucide[key];
            if (!iconDef) return null;

            // Lucide 0.5xx: iconDef is Array of [tagName, attrsObj]
            if (Array.isArray(iconDef) && iconDef.length > 0) {
                const inner = iconDef.map(([t, a]) => {
                    // FIX #4: sanitize both key and value to prevent attribute injection
                    const aStr = Object.entries(a || {})
                        .filter(([k]) => /^[a-zA-Z][a-zA-Z0-9-]*$/.test(k))
                        .map(([k, v]) => `${k}="${sanitizeAttrValue(v)}"`)
                        .join(" ");
                    return `<${escHtml(t)} ${aStr}/>`;
                }).join("");
                return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"` +
                    ` viewBox="0 0 24 24" fill="none" stroke="currentColor"` +
                    ` stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
            }

            // Fallback: createElement
            if (typeof _lucide.createElement === "function") {
                const el = _lucide.createElement(iconDef);
                if (el && el.tagName && el.tagName.toLowerCase() === "svg") {
                    el.setAttribute("width", size);
                    el.setAttribute("height", size);
                    el.setAttribute("stroke", "currentColor");
                    el.setAttribute("fill", "none");
                    return el.outerHTML;
                }
            }

            return null;
        } catch (_) {
            return null;
        }
    }

    function makePromptBtn(tpl, style) {
        const btn = document.createElement("button");
        const shape = style?.shape || "rounded";
        const size = style?.size || "small";
        btn.className = `qa-pm-btn shape-${shape} size-${size}`;
        btn.innerHTML = `
      <span class="qa-pm-btn-icon">${renderIcon(tpl.icon, "📋")}</span>
      <span class="qa-pm-btn-name">${escHtml(tpl.name)}</span>
      ${tpl.hotkey ? `<span class="qa-pm-btn-hotkey">${escHtml(tpl.hotkey)}</span>` : ""}`;

        // Copy-to-clipboard icon — visible only when workWithBuffer is ON
        const copyBtn = document.createElement("span");
        copyBtn.className = "qa-pm-btn-copy";
        copyBtn.title = "Copy to clipboard";
        copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
        if (cfg.widget.workWithBuffer) copyBtn.classList.add("visible");

        copyBtn.addEventListener("click", async (e) => {
            e.stopPropagation(); // don't trigger prompt insert
            let ctx = cfg.context;
            if (isJiraPage()) ctx = captureJiraContext();
            const prompt = buildPrompt(tpl, ctx, cfg.variables);
            try {
                await navigator.clipboard.writeText(prompt);
                // Feedback: swap to checkmark for 1.5s
                copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"/></svg>`;
                copyBtn.title = "Copied!";
                copyBtn.classList.add("copied");
                setTimeout(() => {
                    copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
                        fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
                    copyBtn.title = "Copy to clipboard";
                    copyBtn.classList.remove("copied");
                }, 1500);
            } catch (_) {}
        });

        btn.appendChild(copyBtn);
        btn.addEventListener("click", () => handlePromptClick(tpl, btn));
        return btn;
    }

    function makeRedirectBtn(redirect, style) {
        const btn = document.createElement("button");
        const shape = style?.shape || "rounded";
        const size = style?.size || "small";
        btn.className = `qa-pm-btn redirect-btn shape-${shape} size-${size}`;

        // FIX #9: validate redirect URL — block javascript: and data: schemes
        const safeUrl = sanitizeRedirectUrl(redirect.url);

        let iconHtml = "";
        if (redirect.icon) {
            iconHtml = `<span class="qa-pm-btn-icon">${renderIcon(redirect.icon, "🔗")}</span>`;
        } else {
            const domain = getDomain(redirect.url);
            // FIX #14: no inline onerror="" here anymore — error fallback is attached
            // below via addEventListener instead. An inline event-handler attribute is
            // subject to the host page's CSP and can silently fail to fire on sites with
            // a strict script-src, leaving a broken image with no fallback icon.
            iconHtml = `<img class="qa-pm-favicon qa-pm-btn-icon"
        src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32"
        alt="" />`;
        }

        btn.innerHTML = `
      ${iconHtml}
      <span class="qa-pm-btn-name">${escHtml(redirect.title)}</span>`;

        // FIX #14: CSP-safe favicon fallback (same visual result as the old inline onerror)
        const faviconImg = btn.querySelector(".qa-pm-favicon");
        if (faviconImg) {
            faviconImg.addEventListener(
                "error",
                () => { faviconImg.outerHTML = '<span class="qa-pm-btn-icon">🔗</span>'; },
                { once: true }
            );
        }

        btn.addEventListener("click", () => {
            if (!safeUrl) return; // blocked unsafe URL
            chrome.runtime.sendMessage({ type: "OPEN_URL", url: safeUrl });
            void chrome.runtime.lastError;
        });
        return btn;
    }

    // FIX #9: only allow http/https URLs for redirects
    function sanitizeRedirectUrl(url) {
        if (!url) return "";
        try {
            const u = new URL(url.startsWith("http") ? url : "https://" + url);
            if (u.protocol === "http:" || u.protocol === "https:") return u.href;
        } catch (_) {}
        return "";
    }

    // ─── Scroll indicator ────────────────────────────────────────────────────

    // Proportional scrollbar thumb, driven by the buttons list's native scroll
    // position. Hidden entirely if everything fits (no overflow).
    function setupScrollIndicator(btnsEl, isHorizontal) {
        const indEl = document.getElementById("qa-pm-page-ind");
        if (!indEl) return;

        function update() {
            const scrollSize = isHorizontal ? btnsEl.scrollWidth : btnsEl.scrollHeight;
            const clientSize = isHorizontal ? btnsEl.clientWidth : btnsEl.clientHeight;

            if (scrollSize <= clientSize + 1) {
                indEl.style.display = "none";
                return;
            }

            indEl.style.display = "";
            const thumbRatio = clientSize / scrollSize;
            const maxScroll = scrollSize - clientSize;
            const scrollPos = isHorizontal ? btnsEl.scrollLeft : btnsEl.scrollTop;
            const offsetRatio = maxScroll > 0 ? scrollPos / maxScroll : 0;

            if (isHorizontal) {
                const thumbW = Math.max(12, clientSize * thumbRatio);
                const thumbLeft = (clientSize - thumbW) * offsetRatio;
                indEl.style.setProperty("--qa-pm-pi-left", thumbLeft + "px");
                indEl.style.setProperty("--qa-pm-pi-w", thumbW + "px");
            } else {
                const thumbH = Math.max(12, clientSize * thumbRatio);
                const thumbTop = (clientSize - thumbH) * offsetRatio;
                indEl.style.setProperty("--qa-pm-pi-top", thumbTop + "px");
                indEl.style.setProperty("--qa-pm-pi-h", thumbH + "px");
            }
        }

        // Avoid stacking listeners across re-renders
        if (btnsEl._qaScrollHandler) {
            btnsEl.removeEventListener("scroll", btnsEl._qaScrollHandler);
        }
        btnsEl._qaScrollHandler = update;
        btnsEl.addEventListener("scroll", update, { passive: true });

        requestAnimationFrame(update);
    }

    // ─── Handle prompt button click ──────────────────────────────────────────

    function animateInserted(btn) {
        const nameEl = btn.querySelector(".qa-pm-btn-name");
        if (!nameEl) return;
        const origName = nameEl.textContent;
        btn.classList.add("state-inserted");
        nameEl.textContent = "✓ Inserted";
        setTimeout(() => {
            btn.classList.remove("state-inserted");
            nameEl.textContent = origName;
        }, 1000);
    }

    async function handlePromptClick(tpl, btn) {
        let ctx = cfg.context;

        // If on Jira — capture fresh page data for variable substitution,
        // but do NOT save or update the stored context (that's Get Context button only)
        if (isJiraPage()) {
            ctx = captureJiraContext();
        }

        // Always insert into last focused field
        const prompt = buildPrompt(tpl, ctx, cfg.variables);
        const inserted = await insertText(prompt);
        if (inserted && btn) animateInserted(btn);
    }

    // ─── Jira detection & parsing ────────────────────────────────────────────

    function isJiraPage() {
        return location.hostname.includes("atlassian.net") && location.pathname.includes("/browse/");
    }

    function captureJiraContext() {
        const url = location.href;
        const keyMatch = url.match(/\/browse\/([A-Z][A-Z0-9]+-\d+)/i);
        const key = keyMatch ? keyMatch[1].toUpperCase() : "";

        const builtinVars = cfg.variables?.builtin || [];
        // FIX #10: use same fallback selector as DEFAULT_VARIABLES (no .ProseMirror suffix)
        // to keep captureJiraContext consistent whether or not builtin vars are present
        // FIX #14: titleSelector now also comes from cfg.variables.builtin, same as
        // desc/ac below — previously title used its own hardcoded selector list here,
        // so editing {{jira_title}}'s selector on the Variables tab silently had no
        // effect on what Get Context actually captured.
        const titleSelector =
            builtinVars.find((v) => v.name === "jira_title")?.selector ||
            'h1[data-testid="issue-title"], h1[data-testid="issue.views.issue-base.foundation.summary.heading"], #summary-val';
        const descSelector =
            builtinVars.find((v) => v.name === "jira_desc")?.selector ||
            '[data-testid="issue.views.field.rich-text.description"], #description-val';
        const acSelector =
            builtinVars.find((v) => v.name === "jira_ac")?.selector ||
            '[data-testid*="AcceptanceCriteria"] .ProseMirror';

        const titleEl = document.querySelector(titleSelector);
        const descEl  = document.querySelector(descSelector);
        const acEl    = document.querySelector(acSelector);
        const title   = titleEl?.innerText?.trim() ?? "";

        // Scrape all custom dynamic variables from current page
        const customVars = {};
        (cfg.variables?.custom_dynamic || []).forEach((v) => {
            const el = document.querySelector(v.selector);
            let val = el?.innerText?.trim() || "";
            if (val && v.regex) {
                try {
                    const match = val.match(new RegExp(v.regex));
                    val = match ? (match[1] ?? match[0]) : "";
                } catch (_) { val = ""; }
            }
            customVars[v.name] = val;
        });

        return {
            url,
            key,
            title,
            desc:       descEl?.innerText?.trim() ?? "",
            ac:         acEl?.innerText?.trim()   ?? "",
            customVars, // saved alongside jira context
        };
    }

    // ─── Build prompt ────────────────────────────────────────────────────────

    function buildPrompt(tpl, ctx, variables) {
        let text = tpl.prompt || "";

        // Jira dynamic vars
        text = text.replaceAll("{{jira_url}}", ctx?.url || "{{jira_url}}");
        text = text.replaceAll("{{jira_title}}", ctx?.key && ctx?.title ? `${ctx.key} ${ctx.title}` : "{{jira_title}}");
        text = text.replaceAll("{{jira_desc}}", ctx?.desc || "{{jira_desc}}");
        text = text.replaceAll("{{jira_ac}}", ctx?.ac || "{{jira_ac}}");

        // Custom dynamic vars — use saved context first, fallback to live scrape
        (variables?.custom_dynamic || []).forEach((v) => {
            // Priority 1: saved in context (from Get Context button)
            if (ctx?.customVars && ctx.customVars[v.name] !== undefined) {
                const val = ctx.customVars[v.name];
                text = text.replaceAll(`{{${v.name}}}`, val || `{{${v.name}}}`);
                return;
            }
            // Priority 2: live scrape from current page
            const el = document.querySelector(v.selector);
            let val = el?.innerText?.trim() || "";
            if (val && v.regex) {
                try {
                    const match = val.match(new RegExp(v.regex));
                    val = match ? (match[1] ?? match[0]) : "";
                } catch (_) { val = ""; }
            }
            text = text.replaceAll(`{{${v.name}}}`, val || `{{${v.name}}}`);
        });

        // Static vars
        (variables?.static || []).forEach((v) => {
            if (v.value) text = text.replaceAll(`{{${v.name}}}`, v.value);
        });

        return text;
    }

    function hasJiraVars(prompt) {
        return /\{\{jira_/.test(prompt);
    }

    // ─── Insert text ─────────────────────────────────────────────────────────

    function getDeepActiveElement(root = document) {
        let cur = root.activeElement;
        while (cur?.shadowRoot?.activeElement) cur = cur.shadowRoot.activeElement;
        return cur;
    }

    function isPlainTextControl(el) {
        const tag = el?.tagName?.toLowerCase() || "";
        if (tag === "textarea") return true;
        return (
            tag === "input" &&
            !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i.test(el.type || "")
        );
    }

    function findNestedEditable(el) {
        return el?.querySelector?.(
            [
                "textarea",
                'input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"]',
                '[contenteditable="true"]',
                '[contenteditable="plaintext-only"]',
                ".ProseMirror",
                ".ql-editor",
                ".docs-texteventtarget-iframe",
            ].join(",")
        );
    }

    function getEditableElement(el) {
        let cur = el;
        if (cur?.shadowRoot?.activeElement) cur = cur.shadowRoot.activeElement;
        if (!cur || cur === document.body || cur === document.documentElement) return null;

        const tag = cur.tagName?.toLowerCase() || "";
        if (isPlainTextControl(cur)) return cur;
        if (cur.isContentEditable) return cur;
        if (tag === "iframe" && cur.classList.contains("docs-texteventtarget-iframe")) return cur;

        const nested = findNestedEditable(cur);
        if (nested) return nested;

        const wrapper = cur.closest?.(
            '[contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], .ProseMirror, .ql-editor'
        );
        return findNestedEditable(wrapper) || wrapper || null;
    }

    function getGoogleDocsEventTarget() {
        const iframe = document.querySelector(".docs-texteventtarget-iframe");
        if (iframe) return iframe;

        const textarea = document.querySelector(
            'textarea.docs-texteventtarget, textarea[aria-label="Document content"]'
        );
        if (textarea) return textarea;

        return null;
    }

    function getBestEditableCandidate() {
        const selectors = [
            "textarea:focus",
            "input:focus",
            '[contenteditable="true"]:focus',
            '[contenteditable="plaintext-only"]:focus',
            '[role="textbox"]:focus',
            ".ProseMirror-focused",
            ".ProseMirror",
            ".ql-editor",
            '[contenteditable="true"]',
            '[contenteditable="plaintext-only"]',
            '[role="textbox"]',
            "textarea",
            'input:not([type]), input[type="text"], input[type="search"]',
        ];

        for (const selector of selectors) {
            const nodes = [...document.querySelectorAll(selector)];
            const visible = nodes.find((el) => {
                if (widgetEl?.contains(el)) return false;
                const rect = el.getBoundingClientRect?.();
                return !rect || rect.width > 0 || rect.height > 0 || selector.includes("docs-texteventtarget");
            });
            const editable = getEditableElement(visible);
            if (editable) return editable;
        }

        return getGoogleDocsEventTarget();
    }

    function getInsertTarget() {
        return (
            getEditableElement(lastFocusedEl) ||
            getEditableElement(getDeepActiveElement()) ||
            getBestEditableCandidate()
        );
    }

    function dispatchTextInputEvents(el, text) {
        try {
            const beforeInput = new InputEvent("beforeinput", {
                bubbles: true,
                cancelable: true,
                inputType: "insertText",
                data: text,
            });
            el.dispatchEvent(beforeInput);
        } catch (_) {}

        try {
            el.dispatchEvent(
                new InputEvent("input", {
                    bubbles: true,
                    inputType: "insertText",
                    data: text,
                })
            );
        } catch (_) {
            el.dispatchEvent(new Event("input", { bubbles: true }));
        }
    }

    function dispatchPasteLikeEvent(el, plainText, htmlText = null) {
        try {
            const data = new DataTransfer();
            data.setData("text/plain", plainText);
            if (htmlText) data.setData("text/html", htmlText);
            const evt = new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: data,
            });
            return !el.dispatchEvent(evt);
        } catch (_) {
            return false;
        }
    }

    // ─── Formatting parser ───────────────────────────────────────────────────

    function parseFormatting(text) {
        // Escape HTML to prevent XSS
        const escaped = text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
        // Order matters: __ before _ to avoid partial matches
        return escaped
            .replace(/\*\*(.*?)\*\*/gs, "<strong>$1</strong>")
            .replace(/__(.*?)__/gs,      "<u>$1</u>")
            .replace(/(?<![a-zA-Z0-9])_([^_].+?[^_])_(?![a-zA-Z0-9])/gs, "<em>$1</em>")
            // Preserve line breaks — convert \n to <br> so Jira/ProseMirror renders them
            .replace(/\n/g, "<br>");
    }

    function stripFormatting(text) {
        return text
            .replace(/\*\*(.*?)\*\*/gs, "$1")
            .replace(/__(.*?)__/gs,      "$1")
            .replace(/(?<![a-zA-Z0-9])_([^_].+?[^_])_(?![a-zA-Z0-9])/gs, "$1");
    }

    function hasFormatting(text) {
        // Also treat text with newlines as "formatted" so we use HTML paste path
        // which preserves line breaks via <br> tags
        return /\*\*.*?\*\*|__.*?__|(?<![a-zA-Z0-9])_[^_].*?[^_]_(?![a-zA-Z0-9])/s.test(text)
            || text.includes("\n");
    }

    // Write HTML + plain to clipboard, return true on success
    async function writeHtmlClipboard(htmlText, plainText) {
        try {
            await navigator.clipboard.write([
                new ClipboardItem({
                    "text/html":  new Blob([htmlText],  { type: "text/html" }),
                    "text/plain": new Blob([plainText], { type: "text/plain" }),
                }),
            ]);
            return true;
        } catch (_) {
            return false;
        }
    }

    async function writeClipboardFallback(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (_) {
            return false;
        }
    }

    async function insertText(text) {
        const el = getInsertTarget();
        const plain = stripFormatting(text);
        const formatted = hasFormatting(text);

        // ── Formatted text path ──────────────────────────────────────────────
        // For rich text editors: write HTML to clipboard then paste
        if (formatted && el) {
            const isRich = el.isContentEditable ||
                           el.getAttribute("role") === "textbox" ||
                           el.classList.contains("ProseMirror") ||
                           el.classList.contains("ql-editor");

            if (isRich) {
                try { el.focus?.({ preventScroll: true }); } catch (_) {}

                // Quill editors (e.g. Gemini's prompt box) don't reliably act on
                // our synthetic "paste" event below the way ProseMirror does, and
                // execCommand("paste") is silently blocked without the
                // clipboardRead permission — so Method 2 below "succeeds" while
                // actually leaving the text sitting in the clipboard, unpasted.
                // execCommand("insertText") is confirmed to work correctly there
                // (including turning \n into real line breaks), so try it first,
                // scoped only to .ql-editor — every other rich editor (Jira's
                // ProseMirror etc.) is untouched and keeps using Methods 1–2 below.
                if (el.classList.contains("ql-editor")) {
                    try {
                        if (document.execCommand("insertText", false, plain)) return true;
                    } catch (_) {}
                }

                const html = parseFormatting(text);

                // Method 1: paste event with both text/html and text/plain
                // ProseMirror (Jira) reads text/html from clipboardData directly
                if (dispatchPasteLikeEvent(el, plain, html)) return true;

                // Method 2: write to system clipboard + execCommand paste
                const wrote = await writeHtmlClipboard(html, plain);
                if (wrote) {
                    try {
                        if (document.execCommand("paste")) return true;
                    } catch (_) {}
                    // Clipboard is ready with HTML — user can Ctrl+V
                    return true;
                }
                // fall through to plain text methods
            }
        }

        // ── Plain text path (no formatting or plain text control) ────────────
        if (!el) return writeClipboardFallback(plain);

        try { el.focus?.({ preventScroll: true }); } catch (_) {
            try { el.focus?.(); } catch (_) {}
        }

        // Method 1: execCommand insertText
        try {
            if (document.execCommand("insertText", false, plain)) return true;
        } catch (_) {}

        // Method 2: Google Docs hidden textarea
        if (insertIntoGoogleDocsTarget(el, plain)) return true;

        // Method 3: plain input/textarea via native setter (React/Vue)
        try {
            if (isPlainTextControl(el)) return insertPlainTextInput(el, plain);
        } catch (_) {}

        // Method 4: contenteditable
        try {
            if (el.isContentEditable || el.getAttribute("role") === "textbox") {
                if (dispatchPasteLikeEvent(el, plain)) return true;
                if (insertContentEditableText(el, plain)) return true;
            }
        } catch (_) {}

        // Method 5: clipboard fallback
        return writeClipboardFallback(plain);
    }

    function insertPlainTextInput(el, text) {
        const tag = el.tagName?.toLowerCase() || "";
        if (tag !== "textarea" && tag !== "input") return false;

        const s = el.selectionStart ?? el.value.length;
        const e = el.selectionEnd ?? el.value.length;
        const nextValue = el.value.slice(0, s) + text + el.value.slice(e);

        const proto = Object.getPrototypeOf(el);
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, nextValue);
        else el.value = nextValue;

        const caret = s + text.length;
        el.setSelectionRange?.(caret, caret);
        dispatchTextInputEvents(el, text);
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
    }

    function insertContentEditableText(el, text) {
        const sel = window.getSelection();
        if (!sel?.rangeCount) {
            el.focus?.({ preventScroll: true });
            try {
                const range = document.createRange();
                range.selectNodeContents(el);
                range.collapse(false);
                sel.removeAllRanges();
                sel.addRange(range);
            } catch (_) {
                return false;
            }
        }

        const range = sel.getRangeAt(0);
        if (!el.contains(range.commonAncestorContainer)) return false;

        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
        dispatchTextInputEvents(el, text);
        return true;
    }

    function insertIntoGoogleDocsTarget(el, text) {
        try {
            if (el?.tagName?.toLowerCase() === "iframe") {
                el.focus();
                const doc = el.contentDocument;
                const target = doc?.activeElement || doc?.querySelector("textarea");
                if (target && insertPlainTextInput(target, text)) return true;
            }
        } catch (_) {}

        return false;
    }

    // ─── Position ────────────────────────────────────────────────────────────

    function setPosition() {
        const pos = cfg.widget.position || {};
        const isH = cfg.widget.orientation === "horizontal";
        const shell = widgetEl.querySelector(".qa-pm-shell");
        const w = shell?.offsetWidth || 140;
        const h = shell?.offsetHeight || 300;

        // FIX #7: guard against NaN positions (caused by parseInt on "" or "auto")
        const px = typeof pos.x === "number" && !isNaN(pos.x) ? pos.x : null;
        const py = typeof pos.y === "number" && !isNaN(pos.y) ? pos.y : null;

        if (px != null && py != null) {
            widgetEl.style.left = clamp(px, 0, window.innerWidth - w) + "px";
            widgetEl.style.top = clamp(py, 0, window.innerHeight - h) + "px";
        } else if (isH) {
            // Top center
            widgetEl.style.left = Math.round((window.innerWidth - w) / 2) + "px";
            widgetEl.style.top = "16px";
        } else {
            // Right center
            widgetEl.style.right = "16px";
            widgetEl.style.top = Math.round((window.innerHeight - h) / 2) + "px";
        }
    }

    function clamp(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    // ─── Drag (threshold 5px, any zone) ─────────────────────────────────────

    let dragStartX = 0, dragStartY = 0;
    let dragPending = false;   // mousedown fired, waiting for threshold
    let dragActive  = false;   // threshold crossed, actually dragging
    let dragOffX    = 0, dragOffY = 0;
    function startDragListeners() {
        document.addEventListener("mousemove", onDragMove);
        document.addEventListener("mouseup",   onDragUp);
        window.addEventListener("blur", onDragUp); // window loses focus mid-drag
    }

    function stopDragListeners() {
        document.removeEventListener("mousemove", onDragMove);
        document.removeEventListener("mouseup",   onDragUp);
        window.removeEventListener("blur", onDragUp);
    }

    function onDragMove(e) {
        if (!dragPending && !dragActive) return;

        if (!dragActive) {
            // Check threshold
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            if (Math.sqrt(dx * dx + dy * dy) < 5) return;

            // Cross threshold — start real drag
            dragActive = true;
            const rect = widgetEl.getBoundingClientRect();
            dragOffX = dragStartX - rect.left;
            dragOffY = dragStartY - rect.top;
            widgetEl.style.right      = "";
            widgetEl.style.bottom     = "";
            widgetEl.style.transition = "none";
            widgetEl.style.cursor     = "grabbing";
        }

        if (!cfg.widget.locked) {
            const shell = widgetEl.querySelector(".qa-pm-shell");
            const w = shell?.offsetWidth  || 140;
            const h = shell?.offsetHeight || 300;
            widgetEl.style.left = clamp(e.clientX - dragOffX, 0, window.innerWidth  - w) + "px";
            widgetEl.style.top  = clamp(e.clientY - dragOffY, 0, window.innerHeight - h) + "px";
        }
    }

    async function onDragUp() {
        const wasDragging = dragActive;
        dragPending = false;
        dragActive  = false;
        stopDragListeners();
        widgetEl.style.cursor     = "";
        widgetEl.style.transition = "";

        if (wasDragging && !cfg.widget.locked) {
            // FIX #7: use parseFloat + explicit radix; validate before saving
            const rawLeft = parseFloat(widgetEl.style.left);
            const rawTop  = parseFloat(widgetEl.style.top);
            if (!isNaN(rawLeft) && !isNaN(rawTop)) {
                cfg.widget.position = { x: rawLeft, y: rawTop };
                await chrome.storage.local.set({ widget: cfg.widget });
            }
        }
    }

    function setupDrag() {
        // Widget el — whole surface
        widgetEl.addEventListener("mousedown", onWidgetMouseDown);
    }

    function onWidgetMouseDown(e) {
        // Right click — skip (handled by context menu)
        if (e.button !== 0) return;
        // If locked — don't even start pending drag
        if (cfg.widget.locked) return;
        dragPending  = true;
        dragStartX   = e.clientX;
        dragStartY   = e.clientY;
        startDragListeners();
    }

    // Collapsed btn drag — reuses same pattern
    function setupCollapsedBtnDrag(btn) {
        let cbDragPending = false, cbDragActive = false;
        let cbStartX = 0, cbStartY = 0, cbOffX = 0, cbOffY = 0;

        function cbMove(e) {
            if (!cbDragPending && !cbDragActive) return;
            if (!cbDragActive) {
                const dx = e.clientX - cbStartX;
                const dy = e.clientY - cbStartY;
                if (Math.sqrt(dx * dx + dy * dy) < 5) return;
                cbDragActive = true;
                const rect = btn.getBoundingClientRect();
                cbOffX = cbStartX - rect.left;
                cbOffY = cbStartY - rect.top;
                btn.style.transition = "none";
                btn.style.cursor = "grabbing";
            }
            btn.style.left = clamp(e.clientX - cbOffX, 0, window.innerWidth  - btn.offsetWidth)  + "px";
            btn.style.top  = clamp(e.clientY - cbOffY, 0, window.innerHeight - btn.offsetHeight) + "px";
        }

        function cbUp() {
            const wasDragging = cbDragActive;
            cbDragPending = false;
            cbDragActive  = false;
            document.removeEventListener("mousemove", cbMove);
            document.removeEventListener("mouseup",   cbUp);
            window.removeEventListener("blur", cbUp);
            btn.style.transition = "";
            btn.style.cursor = "";
            if (wasDragging) {
                // FIX #7: parseFloat + NaN guard for collapsed btn position too
                const rawLeft = parseFloat(btn.style.left);
                const rawTop  = parseFloat(btn.style.top);
                if (!isNaN(rawLeft) && !isNaN(rawTop)) {
                    collapsedPos = { x: rawLeft, y: rawTop };
                    cfg.widget.collapsedIconPos = { ...collapsedPos };
                    chrome.storage.local.set({ widget: cfg.widget });
                }
            }
        }

        btn.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            if (cfg.widget.locked) return; // respect lock
            cbDragPending = true;
            cbStartX = e.clientX;
            cbStartY = e.clientY;
            document.addEventListener("mousemove", cbMove);
            document.addEventListener("mouseup",   cbUp);
            window.addEventListener("blur", cbUp);
        });

        // Prevent click after drag
        btn.addEventListener("click", (e) => {
            if (cbDragActive) { e.stopPropagation(); e.preventDefault(); }
        }, true);
    }

    // ─── Viewport resize → clamp widget/collapsed-btn back into view ─────────

    const EDGE_GAP  = 15;  // min gap from left/top edges
    const RIGHT_GAP = 15;  // min gap from right edge
    const BOT_GAP   = 15;  // min gap from bottom edge

    let _resizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(_resizeTimer);
        _resizeTimer = setTimeout(() => {
            if (!cfg) return;

            if (cfg.widget.collapsed) {
                const btn = collapsedBtn;
                if (!btn) return;
                const bw = btn.offsetWidth  || 48;
                const bh = btn.offsetHeight || 48;

                // Sync saved position from style on first call if not yet saved
                if (cfg.widget.collapsedIconPos?.x == null) {
                    cfg.widget.collapsedIconPos = {
                        x: parseFloat(btn.style.left) || 0,
                        y: parseFloat(btn.style.top)  || 0,
                    };
                }

                const saved = cfg.widget.collapsedIconPos;
                // clamp: push inward only if viewport shrunk past the saved position
                // when viewport grows back — saved position is restored naturally
                btn.style.left = Math.round(clamp(saved.x, EDGE_GAP,  window.innerWidth  - bw - RIGHT_GAP)) + "px";
                btn.style.top  = Math.round(clamp(saved.y, EDGE_GAP,  window.innerHeight - bh - BOT_GAP))   + "px";

            } else {
                const shell = widgetEl?.querySelector(".qa-pm-shell");
                const w = shell?.offsetWidth  || 140;
                const h = shell?.offsetHeight || 300;

                // Sync saved position from style if not yet saved (e.g. locked from start)
                if (cfg.widget.position?.x == null) {
                    cfg.widget.position = {
                        x: parseFloat(widgetEl.style.left) || 0,
                        y: parseFloat(widgetEl.style.top)  || 0,
                    };
                }

                const saved = cfg.widget.position;
                widgetEl.style.left = Math.round(clamp(saved.x, EDGE_GAP, window.innerWidth  - w - RIGHT_GAP)) + "px";
                widgetEl.style.top  = Math.round(clamp(saved.y, EDGE_GAP, window.innerHeight - h - BOT_GAP))   + "px";
            }
        }, 80);
    });

    let lastFocusedEl = null;

    document.addEventListener(
        "focusin",
        (e) => {
            // FIX (audit 3.4): skip work on domains where the widget never
            // mounts — cfg is null there (see FIX #13 above). lastFocusedEl
            // is only ever read via getInsertTarget(), which is only reached
            // from hotkey/button handlers that already require cfg to exist,
            // so tracking it is pure wasted cost on disallowed domains.
            if (!cfg) return;
            const el = getEditableElement(e.composedPath?.()[0] || e.target);
            if (el) {
                // Only track elements NOT inside our widget
                if (!widgetEl?.contains(el)) {
                    lastFocusedEl = el;
                }
            }
        },
        true
    );

    // Also catch mousedown — some frameworks don't trigger focusin reliably
    document.addEventListener(
        "mousedown",
        (e) => {
            // FIX (audit 3.4): same early-out as focusin above.
            if (!cfg) return;
            const el = getEditableElement(e.composedPath?.()[0] || e.target);
            if (el) {
                if (!widgetEl?.contains(el)) {
                    lastFocusedEl = el;
                }
            }
        },
        true
    );

    // ─── Context menu ────────────────────────────────────────────────────────

    let ctxMenu = null;

    function closeContextMenu() {
        if (!ctxMenu) return;
        ctxMenu.remove();
        ctxMenu = null;
        document.removeEventListener("mousedown", onCtxOutside, true);
        document.removeEventListener("keydown",   onCtxEscape,  true);
        document.removeEventListener("scroll",    closeContextMenu, true);
    }

    function onCtxOutside(e) {
        if (ctxMenu && !ctxMenu.contains(e.target)) closeContextMenu();
    }

    function onCtxEscape(e) {
        if (e.key === "Escape") { closeContextMenu(); e.stopPropagation(); }
    }

    function buildContextMenu(x, y) {
        closeContextMenu();

        const w = cfg.widget;
        const menu = document.createElement("div");
        menu.className = "qa-pm-ctx-menu";

        // Apply same theme as widget
        const widgetColor = w.widgetColor || "#1F1F21";
        const borderColor = w.borderColor || widgetColor;
        menu.style.setProperty("--qa-pm-widget-bg",    widgetColor);
        menu.style.setProperty("--qa-pm-shell-border", borderColor);
        // text color: derive from theme (reuses the single local THEMES constant
        // above — this used to be a third inline copy of the same data, removed)
        const textColor = (THEMES[w.theme] || THEMES.dark).text;
        menu.style.color = textColor;
        menu.style.setProperty("--qa-pm-ctx-menu-hover", hexToRgba(textColor, 0.08));
        menu.style.setProperty("--qa-pm-ctx-menu-active-color", w.activeTabColor || "#7F77DD");

        // ── Lock / Unlock ──
        const lockItem = document.createElement("div");
        lockItem.className = "qa-pm-ctx-item";
        lockItem.innerHTML = w.locked
            ? `<span class="qa-pm-ctx-icon">🔓</span> Unlock position`
            : `<span class="qa-pm-ctx-icon">🔒</span> Lock position`;
        lockItem.addEventListener("click", async () => {
            cfg.widget.locked = !cfg.widget.locked;
            // When locking — snapshot current visual position so collapse() and
            // expand() restore to where the widget is RIGHT NOW
            if (cfg.widget.locked) {
                if (!cfg.widget.collapsed) {
                    const rect = widgetEl.getBoundingClientRect();
                    const ICON = 48;
                    const isH = cfg.widget.orientation === "horizontal";
                    cfg.widget.position = { x: Math.round(rect.left), y: Math.round(rect.top) };
                    // Also compute and save collapsedIconPos from current rect
                    // so expand() uses the correct anchor point after DevTools/resize
                    cfg.widget.collapsedIconPos = {
                        x: Math.round(isH
                            ? (cfg.widget.collapseAnchor === "end" ? rect.right - ICON : rect.left)
                            : rect.left + rect.width / 2 - ICON / 2),
                        y: Math.round(isH
                            ? rect.top + rect.height / 2 - ICON / 2
                            : (cfg.widget.collapseAnchor === "end" ? rect.bottom - ICON : rect.top)),
                    };
                } else if (collapsedBtn) {
                    cfg.widget.collapsedIconPos = {
                        x: Math.round(parseFloat(collapsedBtn.style.left) || 0),
                        y: Math.round(parseFloat(collapsedBtn.style.top)  || 0),
                    };
                }
            }
            console.log('[J-Dock lock]', {
                locked: cfg.widget.locked,
                position: cfg.widget.position,
                collapsedIconPos: cfg.widget.collapsedIconPos,
            });
            await chrome.storage.local.set({ widget: cfg.widget });
            updateLockedState();
            closeContextMenu();
        });
        menu.appendChild(lockItem);

        // ── Open Settings ──
        const settingsItem = document.createElement("div");
        settingsItem.className = "qa-pm-ctx-item";
        settingsItem.innerHTML = `<span class="qa-pm-ctx-icon">⚙️</span> Settings`;
        settingsItem.addEventListener("click", () => {
            chrome.runtime.sendMessage({ type: "OPEN_OPTIONS" });
            void chrome.runtime.lastError;
            closeContextMenu();
        });
        menu.appendChild(settingsItem);

        document.body.appendChild(menu);
        ctxMenu = menu;

        // Position near cursor, clamp to viewport
        const mw = menu.offsetWidth  || 160;
        const mh = menu.offsetHeight || 80;
        const px = clamp(x, 4, window.innerWidth  - mw - 4);
        const py = clamp(y, 4, window.innerHeight - mh - 4);
        menu.style.left = px + "px";
        menu.style.top  = py + "px";

        // Close listeners
        document.addEventListener("mousedown", onCtxOutside, true);
        document.addEventListener("keydown",   onCtxEscape,  true);
        document.addEventListener("scroll",    closeContextMenu, true);
    }

    function setupContextMenu() {
        widgetEl.addEventListener("contextmenu", (e) => {
            // Don't open during drag
            if (dragActive) return;
            e.preventDefault();
            e.stopPropagation();
            buildContextMenu(e.clientX, e.clientY);
        });
    }

    // ─── Message listener ─────────────────────────────────────────────────────

    function setupMessageListener() {
        // ── Real-time context sync across all tabs ───────────────────────────
        // Fires instantly in every tab when any tab saves context to storage
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== "local") return;
            if (changes.context) {
                const ctx = changes.context.newValue;
                // FIX context-transfer: update cfg.context here so that the next
                // prompt click (even without a page interaction) uses the new context
                cfg.context = ctx?.key ? ctx : null;
                updateContextDisplay(cfg.context);
            }
            if (changes.widget) {
                const newWidget = changes.widget.newValue;
                if (!newWidget) return;
                // Only react to lock/unlock changes from other tabs — avoid re-render loop
                if (newWidget.locked !== cfg.widget.locked) {
                    cfg.widget.locked = newWidget.locked;
                    updateLockedState();
                }
            }
        });

        chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
            switch (msg.type) {
                case "CONTEXT_UPDATED":
                    // FIX context-transfer: also update cfg.context from push message
                    cfg.context = msg.context?.key ? msg.context : null;
                    updateContextDisplay(cfg.context);
                    sendResponse({ success: true });
                    break;

                case "INSERT_TEMPLATE":
                    handleInsert(msg.template, msg.context);
                    sendResponse({ success: true });
                    break;

                case "CAPTURE_AND_INSERT":
                    handleCaptureAndInsert(msg.template);
                    sendResponse({ success: true });
                    break;

                case "SETTINGS_UPDATED":
                    getStorage().then((newCfg) => {
                        const wasCollapsible = cfg.widget.collapsible;
                        cfg = newCfg;
                        applyTheme();
                        applyContextButtonTheme();
                        applyOpacity();
                        applyWidgetSize();
                        updateLockedState();
                        renderTab(false);

                        if (!cfg.widget.collapsible && wasCollapsible) {
                            clearTimeout(collapseTimer);
                                widgetEl.style.display = "";
                            widgetEl.style.animation = "";
                            // FIX #3: remove listeners before adding to prevent duplicates
                            widgetEl.removeEventListener("mouseleave", onWidgetMouseLeave);
                            widgetEl.removeEventListener("mouseenter", onWidgetMouseEnter);
                            cfg.widget.collapsed = false;
                            chrome.storage.local.set({ widget: cfg.widget });
                        } else if (cfg.widget.collapsible && !wasCollapsible) {
                            // Collapsible was turned on — set up listeners
                            // setupCollapse already removes before adding, so safe to call
                            setupCollapse();
                        }
                        // If collapsible state unchanged, just re-apply theme without
                        // touching collapse listeners (avoids duplicate registration)
                    });
                    sendResponse({ success: true });
                    break;

                // Selector diagnostics — invoked from the options page "Check" button
                // (Variables editor). Runs the user's selector on THIS tab's live DOM
                // and reports back what it finds, so the user doesn't have to manually
                // open DevTools to verify a CSS selector still matches the page.
                case "RUN_SELECTOR_CHECK": {
                    try {
                        const el = document.querySelector(msg.selector);
                        if (!el) {
                            sendResponse({ found: false, text: null });
                            break;
                        }
                        let text = el.innerText?.trim() ?? "";
                        if (text && msg.regex) {
                            try {
                                const match = text.match(new RegExp(msg.regex));
                                text = match ? (match[1] ?? match[0]) : "";
                            } catch (_) {
                                // Invalid regex — fall back to full element text
                            }
                        }
                        sendResponse({ found: true, text: text.slice(0, 100) });
                    } catch (_) {
                        // Invalid CSS selector syntax
                        sendResponse({ found: false, text: null, error: "invalid_selector" });
                    }
                    break;
                }
            }
            return true;
        });
    }

    // ─── Collapse / Expand ───────────────────────────────────────────────────

    let collapseTimer = null;
    let collapsedBtn = null;
    // FIX #2: use a Promise-based lock instead of a boolean flag to properly
    // guard against the race condition where collapse() is called twice in parallel.
    let collapseInProgress = false;
    let isExpanding = false; // guard against immediate re-collapse after expand click

    // Which edge of the widget the collapsed icon sits on:
    // "start" = top (vertical) / left (horizontal) — the normal case
    // "end"   = bottom (vertical) / right (horizontal) — used when there wasn't
    //           enough room to expand "forward", so the widget grew the other way.
    // Persisted so re-collapsing puts the icon back exactly where it was instead
    // of jumping to the opposite edge.
    let collapseAnchor = "start";

    // Determine expand direction based on available space around collapsed btn
    function getExpandDirection() {
        const isH = cfg.widget.orientation === "horizontal";
        const ICON = 48;
        const vw   = window.innerWidth;
        const vh   = window.innerHeight;

        // Measure widget size off-screen
        const prevDisplay = widgetEl.style.display;
        widgetEl.style.visibility = "hidden";
        widgetEl.style.display    = "";
        const ww = widgetEl.offsetWidth  || 140;
        const wh = widgetEl.offsetHeight || 300;
        widgetEl.style.display    = prevDisplay;
        widgetEl.style.visibility = "";

        const iconTop    = collapsedPos.y;
        const iconBottom = iconTop  + ICON;
        const iconLeft   = collapsedPos.x;
        const iconRight  = iconLeft + ICON;

        let direction;
        if (!isH) {
            const spaceBelow = vh - iconBottom;
            const spaceAbove = iconTop;
            direction = spaceBelow >= wh ? "down" : (spaceAbove >= wh ? "up" : "down");
        } else {
            const spaceRight = vw - iconRight;
            const spaceLeft  = iconLeft;
            direction = spaceRight >= ww ? "right" : (spaceLeft >= ww ? "left" : "right");
        }

        // "down"/"right" grow forward from the icon's start edge (top/left) — anchor stays "start".
        // "up"/"left" grow backward, so the icon ends up sitting on the widget's end edge (bottom/right).
        const anchor = (direction === "up" || direction === "left") ? "end" : "start";

        return { direction, anchor, ww, wh };
    }

    function getExpandAnim(direction) {
        if (cfg.widget.orientation === "horizontal") {
            return direction === "left"
                ? "qa-pm-expand-from-right 0.22s ease forwards"
                : "qa-pm-expand-from-left  0.22s ease forwards";
        }
        return direction === "up"
            ? "qa-pm-expand-from-bottom 0.22s ease forwards"
            : "qa-pm-expand-from-top    0.22s ease forwards";
    }

    function getShrinkAnim(direction) {
        if (cfg.widget.orientation === "horizontal") {
            return direction === "left"
                ? "qa-pm-shrink-to-right 0.18s ease forwards"
                : "qa-pm-shrink-to-left  0.18s ease forwards";
        }
        return direction === "up"
            ? "qa-pm-shrink-to-bottom 0.18s ease forwards"
            : "qa-pm-shrink-to-top    0.18s ease forwards";
    }

    function createCollapsedBtn() {
        // FIX #2: atomic guard — check AND set before any await
        if (collapsedBtn) return;
        const w = cfg.widget;
        const widgetColor = w.widgetColor || "#1F1F21";

        collapsedBtn = document.createElement("div");
        collapsedBtn.className = "qa-pm-collapsed-btn";
        const ICON = 48;
        // Clamp to current viewport — saved position may be outside if DevTools is open
        const btnX = Math.round(clamp(collapsedPos.x, EDGE_GAP, window.innerWidth  - ICON - RIGHT_GAP));
        const btnY = Math.round(clamp(collapsedPos.y, EDGE_GAP, window.innerHeight - ICON - BOT_GAP));
        collapsedBtn.style.left = btnX + "px";
        collapsedBtn.style.top  = btnY + "px";
        collapsedBtn.style.setProperty("--qa-pm-widget-bg", widgetColor);
        collapsedBtn.style.setProperty("--qa-pm-shell-border", w.borderColor || widgetColor);
        collapsedBtn.style.animation = "qa-pm-collapse-in 0.18s ease";
        collapsedBtn.addEventListener("animationend", () => {
            collapsedBtn.style.animation = "";
        }, { once: true });

        const iconUrl = chrome.runtime.getURL("icons/icon128.png");
        const img = document.createElement("img");
        img.src = iconUrl;
        img.alt = "J-Dock";
        collapsedBtn.appendChild(img);

        collapsedBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            expand();
        });

        document.body.appendChild(collapsedBtn);
        setupCollapsedBtnDrag(collapsedBtn);
    }

    // Stores the position where the collapsed btn should appear
    let collapsedPos = { x: 0, y: 0 };

    function removeCollapsedBtn() {
        if (!collapsedBtn) return;
        collapsedBtn.remove();
        collapsedBtn = null;
    }

    // FIX #2: wrap collapse in a serial lock so parallel calls queue instead of racing
    async function collapse() {
        if (!cfg.widget.collapsible) return;
        if (isExpanding) return;
        // FIX #2: prevent two collapse() calls running in parallel (race condition)
        if (collapseInProgress) return;
        collapseInProgress = true;

        try {
            clearTimeout(collapseTimer);
            // Close context menu if open — widget is about to disappear
            closeContextMenu();
            const rect = widgetEl.getBoundingClientRect();
            const ICON = 48;
            const isH = cfg.widget.orientation === "horizontal";

            if (cfg.widget.locked && cfg.widget.collapsedIconPos?.x != null) {
                // Locked — use saved (user-chosen) positions, never overwrite with
                // viewport-clamped rect values (e.g. when DevTools is open)
                collapsedPos = { ...cfg.widget.collapsedIconPos };
            } else {
                collapsedPos = {
                    x: Math.round(isH
                        ? (collapseAnchor === "end" ? rect.right - ICON : rect.left)
                        : rect.left + rect.width  / 2 - ICON / 2),
                    y: Math.round(isH
                        ? rect.top + rect.height / 2 - ICON / 2
                        : (collapseAnchor === "end" ? rect.bottom - ICON : rect.top)),
                };
                cfg.widget.position = { x: Math.round(rect.left), y: Math.round(rect.top) };
                cfg.widget.collapsedIconPos = { x: collapsedPos.x, y: collapsedPos.y };
            }

            const { direction } = getExpandDirection();

            widgetEl.style.animation = getShrinkAnim(direction);

            // FIX #12: use a proper race between animationend and a timeout fallback
            await new Promise(r => {
                let done = false;
                const finish = () => { if (!done) { done = true; r(); } };
                widgetEl.addEventListener("animationend", finish, { once: true });
                setTimeout(finish, 350);
            });

            if (isExpanding) return;

            widgetEl.style.animation = "";
            widgetEl.style.display = "none";
            createCollapsedBtn();

            widgetEl.removeEventListener("mouseleave", onWidgetMouseLeave);
            widgetEl.removeEventListener("mouseenter", onWidgetMouseEnter);

            cfg.widget.collapsed = true;
            chrome.storage.local.set({ widget: cfg.widget });
        } finally {
            collapseInProgress = false;
        }
    }

    async function expand() {
        isExpanding = true;
        clearTimeout(collapseTimer);

        // Завжди відкривати першу табу (Prompts) при розкритті
        cfg.widget.activeTab = 0;

        removeCollapsedBtn();

        // FIX (audit collapse drift): render tab content BEFORE measuring widget size,
        // so getExpandDirection()'s offsetHeight reflects the real final height with
        // buttons rendered — not an empty/stale widget shell. Previously renderTab ran
        // after getExpandDirection, causing the widget to grow taller after positioning,
        // which made getBoundingClientRect() return a larger rect on the next collapse(),
        // shifting collapsedPos.y downward by the height delta on every cycle.
        renderTab(false);

        // Determine direction and widget size (must come AFTER renderTab so offsetHeight is accurate)
        const { direction, anchor, ww, wh } = getExpandDirection();
        const isH = cfg.widget.orientation === "horizontal";
        const ICON = 48;

        collapseAnchor = anchor;
        cfg.widget.collapseAnchor = anchor;

        // If locked — use the saved (user-chosen) icon position, not the
        // viewport-clamped btn.style which may have shifted due to DevTools/resize
        const expandFrom = (cfg.widget.locked && cfg.widget.collapsedIconPos?.x != null)
            ? cfg.widget.collapsedIconPos
            : collapsedPos;

        // Position widget relative to collapsed icon based on direction.
        // "start" anchor: the icon sits at the widget's start edge (top/left) —
        //   the widget should begin exactly there (covers the icon, no gap, no jump).
        // "end" anchor: the icon sits at the widget's end edge (bottom/right) —
        //   the widget should end exactly at the icon's far edge (covers the icon fully).
        let finalX, finalY;
        if (!isH) {
            // Vertical: horizontally center on icon
            finalX = expandFrom.x + ICON / 2 - ww / 2;
            finalY = anchor === "end"
                ? (expandFrom.y + ICON) - wh   // widget bottom = icon bottom
                : expandFrom.y;                 // widget top    = icon top
        } else {
            // Horizontal: vertically center on icon
            finalY = expandFrom.y + ICON / 2 - wh / 2;
            finalX = anchor === "end"
                ? (expandFrom.x + ICON) - ww    // widget right = icon right
                : expandFrom.x;                  // widget left  = icon left
        }

        // Clamp to viewport
        finalX = Math.round(clamp(finalX, EDGE_GAP, window.innerWidth  - ww - RIGHT_GAP));
        finalY = Math.round(clamp(finalY, EDGE_GAP, window.innerHeight - wh - BOT_GAP));

        widgetEl.style.left = finalX + "px";
        widgetEl.style.top  = finalY + "px";

        widgetEl.style.display = "";
        widgetEl.style.animation = getExpandAnim(direction);

        // FIX #12: same robust finish pattern
        await new Promise(r => {
            let done = false;
            const finish = () => { if (!done) { done = true; r(); } };
            widgetEl.addEventListener("animationend", finish, { once: true });
            setTimeout(finish, 350);
        });

        // FIX: clear animation so "forwards" fill-mode transform doesn't persist on the element
        // and cause getBoundingClientRect() to return shifted values on next collapse()
        widgetEl.style.animation = "";

        // Save new position — if locked, preserve the original saved position
        // so resize handler can restore to it when viewport grows back
        if (!cfg.widget.locked) {
            cfg.widget.position = { x: finalX, y: finalY };
        }
        console.log('[J-Dock expand]', {
            locked: cfg.widget.locked,
            collapsedIconPos: cfg.widget.collapsedIconPos,
            expandFrom,
            finalX, finalY,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
        });
        cfg.widget.collapsed = false;
        chrome.storage.local.set({ widget: cfg.widget });

        widgetEl.removeEventListener("mouseleave", onWidgetMouseLeave);
        widgetEl.removeEventListener("mouseenter", onWidgetMouseEnter);
        widgetEl.addEventListener("mouseleave", onWidgetMouseLeave);
        widgetEl.addEventListener("mouseenter", onWidgetMouseEnter);

        isExpanding = false;
        if (!widgetEl.matches(":hover")) {
            onWidgetMouseLeave();
        }
    }

    function onWidgetMouseLeave() {
        if (isExpanding) return;
        clearTimeout(collapseTimer);
        collapseTimer = setTimeout(() => collapse(), 5000);
    }

    function onWidgetMouseEnter() {
        clearTimeout(collapseTimer);
    }

    function setupCollapse() {
        if (!cfg.widget.collapsible) return;

        collapseAnchor = cfg.widget.collapseAnchor === "end" ? "end" : "start";

        if (cfg.widget.collapsed) {
            const iconPos = cfg.widget.collapsedIconPos || cfg.widget.position || {};
            // FIX #7: guard against NaN in persisted collapsed position
            const ix = typeof iconPos.x === "number" && !isNaN(iconPos.x) ? iconPos.x : 20;
            const iy = typeof iconPos.y === "number" && !isNaN(iconPos.y) ? iconPos.y : 20;
            const ICON = 48;
            // Clamp to current viewport at init — handles page load with DevTools open
            // or any viewport smaller than when position was saved
            collapsedPos = {
                x: Math.round(clamp(ix, EDGE_GAP, window.innerWidth  - ICON - RIGHT_GAP)),
                y: Math.round(clamp(iy, EDGE_GAP, window.innerHeight - ICON - BOT_GAP)),
            };
            widgetEl.style.display = "none";
            createCollapsedBtn();
            return;
        }

        // FIX #3: always remove before adding to prevent duplicate listeners
        widgetEl.removeEventListener("mouseleave", onWidgetMouseLeave);
        widgetEl.removeEventListener("mouseenter", onWidgetMouseEnter);
        widgetEl.addEventListener("mouseleave", onWidgetMouseLeave);
        widgetEl.addEventListener("mouseenter", onWidgetMouseEnter);

        // Auto-start collapse timer on page load — mouse may never enter/leave
        clearTimeout(collapseTimer);
        collapseTimer = setTimeout(() => collapse(), 5000);
    }

    // Collapse immediately when the user switches away from this tab or minimizes
    // the window. On return the widget stays collapsed — user expands intentionally.
    document.addEventListener("visibilitychange", () => {
        if (!cfg?.widget?.collapsible) return;
        if (document.visibilityState === "hidden") {
            clearTimeout(collapseTimer);
            // Only collapse if currently expanded — don't double-call if already collapsed
            if (!cfg.widget.collapsed) {
                collapse();
            }
        }
    });

    document.addEventListener(
        "keydown",
        async (e) => {
            if (!cfg) return;
            // Build hotkey string: Alt+1, Ctrl+Shift+A, etc.
            if (!e.altKey && !e.ctrlKey) return; // only react to modifier combos
            const parts = [];
            if (e.ctrlKey) parts.push("Ctrl");
            if (e.altKey) parts.push("Alt");
            if (e.shiftKey) parts.push("Shift");
            if (e.metaKey) parts.push("Meta");
            if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
            // Use e.code for digit/letter keys — layout-independent (works with UA/RU keyboards)
            const keyName = e.code.startsWith("Digit")
                ? e.code.replace("Digit", "")
                : e.code.startsWith("Key")
                ? e.code.replace("Key", "")
                : e.key.length === 1
                ? e.key.toUpperCase()
                : e.key;
            parts.push(keyName);
            const hotkey = parts.join("+");

            // FIX #6: spread before sort so cfg.templates is not mutated
            const sorted = [...(cfg.templates || [])].sort((a, b) => a.order - b.order);
            const tpl = sorted.find((t) => t.hotkey === hotkey);
            if (!tpl) return;

            e.preventDefault();
            e.stopImmediatePropagation();

            // Always insert into last focused field, regardless of page
            // If on Jira — capture fresh page data for variable substitution,
            // but do NOT save or update the stored context (that's Get Context button only)
            let ctx = cfg.context;
            if (isJiraPage()) {
                ctx = captureJiraContext();
            }
            const prompt = buildPrompt(tpl, ctx, cfg.variables);
            const ok = await insertText(prompt);
            if (!ok) {
                console.warn("[J-Dock] No focused text field for hotkey", hotkey);
            }
        },
        true
    );

    // ─── Helpers from service worker messages ───────────────────────────────

    async function handleInsert(template, context) {
        const prompt = buildPrompt(template, context, cfg.variables);
        await insertText(prompt);
    }

    async function handleCaptureAndInsert(template) {
        const ctx = captureJiraContext();
        const resp = await chrome.runtime.sendMessage({ type: "SAVE_CONTEXT", context: ctx });
        void chrome.runtime.lastError;
        // FIX context-transfer: update cfg.context after capture+save
        if (resp?.context) {
            cfg.context = resp.context;
            updateContextDisplay(resp.context);
        }
        const prompt = buildPrompt(template, resp?.context ?? ctx, cfg.variables);
        await insertText(prompt);
    }

    // ─── Utils ───────────────────────────────────────────────────────────────

    function escHtml(s) {
        return String(s || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    function getDomain(url) {
        try {
            return new URL(url.startsWith("http") ? url : "https://" + url).hostname;
        } catch {
            return "";
        }
    }

    function hexToRgba(hex, alpha) {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }
})();
