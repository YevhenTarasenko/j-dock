// content/widget.js — J-Dock floating widget
(function () {
    "use strict";

    if (window.__J_DOCK_LOADED__) return;
    window.__J_DOCK_LOADED__ = true;

    // ─── State ──────────────────────────────────────────────────────────────

    let cfg = null; // full storage data
    let widgetEl = null;
    let isDragging = false;
    let dragOffX = 0,
        dragOffY = 0;

    // ─── Boot ────────────────────────────────────────────────────────────────

    async function init() {
        cfg = await getStorage();
        if (!isAllowedDomain(cfg.widget.allowedDomains)) return;
        if (window.top !== window.self) {
            return;
        }
        createWidget();
        applyTheme();
        applyContextButtonTheme();
        applyOpacity();
        renderTab(false);
        setPosition();
        setupDrag();
        setupMessageListener();
    }

    init();

    // ─── Storage ─────────────────────────────────────────────────────────────

    async function getStorage() {
        return new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: "GET_ALL_STORAGE" }, (data) => {
                resolve(
                    data || {
                        templates: [],
                        redirects: [],
                        variables: {},
                        widget: {},
                        context: null,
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

    // ─── Create widget DOM ───────────────────────────────────────────────────

    function createWidget() {
        widgetEl = document.createElement("div");
        widgetEl.id = "qa-pm-widget";

        const isH = cfg.widget.orientation === "horizontal";

        widgetEl.innerHTML = `
      <div class="qa-pm-shell ${isH ? "horizontal" : ""}">
        ${isH ? "" : `<div class="qa-pm-widget-bar">
          <div class="qa-pm-drag-handle" title="Drag widget">· · ·</div>
          <button class="qa-pm-lock-btn" id="qa-pm-lock" type="button" title="Lock position"></button>
        </div>`}
        <div class="qa-pm-context ${isH ? "horizontal" : ""}" id="qa-pm-ctx">
          ${
              isH
                  ? '<button class="qa-pm-arrow qa-pm-context-arrow" id="qa-pm-prev" title="Previous tab">◀</button>'
                  : ""
          }
          <div class="qa-pm-context-info" style="width:100%">
            <div class="qa-pm-context-head" style="display:flex;align-items:center;justify-content:space-between;gap:2px">
              <div class="qa-pm-context-key" id="qa-pm-ctx-key"></div>
            </div>
            <div class="qa-pm-context-title" id="qa-pm-ctx-title"></div>
            <button class="qa-pm-context-clear" id="qa-pm-ctx-clear" title="Clear context">✕</button>
            <button class="qa-pm-ctx-action" id="qa-pm-ctx-action"></button>
          </div>
          ${isH ? '<button class="qa-pm-arrow qa-pm-context-arrow" id="qa-pm-next" title="Next tab">▶</button>' : ""}
        </div>
        ${
            isH
                ? `<div class="qa-pm-main" style="display:flex;flex-direction:row">
               <div class="qa-pm-sidebar" id="qa-pm-sidebar">
                 <button class="qa-pm-lock-btn" id="qa-pm-lock" type="button" title="Lock position"></button>
                 <div class="qa-pm-drag-handle" title="Drag widget">·<br>·<br>·</div>
               </div>
               <div class="qa-pm-buttons-wrap">
                 <div class="qa-pm-buttons" id="qa-pm-buttons"></div>
               </div>
               <div class="qa-pm-dots" id="qa-pm-dots"></div>
             </div>`
                : `<div class="qa-pm-tabnav" id="qa-pm-tabnav">
               <button class="qa-pm-arrow" id="qa-pm-prev">◀</button>
               <button class="qa-pm-arrow" id="qa-pm-next">▶</button>
             </div>
             <div class="qa-pm-buttons" id="qa-pm-buttons"></div>
             <div class="qa-pm-dots" id="qa-pm-dots"></div>`
        }
      </div>`;

        document.body.appendChild(widgetEl);
        setupLockToggle();

        // Context clear
        document.getElementById("qa-pm-ctx-clear").addEventListener("click", async () => {
            await chrome.runtime.sendMessage({ type: "CLEAR_CONTEXT" });
            updateContextDisplay(null);
        });

        // Context action button (Get Context / No Context)
        document.getElementById("qa-pm-ctx-action").addEventListener("click", async () => {
            if (!isJiraPage()) return;
            const ctx = captureJiraContext();
            if (!ctx.key) return;
            const resp = await chrome.runtime.sendMessage({ type: "SAVE_CONTEXT", context: ctx });
            if (resp?.context) updateContextDisplay(resp.context);
        });

        // Tab navigation
        document.getElementById("qa-pm-prev").addEventListener("click", () => switchTab(-1));
        document.getElementById("qa-pm-next").addEventListener("click", () => switchTab(+1));

        // Init context display
        updateContextDisplay(cfg.context);
    }

    // ─── Theme & Opacity ─────────────────────────────────────────────────────

    const THEMES = {
        dark: { bg: "rgba(30,30,35,0.88)", text: "#ffffff" },
        light: { bg: "rgba(255,255,255,0.92)", text: "#1a1a2e" },
        purple: { bg: "rgba(60,52,137,0.88)", text: "#ffffff" },
        red: { bg: "rgba(90,30,30,0.88)", text: "#ffffff" },
        green: { bg: "rgba(30,70,40,0.88)", text: "#ffffff" },
    };

    function applyTheme() {
        const w = cfg.widget;
        const theme = THEMES[w.theme] || THEMES.dark;
        const shell = widgetEl.querySelector(".qa-pm-shell");
        shell.style.background = theme.bg;
        shell.style.color = theme.text;
    }

    function applyContextButtonTheme() {
        const bg = cfg.widget.contextButtonBg || "#8a8a8a";
        const text = cfg.widget.contextButtonText || "#ffffff";
        widgetEl.style.setProperty("--qa-pm-ctx-btn-bg", hexToRgba(bg, 0.2));
        widgetEl.style.setProperty("--qa-pm-ctx-btn-bg-hover", hexToRgba(bg, 0.32));
        widgetEl.style.setProperty("--qa-pm-ctx-btn-border", hexToRgba(bg, 0.55));
        widgetEl.style.setProperty("--qa-pm-ctx-btn-text", text);
    }

    function applyOpacity() {
        const op = (cfg.widget.opacity ?? 100) / 100;
        widgetEl.style.opacity = op;
    }

    // ─── Context display ─────────────────────────────────────────────────────

    function updateContextDisplay(ctx) {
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
            keyEl.style.fontSize = "9px";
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
        currentPage = 0;
        const outClass = dir > 0 ? "qa-pm-slide-out-left" : "qa-pm-slide-out-right";
        const inClass = dir > 0 ? "qa-pm-slide-in-left" : "qa-pm-slide-in-right";
        const btns = document.getElementById("qa-pm-buttons");
        btns.classList.add(outClass);
        setTimeout(() => {
            btns.classList.remove(outClass);
            cfg.widget.activeTab = newIdx;
            chrome.storage.local.set({ widget: cfg.widget });
            renderTab(true, inClass);
            updateArrows();
        }, 180);
    }

    function updateArrows() {
        const idx = currentTabIdx();
        document.getElementById("qa-pm-prev")?.classList.toggle("disabled", idx === 0);
        document.getElementById("qa-pm-next")?.classList.toggle("disabled", idx === TABS.length - 1);
    }

    // ─── Render tab content ──────────────────────────────────────────────────

    let currentPage = 0;

    function renderTab(animate, animClass) {
        const tab = TABS[currentTabIdx()];
        const btnsEl = document.getElementById("qa-pm-buttons");
        const dotsEl = document.getElementById("qa-pm-dots");
        if (!btnsEl) return;

        const isPrompts = tab === "prompts";
        const style = isPrompts ? cfg.widget.prompts_style : cfg.widget.redirector_style;
        const perPage = style?.buttonsPerPage ?? 5;
        const promptsPerPage = cfg.widget.prompts_style?.buttonsPerPage ?? 5;
        const redirectsPerPage = cfg.widget.redirector_style?.buttonsPerPage ?? 5;
        const maxPerPage = Math.max(promptsPerPage, redirectsPerPage);
        const allItems = isPrompts
            ? (cfg.templates || []).filter((t) => t.showInWidget).sort((a, b) => a.order - b.order)
            : (cfg.redirects || []).filter((r) => r.showInWidget).sort((a, b) => a.order - b.order);
        const promptsCount = (cfg.templates || []).filter((t) => t.showInWidget).length;
        const redirectsCount = (cfg.redirects || []).filter((r) => r.showInWidget).length;
        const maxPages = Math.max(
            Math.ceil(promptsCount / promptsPerPage),
            Math.ceil(redirectsCount / redirectsPerPage),
            1
        );

        const totalPages = Math.max(1, Math.ceil(allItems.length / perPage));
        if (currentPage >= totalPages) currentPage = 0;

        const pageItems = allItems.slice(currentPage * perPage, (currentPage + 1) * perPage);

        // Render buttons
        btnsEl.innerHTML = "";
        const isCircle = style?.shape === "circle";
        btnsEl.classList.toggle("circle-mode", isCircle);

        // Fixed height based on buttonsPerPage — prevents jumping
        const btnHeightMap = { small: 54, medium: 64, large: 76, circle: 54 };
        const sizeKey = isCircle ? "circle" : style?.size || "medium";
        const btnH = btnHeightMap[sizeKey] || 64;
        const gap = 4;
        const padding = 12; // top + bottom padding of .qa-pm-buttons
        const isHorizontal = cfg.widget.orientation === "horizontal";
        const fixedH = isHorizontal ? 65 : maxPerPage * btnH + (maxPerPage - 1) * gap + padding;
        btnsEl.style.height = fixedH + "px";
        btnsEl.style.minHeight = fixedH + "px";
        btnsEl.style.maxHeight = fixedH + "px";
        btnsEl.style.overflow = "hidden";

        if (isHorizontal) {
            const shell = widgetEl.querySelector(".qa-pm-shell");
            const btnW = 54;
            const sidebarW = 16;
            const horizontalPadding = 12;
            // Use maxPages (across ALL tabs) so width stays stable when switching Prompts ↔ Links
            const railW = maxPages > 1 ? 18 : 0;
            const horizontalW = sidebarW + maxPerPage * btnW + (maxPerPage - 1) * gap + horizontalPadding + railW;
            shell.style.width = horizontalW + "px";
            shell.style.minWidth = horizontalW + "px";
            shell.style.maxWidth = horizontalW + "px";
        }

        pageItems.forEach((item) => {
            const btn = isPrompts ? makePromptBtn(item, style) : makeRedirectBtn(item, style);
            btnsEl.appendChild(btn);
        });

        if (animate && animClass) {
            btnsEl.classList.add(animClass);
            btnsEl.addEventListener("animationend", () => btnsEl.classList.remove(animClass), { once: true });
        }

        // Render dots
        renderDots(dotsEl, totalPages);
        updateArrows();
    }

    // ─── Prompt button ───────────────────────────────────────────────────────

    function makePromptBtn(tpl, style) {
        const btn = document.createElement("button");
        const accent = style?.accentColor || cfg.widget.accentColor || "#7F77DD";
        const shape = style?.shape || "rounded";
        const size = style?.size || "medium";
        const bg = style?.background || "transparent";

        btn.className = `qa-pm-btn shape-${shape} size-${size} bg-${bg}`;

        // Background color override
        if (bg === "accent") {
            btn.style.background = hexToRgba(accent, 0.22);
            btn.style.borderColor = hexToRgba(accent, 0.4);
        }
        if (bg === "custom" && style?.customBg) btn.style.background = style.customBg;

        btn.innerHTML = `
      <span class="qa-pm-btn-icon">${tpl.icon || "📋"}</span>
      <span class="qa-pm-btn-name">${escHtml(tpl.name)}</span>
      ${tpl.hotkey ? `<span class="qa-pm-btn-hotkey">${tpl.hotkey}</span>` : ""}`;

        btn.addEventListener("click", () => handlePromptClick(tpl, btn));
        return btn;
    }

    // ─── Redirect button ─────────────────────────────────────────────────────

    function makeRedirectBtn(redirect, style) {
        const btn = document.createElement("button");
        const shape = style?.shape || "rounded";
        const size = style?.size || "medium";
        const bg = style?.background || "accent";
        const accent = style?.accentColor || "#DC5050";

        btn.className = `qa-pm-btn shape-${shape} size-${size} bg-${bg}`;
        if (bg === "accent") {
            btn.style.background = hexToRgba(accent, 0.22);
            btn.style.borderColor = hexToRgba(accent, 0.4);
        }
        if (bg === "custom" && style?.customBg) btn.style.background = style.customBg;

        // Icon: emoji or favicon
        let iconHtml = "";
        if (redirect.icon) {
            iconHtml = `<span class="qa-pm-btn-icon">${redirect.icon}</span>`;
        } else {
            const domain = getDomain(redirect.url);
            iconHtml = `<img class="qa-pm-favicon qa-pm-btn-icon"
        src="https://www.google.com/s2/favicons?domain=${domain}&sz=32"
        onerror="this.outerHTML='<span class=\\'qa-pm-btn-icon\\'>🔗</span>'"
        alt="" />`;
        }

        btn.innerHTML = `
      ${iconHtml}
      <span class="qa-pm-btn-name">${escHtml(redirect.title)}</span>
      <span class="qa-pm-btn-spacer"></span>`;

        btn.addEventListener("click", () => {
            chrome.runtime.sendMessage({ type: "OPEN_URL", url: redirect.url });
        });
        return btn;
    }

    // ─── Pagination dots ─────────────────────────────────────────────────────

    function renderDots(dotsEl, total) {
        if (!dotsEl) return;
        dotsEl.innerHTML = "";

        const isHorizontal = cfg.widget.orientation === "horizontal";

        if (total <= 1) {
            dotsEl.style.setProperty("display", "none", "important");
            if (!isHorizontal) {
                dotsEl.style.setProperty("display", "", "");
                dotsEl.style.visibility = "hidden";
            }
            return;
        }

        dotsEl.style.removeProperty("display");
        dotsEl.style.setProperty("display", "flex", "important");
        dotsEl.style.visibility = "";

        const visible = 3;
        const startPage = Math.max(0, Math.min(currentPage - 1, total - visible));

        for (let i = startPage; i < Math.min(startPage + visible, total); i++) {
            const dot = document.createElement("div");
            dot.className = "qa-pm-dot" + (i === currentPage ? " active" : "");
            dot.addEventListener("click", () => {
                currentPage = i;
                renderTab(false);
            });
            dotsEl.appendChild(dot);
        }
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

        const titleEl = document.querySelector(
            [
                'h1[data-testid="issue-title"]',
                'h1[data-testid="issue.views.issue-base.foundation.summary.heading"]',
                "#summary-val",
            ].join(",")
        );
        const title = titleEl?.innerText?.trim() ?? "";

        // Use selectors from storage if customized
        const builtinVars = cfg.variables?.builtin || [];
        const descSelector =
            builtinVars.find((v) => v.name === "jira_desc")?.selector ||
            '[data-testid="issue.views.field.rich-text.description"] .ProseMirror, #description-val';
        const acSelector =
            builtinVars.find((v) => v.name === "jira_ac")?.selector ||
            '[data-testid*="AcceptanceCriteria"] .ProseMirror';

        const descEl = document.querySelector(descSelector);
        const acEl = document.querySelector(acSelector);

        return {
            url,
            key,
            title,
            desc: descEl?.innerText?.trim() ?? "",
            ac: acEl?.innerText?.trim() ?? "",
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

        // Custom dynamic vars — scrape from current page
        (variables?.custom_dynamic || []).forEach((v) => {
            const el = document.querySelector(v.selector);
            let val = el?.innerText?.trim() || "";
            if (val && v.regex) {
                try {
                    const match = val.match(new RegExp(v.regex));
                    val = match ? (match[1] ?? match[0]) : "";
                } catch (_) {
                    val = "";
                }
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

    function dispatchPasteLikeEvent(el, text) {
        try {
            const data = new DataTransfer();
            data.setData("text/plain", text);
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

    async function writeClipboardFallback(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (_) {
            return false;
        }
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

    async function insertText(text) {
        // Use lastFocusedEl because clicking widget button steals focus from the text field
        const el = getInsertTarget();
        if (!el) return writeClipboardFallback(text);

        try {
            el.focus?.({ preventScroll: true });
        } catch (_) {
            try {
                el.focus?.();
            } catch (_) {}
        }

        const tag = el.tagName?.toLowerCase() || "";

        // Method 1: execCommand
        try {
            if (document.execCommand("insertText", false, text)) return true;
        } catch (_) {}

        // Method 2: Google Docs hidden event target iframe
        if (insertIntoGoogleDocsTarget(el, text)) return true;

        // Method 3: plain controls via native setter (React/Vue)
        try {
            if (isPlainTextControl(el)) {
                return insertPlainTextInput(el, text);
            }
        } catch (_) {}

        // Method 4: contenteditable / rich text editors
        try {
            if (el.isContentEditable || el.getAttribute("role") === "textbox") {
                if (dispatchPasteLikeEvent(el, text)) return true;
                if (insertContentEditableText(el, text)) return true;
            }
        } catch (_) {}

        // Method 5: last-resort clipboard. This keeps the prompt ready even if the
        // page blocks synthetic insertion, which Google Docs may do.
        return writeClipboardFallback(text);
    }

    // ─── Position ────────────────────────────────────────────────────────────

    function setPosition() {
        const pos = cfg.widget.position || {};
        const isH = cfg.widget.orientation === "horizontal";
        const shell = widgetEl.querySelector(".qa-pm-shell");
        const w = shell?.offsetWidth || 140;
        const h = shell?.offsetHeight || 300;

        if (pos.x != null && pos.y != null) {
            widgetEl.style.left = clamp(pos.x, 0, window.innerWidth - w) + "px";
            widgetEl.style.top = clamp(pos.y, 0, window.innerHeight - h) + "px";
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

    // ─── Drag ────────────────────────────────────────────────────────────────

    // ─── Track last focused editable element ────────────────────────────────

    let lastFocusedEl = null;

    document.addEventListener(
        "focusin",
        (e) => {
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
            const el = getEditableElement(e.composedPath?.()[0] || e.target);
            if (el) {
                if (!widgetEl?.contains(el)) {
                    lastFocusedEl = el;
                }
            }
        },
        true
    );

    function setupDrag() {
        const handle = widgetEl.querySelector(".qa-pm-drag-handle");
        if (!handle) return;

        handle.addEventListener("mousedown", (e) => {
            if (cfg.widget.locked) {
                e.preventDefault();
                return;
            }
            isDragging = true;
            const rect = widgetEl.getBoundingClientRect();
            dragOffX = e.clientX - rect.left;
            dragOffY = e.clientY - rect.top;
            widgetEl.style.right = "";
            widgetEl.style.bottom = "";
            widgetEl.style.transition = "none";
            e.preventDefault();
        });

        document.addEventListener("mousemove", (e) => {
            if (!isDragging) return;
            const shell = widgetEl.querySelector(".qa-pm-shell");
            const w = shell?.offsetWidth || 140;
            const h = shell?.offsetHeight || 300;
            widgetEl.style.left = clamp(e.clientX - dragOffX, 0, window.innerWidth - w) + "px";
            widgetEl.style.top = clamp(e.clientY - dragOffY, 0, window.innerHeight - h) + "px";
        });

        document.addEventListener("mouseup", async () => {
            if (!isDragging) return;
            isDragging = false;
            widgetEl.style.transition = "";
            cfg.widget.position = {
                x: parseInt(widgetEl.style.left),
                y: parseInt(widgetEl.style.top),
            };
            await chrome.storage.local.set({ widget: cfg.widget });
        });
    }

    function updateLockButton() {
        const btn = document.getElementById("qa-pm-lock");
        const handle = widgetEl?.querySelector(".qa-pm-drag-handle");
        if (!btn) return;

        const locked = !!cfg.widget.locked;
        btn.textContent = "";
        btn.title = locked ? "Unlock position" : "Lock position";
        btn.setAttribute("aria-label", btn.title);
        btn.classList.toggle("locked", locked);
        handle?.classList.toggle("locked", locked);
    }

    function setupLockToggle() {
        const btn = document.getElementById("qa-pm-lock");
        if (!btn) return;

        updateLockButton();
        btn.addEventListener("mousedown", (e) => e.stopPropagation());
        btn.addEventListener("click", async (e) => {
            e.preventDefault();
            e.stopPropagation();
            cfg.widget.locked = !cfg.widget.locked;
            await chrome.storage.local.set({ widget: cfg.widget });
            updateLockButton();
        });
    }

    // ─── Message listener ────────────────────────────────────────────────────

    function setupMessageListener() {
        chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
            switch (msg.type) {
                case "CONTEXT_UPDATED":
                    updateContextDisplay(msg.context?.key ? msg.context : null);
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
                    // Reload config and re-render
                    getStorage().then((newCfg) => {
                        cfg = newCfg;
                        applyTheme();
                        applyContextButtonTheme();
                        applyOpacity();
                        updateLockButton();
                        renderTab(false);
                    });
                    sendResponse({ success: true });
                    break;
            }
            return true;
        });
    }

    // ─── Hotkey handler via keydown ─────────────────────────────────────────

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

            // Find matching template
            const sorted = (cfg.templates || []).sort((a, b) => a.order - b.order);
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
        if (resp?.context) updateContextDisplay(resp.context);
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
