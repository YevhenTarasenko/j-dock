// options/options.js — now an ES module, imports shared schema instead of duplicating it
// (the duplication was the root cause of several bugs: opacity being wiped, jira_ac
// missing from one of the two copies, contextDescriptionColor naming drift, etc.)

import {
    DEFAULT_TEMPLATES,
    DEFAULT_REDIRECTS,
    DEFAULT_VARIABLES,
    DEFAULT_WIDGET,
    DEFAULT_CONTEXT,
    DEFAULT_AUTOFILL,
    THEMES,
    migrateWidgetDefaults,
    generateId,
    loadStorage,
    saveStorage,
    domainPatternMatches,
    urlPatternMatches,
} from "../background/storage-schema.js";

// Local alias kept because this file historically referred to THEMES as
// THEME_DEFAULTS (widgetColor + text only) when prefilling on theme switch.
const THEME_DEFAULTS = THEMES;

// ─── State ────────────────────────────────────────────────────────────────

let state = {
    templates: [],
    redirects: [],
    variables: { builtin: [], custom_dynamic: [], static: [] },
    widget: { ...DEFAULT_WIDGET },
    context: null,
    autofill: [],
};
let editingTemplateId = null;
let editingVarType = null;
let editingVarIndex = null;
let recordingHotkey = false;

// ─── Boot ─────────────────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", async () => {
    try {
        state = await loadStorage();
        if (!state.variables?.builtin) state.variables.builtin = DEFAULT_VARIABLES.builtin;
        if (!state.variables?.custom_dynamic) state.variables.custom_dynamic = [];
        if (!state.variables?.static) state.variables.static = [];
        if (!state.widget.buttons_style) state.widget.buttons_style = DEFAULT_WIDGET.buttons_style;
        if (!state.autofill) state.autofill = DEFAULT_AUTOFILL;

        // Load Lucide before first render so icons display correctly
        await loadLucideForOptions();

        setupNav();
        renderTemplates();
        renderRedirects();
        renderVariables();
        renderAutofillRules();
        populateWidgetSettings();
        populateContextDisplay();
        setupWidgetListeners();
        setupBackupListeners();
        setupHotkeyRecorder();
    } catch (e) {
        console.error("[J-Dock] Boot error:", e);
    }
});

// ─── Navigation ───────────────────────────────────────────────────────────

function setupNav() {
    document.querySelectorAll(".nav-item").forEach((item) => {
        item.addEventListener("click", () => {
            document.querySelectorAll(".nav-item").forEach((i) => i.classList.remove("active"));
            document.querySelectorAll(".section").forEach((s) => {
                s.classList.remove("active");
                s.classList.add("hidden");
            });
            item.classList.add("active");
            const sec = document.getElementById(`sec-${item.dataset.section}`);
            if (sec) {
                sec.classList.add("active");
                sec.classList.remove("hidden");
            }
        });
    });
}

// ─── Toast ────────────────────────────────────────────────────────────────

function showToast(msg, type = "success") {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.className = `toast ${type}`;
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add("hidden"), 2800);
}

// ─── TEMPLATES ────────────────────────────────────────────────────────────

function renderTemplates() {
    const list = document.getElementById("templates-list");
    const sorted = [...state.templates].sort((a, b) => a.order - b.order);

    if (sorted.length === 0) {
        list.innerHTML =
            '<div style="padding:20px 16px;color:var(--text-tertiary);font-size:13px">No templates yet. Click "+ Add Template" to create one.</div>';
    } else {
        list.innerHTML = sorted
            .map((tpl) => {
                // FIX (audit follow-up to FIX #5): this list previously showed a
                // 🌐 "Works on any website" vs 📄 "Allowed domains only" split based
                // on a template's position in the list. That distinction doesn't
                // exist in the actual code — manifest.json has no chrome.commands,
                // and HOTKEY_FIRED in service-worker.js applies the same
                // allowed-domains rule to every hotkey. Same issue FIX #5 already
                // corrected in the modal editor's hint; fixed here too for consistency.
                const hotkeyDisabled = tpl.hotkey && !tpl.showInWidget;
                const hkBadge = tpl.hotkey
                    ? `<span class="badge ${hotkeyDisabled ? "badge-hotkey-disabled" : "badge-hotkey"}">${tpl.hotkey}</span>
           <span class="badge badge-local" title="${hotkeyDisabled ? "Hotkey disabled — turn on Show in widget to activate" : "Works on allowed domains (see Widget settings)"}">⌨️</span>`
                    : '<span class="badge">No hotkey</span>';
                const wBadge = tpl.showInWidget
                    ? '<span class="badge badge-in-widget">In widget</span>'
                    : '<span class="badge badge-hidden">Hidden</span>';

                return `<div class="tpl-row" data-id="${tpl.id}" draggable="true">
        <span class="tpl-drag" title="Drag to reorder">⠿</span>
        <div class="tpl-info">
          <div class="tpl-name">${renderIconForOptions(tpl.icon, "📋")} ${escHtml(tpl.name)}</div>
          <div class="tpl-preview">${escHtml(tpl.prompt.slice(0, 160))}</div>
        </div>
        <div style="display:flex;gap:5px;align-items:center">${hkBadge}</div>
        ${wBadge}
        <div style="display:flex;gap:6px">
          <button class="btn btn-sm btn-ghost btn-edit-tpl" data-id="${tpl.id}">✎ Edit</button>
          <button class="btn btn-sm btn-danger btn-del-tpl" data-id="${tpl.id}">Delete</button>
        </div>
      </div>`;
            })
            .join("");

        list.querySelectorAll(".btn-edit-tpl").forEach((btn) =>
            btn.addEventListener("click", () => openTemplateEditor(btn.dataset.id))
        );
        list.querySelectorAll(".btn-del-tpl").forEach((btn) =>
            btn.addEventListener("click", async () => {
                if (confirm("Delete this template?")) {
                    state.templates = state.templates.filter((t) => t.id !== btn.dataset.id);
                    await saveStorage({ templates: state.templates });
                    notifySettingsUpdated();
                    renderTemplates();
                    showToast("Template deleted");
                }
            })
        );
        setupTemplateDragDrop();
    }

    document.getElementById("btn-add-template").onclick = () => openTemplateEditor(null);
}

function openTemplateEditor(id) {
    editingTemplateId = id;
    const tpl = id ? state.templates.find((t) => t.id === id) : null;
    document.getElementById("editor-title").textContent = tpl ? "Edit Template" : "New Template";
    const iconVal = tpl?.icon ?? "📋";
    document.getElementById("tpl-icon-val").value = iconVal;
    const iconBtn = document.getElementById("tpl-icon-btn");
    if (iconVal.startsWith("lucide:")) {
        iconBtn.innerHTML = renderLucideSvg(iconVal.slice(7), 22);
        iconBtn.dataset.lucide = iconVal;
    } else {
        iconBtn.textContent = iconVal;
        delete iconBtn.dataset.lucide;
    }
    document.getElementById("tpl-name").value = tpl?.name ?? "";
    document.getElementById("tpl-prompt").value = tpl?.prompt ?? "";
    document.getElementById("tpl-hotkey").value = tpl?.hotkey ?? "";
    document.getElementById("tpl-show").checked = tpl?.showInWidget ?? true;
    document.getElementById("btn-tpl-delete").style.display = tpl ? "" : "none";
    // Re-evaluate hotkey hint whenever "Show in widget" is toggled, since the
    // hotkey state depends on showInWidget (HOTKEY_FIRED filters on it).
    document.getElementById("tpl-show").addEventListener("change", updateHotkeyHint);
    updateHotkeyHint();
    populateVariablesBar();
    setupFormatToolbar();
    const editor = document.getElementById("template-editor");
    editor.classList.remove("hidden");
    editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function wrapSelection(ta, before, after) {
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    const selected = ta.value.substring(s, e);
    const newText = ta.value.substring(0, s) + before + selected + after + ta.value.substring(e);
    ta.value = newText;
    ta.focus();
    ta.setSelectionRange(s + before.length, e + before.length);
}

function setupFormatToolbar() {
    const ta = document.getElementById("tpl-prompt");
    const bold      = document.getElementById("fmt-bold");
    const italic    = document.getElementById("fmt-italic");
    const underline = document.getElementById("fmt-underline");
    if (!bold || !italic || !underline) return;

    // Clone to remove any previous listeners
    [bold, italic, underline].forEach(btn => {
        const clone = btn.cloneNode(true);
        btn.parentNode.replaceChild(clone, btn);
    });

    document.getElementById("fmt-bold").addEventListener("click",      () => wrapSelection(ta, "**", "**"));
    document.getElementById("fmt-italic").addEventListener("click",    () => wrapSelection(ta, "_", "_"));
    document.getElementById("fmt-underline").addEventListener("click", () => wrapSelection(ta, "__", "__"));
}

function closeTemplateEditor() {
    document.getElementById("template-editor").classList.add("hidden");
    editingTemplateId = null;
}

function populateVariablesBar() {
    const bar = document.getElementById("variables-bar");
    const names = [
        "jira_url",
        "jira_title",
        "jira_desc",
        "jira_ac", // FIX #11: was missing — jira_ac is used in default templates
        ...(state.variables.custom_dynamic?.map((v) => v.name) ?? []),
        ...(state.variables.static?.map((v) => v.name) ?? []),
    ];
    bar.innerHTML = names.map((n) => `<span class="var-tag" data-var="${n}">{{${n}}}</span>`).join("");
    bar.querySelectorAll(".var-tag").forEach((tag) =>
        tag.addEventListener("click", () => {
            const ta = document.getElementById("tpl-prompt");
            const ins = `{{${tag.dataset.var}}}`;
            const s = ta.selectionStart,
                e = ta.selectionEnd;
            ta.value = ta.value.slice(0, s) + ins + ta.value.slice(e);
            ta.selectionStart = ta.selectionEnd = s + ins.length;
            ta.focus();
        })
    );
}

document.addEventListener("click", async (e) => {
    if (e.target.id === "btn-tpl-save") {
        const name = document.getElementById("tpl-name").value.trim();
        const prompt = document.getElementById("tpl-prompt").value.trim();
        const icon = document.getElementById("tpl-icon-val").value || "📋";
        const hotkey = document.getElementById("tpl-hotkey").value.trim();
        const show = document.getElementById("tpl-show").checked;
        if (!name) {
            showToast("Template name is required", "error");
            return;
        }
        if (!prompt) {
            showToast("Prompt text is required", "error");
            return;
        }
        if (hotkey) {
            const conflict = state.templates.find((t) => t.hotkey === hotkey && t.id !== editingTemplateId);
            if (conflict) {
                showToast(`Hotkey ${hotkey} used by "${conflict.name}"`, "error");
                return;
            }
        }
        if (editingTemplateId) {
            const idx = state.templates.findIndex((t) => t.id === editingTemplateId);
            if (idx !== -1)
                state.templates[idx] = { ...state.templates[idx], name, prompt, icon, hotkey, showInWidget: show };
        } else {
            const maxOrder = state.templates.reduce((m, t) => Math.max(m, t.order), -1);
            state.templates.push({
                id: generateId("tpl"),
                name,
                prompt,
                icon,
                hotkey,
                showInWidget: show,
                order: maxOrder + 1,
            });
        }
        await saveStorage({ templates: state.templates });
        notifySettingsUpdated();
        closeTemplateEditor();
        renderTemplates();
        showToast("Template saved ✓");
    }
    if (e.target.id === "btn-tpl-cancel" || e.target.id === "btn-editor-close") closeTemplateEditor();
    if (e.target.id === "btn-tpl-delete" && editingTemplateId) {
        if (confirm("Delete this template?")) {
            state.templates = state.templates.filter((t) => t.id !== editingTemplateId);
            await saveStorage({ templates: state.templates });
            notifySettingsUpdated();
            closeTemplateEditor();
            renderTemplates();
            showToast("Template deleted");
        }
    }
    // Use closest() — кнопка містить SVG або emoji-span, тому e.target може бути
    // дочірнім елементом, а не самою кнопкою. closest() це виправляє.
    if (e.target.closest("#tpl-icon-btn")) {
        openIconPicker();
    }
});

// ─── Icon Picker ─────────────────────────────────────────────────────────────

// Icons list — populated dynamically from lucide-icons.json after load
let LUCIDE_ICONS = [];
const ICONS_PER_PAGE = 60;
let iconPickerPage = 0;
let iconPickerFilter = "";
let iconPickerLucide = null; // loaded lucide module

function getFilteredIcons() {
    if (!iconPickerFilter) return LUCIDE_ICONS;
    const q = iconPickerFilter.toLowerCase();
    return LUCIDE_ICONS.filter(n => n.includes(q));
}

function toCamelCase(name) {
    return name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())
               .replace(/^([a-z])/, c => c.toUpperCase());
}

function renderIconForOptions(iconStr, fallback = "📋") {
    const str = iconStr || fallback;
    if (str.startsWith("lucide:")) {
        const name = str.slice(7);
        const svg = renderLucideSvg(name, 16);
        return `<span style="display:inline-flex;align-items:center;vertical-align:middle">${svg}</span>`;
    }
    return `<span>${escHtml(str)}</span>`;
}

function renderLucideSvg(name, size = 18) {
    if (!iconPickerLucide) return `<span style="font-size:${size}px">?</span>`;
    const key = toCamelCase(name);
    const iconDef = iconPickerLucide[key];
    if (!iconDef) return `<span style="font-size:${size}px">?</span>`;

    try {
        // Method 1: createElement API
        if (typeof iconPickerLucide.createElement === "function") {
            const el = iconPickerLucide.createElement(iconDef);
            if (el && el.tagName && el.tagName.toLowerCase() === "svg") {
                el.setAttribute("width", size);
                el.setAttribute("height", size);
                el.setAttribute("stroke", "currentColor");
                el.setAttribute("fill", "none");
                return el.outerHTML;
            }
        }

        // Method 2: Lucide 0.5xx — iconDef is Array of [tagName, attrsObj]
        const children = Array.isArray(iconDef) ? iconDef : null;
        if (!children) return `<span style="font-size:${size}px">?</span>`;

        // Mirrors the attribute sanitization in content/widget.js's lucideToSvg —
        // bundled lucide-icons.json is trusted, but this keeps both renderers
        // consistent and defends against malformed entries either way.
        const inner = children.map(([t, a]) => {
            const aStr = Object.entries(a || {})
                .filter(([k]) => /^[a-zA-Z][a-zA-Z0-9-]*$/.test(k))
                .map(([k, v]) => `${k}="${sanitizeAttrValue(v)}"`)
                .join(" ");
            return `<${escHtml(t)} ${aStr}/>`;
        }).join("");

        return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"` +
            ` viewBox="0 0 24 24" fill="none" stroke="currentColor"` +
            ` stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

    } catch (_) {
        return `<span style="font-size:${size}px">?</span>`;
    }
}

async function loadLucideForOptions() {
    if (iconPickerLucide) return;
    try {
        const src = chrome.runtime.getURL("icons/lucide-icons.json");
        const res = await fetch(src);
        iconPickerLucide = await res.json();
        // Build kebab-case list from all available icons
        LUCIDE_ICONS = Object.keys(iconPickerLucide)
            .map(k => k.replace(/([A-Z])/g, (_, c, i) => (i ? "-" : "") + c.toLowerCase()))
            .sort();
    } catch (e) {
        console.warn("[J-Dock] Lucide options load failed:", e);
    }
}

async function openIconPicker() {
    // Ensure lucide is loaded (already done on init, this is a safety net)
    await loadLucideForOptions();

    iconPickerPage = 0;
    iconPickerFilter = "";

    const overlay = document.createElement("div");
    overlay.className = "icon-picker-overlay";

    const modal = document.createElement("div");
    modal.className = "icon-picker-modal";

    const currentIcon = document.getElementById("tpl-icon-val")?.value || "📋";

    modal.innerHTML = `
        <div class="icon-picker-header">
            <span class="icon-picker-title">Choose Icon</span>
            <button class="icon-picker-close" id="ip-close">✕</button>
        </div>
        <div class="icon-picker-input-row">
            <input class="icon-picker-emoji-input" id="ip-emoji-input"
                placeholder="Paste emoji or type text…" value="${escHtml(currentIcon.startsWith("lucide:") ? "" : currentIcon)}" />
            <button class="icon-picker-use-btn" id="ip-use-emoji">Use</button>
        </div>
        <div class="icon-picker-search-row">
            <input class="icon-picker-search" id="ip-search" placeholder="Search Lucide icons…" />
        </div>
        <div class="icon-picker-grid" id="ip-grid"></div>
        <div class="icon-picker-pagination" id="ip-pagination"></div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    function setIcon(value, display) {
        document.getElementById("tpl-icon-val").value = value;
        const iconBtn = document.getElementById("tpl-icon-btn");
        if (value.startsWith("lucide:")) {
            iconBtn.innerHTML = renderLucideSvg(value.slice(7), 22);
        } else {
            iconBtn.textContent = value;
        }
        closeIconPicker();
    }

    function closeIconPicker() {
        overlay.remove();
    }

    function renderGrid() {
        const filtered = getFilteredIcons();
        const total = filtered.length;
        const start = iconPickerPage * ICONS_PER_PAGE;
        const page = filtered.slice(start, start + ICONS_PER_PAGE);
        const totalPages = Math.ceil(total / ICONS_PER_PAGE);

        const grid = document.getElementById("ip-grid");
        grid.innerHTML = page.map(name => `
            <button class="ip-icon-btn" data-lucide="${name}" title="${name}">
                ${renderLucideSvg(name)}
                <span class="ip-icon-label">${name}</span>
            </button>
        `).join("");

        grid.querySelectorAll(".ip-icon-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const n = btn.dataset.lucide;
                setIcon(`lucide:${n}`, n);
            });
        });

        const pag = document.getElementById("ip-pagination");
        if (totalPages <= 1) { pag.innerHTML = ""; return; }
        pag.innerHTML = `
            <button class="ip-pag-btn" id="ip-prev" ${iconPickerPage === 0 ? "disabled" : ""}>‹</button>
            <span class="ip-pag-info">${iconPickerPage + 1} / ${totalPages}</span>
            <button class="ip-pag-btn" id="ip-next" ${iconPickerPage >= totalPages - 1 ? "disabled" : ""}>›</button>
        `;
        document.getElementById("ip-prev")?.addEventListener("click", () => { iconPickerPage--; renderGrid(); });
        document.getElementById("ip-next")?.addEventListener("click", () => { iconPickerPage++; renderGrid(); });
    }

    // Render grid after DOM is ready
    renderGrid();

    document.getElementById("ip-search").addEventListener("input", (e) => {
        iconPickerFilter = e.target.value.trim();
        iconPickerPage = 0;
        renderGrid();
    });

    document.getElementById("ip-use-emoji").addEventListener("click", () => {
        const val = document.getElementById("ip-emoji-input").value.trim();
        if (val) setIcon(val, val);
    });

    document.getElementById("ip-close").addEventListener("click", closeIconPicker);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeIconPicker(); });
    document.addEventListener("keydown", function onEsc(e) {
        if (e.key === "Escape") { closeIconPicker(); document.removeEventListener("keydown", onEsc); }
    });
}

function setupTemplateDragDrop() {
    const list = document.getElementById("templates-list");
    let dragSrc = null;
    list.querySelectorAll(".tpl-row[draggable]").forEach((row) => {
        row.addEventListener("dragstart", (e) => {
            dragSrc = row;
            e.dataTransfer.effectAllowed = "move";
            setTimeout(() => (row.style.opacity = "0.4"), 0);
        });
        row.addEventListener("dragend", () => (row.style.opacity = ""));
        row.addEventListener("dragover", (e) => e.preventDefault());
        row.addEventListener("drop", async (e) => {
            e.preventDefault();
            if (dragSrc === row) return;
            const ids = [...list.querySelectorAll(".tpl-row")].map((r) => r.dataset.id);
            const sorted = [...state.templates].sort((a, b) => a.order - b.order);
            const [moved] = sorted.splice(ids.indexOf(dragSrc.dataset.id), 1);
            sorted.splice(ids.indexOf(row.dataset.id), 0, moved);
            sorted.forEach((t, i) => (t.order = i));
            state.templates = sorted;
            await saveStorage({ templates: state.templates });
            notifySettingsUpdated();
            renderTemplates();
        });
    });
}

// ─── REDIRECTS ────────────────────────────────────────────────────────────

function renderRedirects() {
    const tbody = document.getElementById("redirects-tbody");
    const sorted = [...state.redirects].sort((a, b) => a.order - b.order);

    tbody.innerHTML = sorted
        .map((r) => {
            const domain = getDomain(r.url);
            // FIX (audit 3.1): encode domain + drop inline onerror="" (CSP-unsafe,
            // and inconsistent with the same favicon pattern in content/widget.js
            // FIX #14). Error fallback is now wired via addEventListener below.
            const faviconSrc = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=16`;
            const iconPreview = r.icon
                ? renderIconForOptions(r.icon, "🔗")
                : `<img class="favicon-img" src="${faviconSrc}" alt="" />`;

            return `<tr data-id="${r.id}" draggable="true">
      <td><span class="drag-handle">⠿</span></td>
      <td><input class="table-input" data-field="title" value="${escHtml(r.title)}" placeholder="Title" /></td>
      <td class="col-url"><input class="table-input mono" data-field="url" value="${escHtml(r.url)}" placeholder="https://…" /></td>
      <td>
        <div class="favicon-cell" style="gap:6px;align-items:center">
          <button class="icon-picker-btn red-icon-btn" data-id="${r.id}" style="min-width:32px;min-height:32px" title="Click to set a custom icon (emoji or search icons)">${iconPreview}</button>
          <input type="hidden" class="red-icon-val" data-id="${r.id}" value="${escHtml(r.icon)}" />
          <span class="favicon-label">${r.icon ? "custom" : "auto"}</span>
        </div>
      </td>
      <td><label class="toggle-wrap"><input type="checkbox" data-field="showInWidget" ${r.showInWidget ? "checked" : ""}><span class="toggle"></span></label></td>
      <td><button class="btn btn-sm btn-danger btn-del-redirect" data-id="${r.id}">Delete</button></td>
    </tr>`;
        })
        .join("");

    tbody.querySelectorAll('.table-input, input[type="checkbox"]')
        .forEach((input) => input.addEventListener("change", () => saveRedirectRow(input)));

    // FIX (audit 3.1): CSP-safe favicon error fallback — same visual result
    // (hide broken image) as the old inline onerror="this.style.display='none'"
    tbody.querySelectorAll(".favicon-img").forEach((img) => {
        img.addEventListener("error", () => { img.style.display = "none"; }, { once: true });
    });

    // Redirect icon picker
    tbody.querySelectorAll(".red-icon-btn").forEach((btn) => {
        btn.addEventListener("click", () => openRedirectIconPicker(btn));
    });
    tbody.querySelectorAll(".btn-del-redirect").forEach((btn) =>
        btn.addEventListener("click", async () => {
            state.redirects = state.redirects.filter((r) => r.id !== btn.dataset.id);
            await saveStorage({ redirects: state.redirects });
            notifySettingsUpdated();
            renderRedirects();
            showToast("Link deleted");
        })
    );

    document.getElementById("btn-add-redirect").onclick = addRedirectRow;
    setupRedirectDragDrop();
}

async function saveRedirectRow(input) {
    const id = input.closest("tr").dataset.id;
    const idx = state.redirects.findIndex((r) => r.id === id);
    if (idx === -1) return;
    const field = input.dataset.field;
    let val = input.type === "checkbox" ? input.checked : input.value.trim();
    if (field === "url" && val && !val.startsWith("http")) val = "https://" + val;
    state.redirects[idx][field] = val;
    await saveStorage({ redirects: state.redirects });
    notifySettingsUpdated();
    if (field === "url" || field === "icon") renderRedirects();
}

async function addRedirectRow() {
    const maxOrder = state.redirects.reduce((m, r) => Math.max(m, r.order), -1);
    state.redirects.push({
        id: generateId("red"),
        title: "",
        url: "",
        icon: "",
        showInWidget: true,
        order: maxOrder + 1,
    });
    await saveStorage({ redirects: state.redirects });
    renderRedirects();
    document.querySelector("#redirects-tbody tr:last-child .table-input")?.focus();
}

async function openRedirectIconPicker(btn) {
    await loadLucideForOptions();
    const id = btn.dataset.id;

    iconPickerPage = 0;
    iconPickerFilter = "";

    const hiddenInput = document.querySelector(`.red-icon-val[data-id="${id}"]`);
    const currentIcon = hiddenInput?.value || "";

    const overlay = document.createElement("div");
    overlay.className = "icon-picker-overlay";

    const modal = document.createElement("div");
    modal.className = "icon-picker-modal";

    modal.innerHTML = `
        <div class="icon-picker-header">
            <span class="icon-picker-title">Choose Icon</span>
            <button class="icon-picker-close" id="ip-close">✕</button>
        </div>
        <div class="icon-picker-input-row">
            <input class="icon-picker-emoji-input" id="ip-emoji-input"
                placeholder="Paste emoji or type text…" value="${escHtml(currentIcon.startsWith("lucide:") ? "" : currentIcon)}" />
            <button class="icon-picker-use-btn" id="ip-use-emoji">Use</button>
        </div>
        <div class="icon-picker-search-row">
            <input class="icon-picker-search" id="ip-search" placeholder="Search Lucide icons…" />
        </div>
        <div class="icon-picker-grid" id="ip-grid"></div>
        <div class="icon-picker-pagination" id="ip-pagination"></div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    async function setRedirectIcon(value) {
        if (!hiddenInput) return;
        hiddenInput.value = value;
        // Update btn display
        if (value.startsWith("lucide:")) {
            btn.innerHTML = renderLucideSvg(value.slice(7), 18);
        } else {
            btn.textContent = value || "🔗";
        }
        // Save to storage
        const idx = state.redirects.findIndex((r) => r.id === id);
        if (idx !== -1) {
            state.redirects[idx].icon = value;
            await saveStorage({ redirects: state.redirects });
            notifySettingsUpdated();
        }
        closeOverlay();
    }

    function closeOverlay() { overlay.remove(); }

    function renderGrid() {
        const filtered = getFilteredIcons();
        const total = filtered.length;
        const start = iconPickerPage * ICONS_PER_PAGE;
        const page = filtered.slice(start, start + ICONS_PER_PAGE);
        const totalPages = Math.ceil(total / ICONS_PER_PAGE);

        const grid = document.getElementById("ip-grid");
        grid.innerHTML = page.map(name => `
            <button class="ip-icon-btn" data-lucide="${name}" title="${name}">
                ${renderLucideSvg(name)}
                <span class="ip-icon-label">${name}</span>
            </button>
        `).join("");

        grid.querySelectorAll(".ip-icon-btn").forEach(b => {
            b.addEventListener("click", () => setRedirectIcon(`lucide:${b.dataset.lucide}`));
        });

        const pag = document.getElementById("ip-pagination");
        if (totalPages <= 1) { pag.innerHTML = ""; return; }
        pag.innerHTML = `
            <button class="ip-pag-btn" id="ip-prev" ${iconPickerPage === 0 ? "disabled" : ""}>‹</button>
            <span class="ip-pag-info">${iconPickerPage + 1} / ${totalPages}</span>
            <button class="ip-pag-btn" id="ip-next" ${iconPickerPage >= totalPages - 1 ? "disabled" : ""}>›</button>
        `;
        document.getElementById("ip-prev")?.addEventListener("click", () => { iconPickerPage--; renderGrid(); });
        document.getElementById("ip-next")?.addEventListener("click", () => { iconPickerPage++; renderGrid(); });
    }

    renderGrid();

    document.getElementById("ip-search").addEventListener("input", (e) => {
        iconPickerFilter = e.target.value.trim();
        iconPickerPage = 0;
        renderGrid();
    });
    document.getElementById("ip-use-emoji").addEventListener("click", () => {
        const val = document.getElementById("ip-emoji-input").value.trim();
        if (val) setRedirectIcon(val);
    });
    document.getElementById("ip-close").addEventListener("click", closeOverlay);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeOverlay(); });
    document.addEventListener("keydown", function onEsc(e) {
        if (e.key === "Escape") { closeOverlay(); document.removeEventListener("keydown", onEsc); }
    });
}

function setupRedirectDragDrop() {
    const tbody = document.getElementById("redirects-tbody");
    let dragSrc = null;
    tbody.querySelectorAll("tr[draggable]").forEach((row) => {
        row.addEventListener("dragstart", (e) => {
            dragSrc = row;
            e.dataTransfer.effectAllowed = "move";
            setTimeout(() => (row.style.opacity = "0.4"), 0);
        });
        row.addEventListener("dragend", () => (row.style.opacity = ""));
        row.addEventListener("dragover", (e) => e.preventDefault());
        row.addEventListener("drop", async (e) => {
            e.preventDefault();
            if (dragSrc === row) return;
            const rows = [...tbody.querySelectorAll("tr")];
            const sorted = [...state.redirects].sort((a, b) => a.order - b.order);
            const [moved] = sorted.splice(rows.indexOf(dragSrc), 1);
            sorted.splice(rows.indexOf(row), 0, moved);
            sorted.forEach((r, i) => (r.order = i));
            state.redirects = sorted;
            await saveStorage({ redirects: state.redirects });
            notifySettingsUpdated();
            renderRedirects();
        });
    });
}

// ─── VARIABLES ────────────────────────────────────────────────────────────

function renderVariables() {
    renderDynamicVars();
    renderStaticVars();
}

// ─── Selector check (find tab by Domain + run querySelector there) ───────

/**
 * Find all open tabs whose hostname matches the given Domain pattern
 * (e.g. "*.atlassian.net, *.atlassian.com" — same comma-separated wildcard
 * format used everywhere else in J-Dock for domain matching).
 */
async function findTabsByDomain(domainsStr) {
    const allTabs = await chrome.tabs.query({});
    return allTabs.filter((tab) => {
        if (!tab.url) return false;
        let hostname;
        try {
            hostname = new URL(tab.url).hostname;
        } catch {
            return false;
        }
        return domainPatternMatches(domainsStr, hostname);
    });
}

/**
 * Ask the content script running in a specific tab to run a CSS selector
 * (and optional regex) against its live DOM. Returns { found, text, error }.
 * If the content script isn't present there (e.g. page not yet loaded, or
 * J-Dock isn't allowed to run on it), chrome.runtime.lastError is reported
 * back as a soft error instead of throwing.
 */
async function checkSelectorOnTab(tabId, selector, regex) {
    return new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, { type: "RUN_SELECTOR_CHECK", selector, regex }, (resp) => {
            if (chrome.runtime.lastError || !resp) {
                resolve({ found: false, text: null, error: "no_response" });
                return;
            }
            resolve(resp);
        });
    });
}

function applySelectorCheckResult(resultEl, statusClass, html) {
    resultEl.classList.remove("hidden", "ok", "fail", "warn");
    resultEl.classList.add("test-result", statusClass);
    resultEl.innerHTML = html;
}

function renderSelectorCheckResult(resultEl, result) {
    if (result.error === "no_response") {
        applySelectorCheckResult(resultEl, "fail", "⚠ Couldn't reach that tab. Reload the page and try again.");
        return;
    }
    if (result.error === "invalid_selector") {
        applySelectorCheckResult(resultEl, "fail", "⚠ This selector isn't valid CSS.");
        return;
    }
    if (!result.found) {
        applySelectorCheckResult(resultEl, "fail", "❌ Not found on this page");
        return;
    }
    const preview = result.text ? escHtml(result.text) : `<span style="opacity:0.6">(empty text)</span>`;
    applySelectorCheckResult(resultEl, "ok", `✅ Found: "${preview}"`);
}

/**
 * Run the full "Check" flow for a given selector/domain/regex, writing the
 * outcome into resultEl. Handles all four cases agreed on:
 * empty domain → ask to fill it in; 0 tabs → error; 1 tab → check directly;
 * 2+ tabs → show a small picker list and check whichever one is clicked.
 */
async function runSelectorCheckFlow({ selector, domain, regex, resultEl }) {
    if (!domain || !domain.trim()) {
        applySelectorCheckResult(resultEl, "warn", "⚠ Please fill in Domain first");
        return;
    }
    if (!selector || !selector.trim()) {
        applySelectorCheckResult(resultEl, "warn", "⚠ Please fill in CSS Selector first");
        return;
    }

    applySelectorCheckResult(resultEl, "warn", `Looking for a tab with domain <code>${escHtml(domain)}</code>…`);

    let tabs;
    try {
        tabs = await findTabsByDomain(domain);
    } catch (e) {
        applySelectorCheckResult(resultEl, "fail", "⚠ Couldn't search open tabs.");
        return;
    }

    if (tabs.length === 0) {
        applySelectorCheckResult(resultEl, "fail", `❌ No open tab found for "${escHtml(domain)}". Open the page and try again.`);
        return;
    }

    if (tabs.length === 1) {
        const result = await checkSelectorOnTab(tabs[0].id, selector, regex);
        renderSelectorCheckResult(resultEl, result);
        return;
    }

    // 2+ matching tabs — let the user pick which one to check against
    resultEl.classList.remove("hidden", "ok", "fail", "warn");
    resultEl.classList.remove("test-result");
    resultEl.innerHTML = `
      <div class="selector-check-tab-picker">
        <p class="field-hint" style="margin:0 0 4px 0">Found ${tabs.length} matching tabs — pick one to check:</p>
        ${tabs
            .map(
                (t, i) =>
                    `<button type="button" class="btn btn-sm btn-ghost selector-check-tab-btn" data-tab-idx="${i}">${escHtml(
                        t.title || t.url || "Untitled tab"
                    )}</button>`
            )
            .join("")}
      </div>`;

    resultEl.querySelectorAll(".selector-check-tab-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const tab = tabs[+btn.dataset.tabIdx];
            applySelectorCheckResult(resultEl, "warn", `Checking "${escHtml(tab.title || tab.url)}"…`);
            const result = await checkSelectorOnTab(tab.id, selector, regex);
            renderSelectorCheckResult(resultEl, result);
        });
    });
}

function renderDynamicVars() {
    const tbody = document.getElementById("dynamic-vars-tbody");
    if (!tbody) {
        console.warn("[J-Dock] dynamic-vars-tbody not found in DOM");
        return;
    }
    const builtin = state.variables.builtin ?? DEFAULT_VARIABLES.builtin;
    const custom = state.variables.custom_dynamic ?? [];

    const allRows = [
        ...builtin.map((v, i) => ({ ...v, isBuiltin: true, builtinIdx: i })),
        ...custom.map((v, i) => ({ ...v, isBuiltin: false, customIdx: i })),
    ];

    if (allRows.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="5" style="padding:14px 16px;color:var(--text-tertiary);font-size:12px">No variables yet.</td></tr>';
    } else {
        // Protected built-ins: jira_title and jira_desc can't be renamed away
        // or deleted (default templates rely on their names always existing).
        // jira_ac stays structurally "builtin" (so widget.js's captureJiraContext
        // fallback lookup still finds it), but is treated as an ordinary
        // variable in the UI — editable name/regex + a working Delete button,
        // same as a user-added custom variable.
        const PROTECTED_VAR_NAMES = ["jira_title", "jira_desc"];

        tbody.innerHTML = allRows
            .map((v) => {
                const rowKey = v.isBuiltin ? `builtin-${v.builtinIdx}` : `custom-${v.customIdx}`;
                const isProtected = v.isBuiltin && PROTECTED_VAR_NAMES.includes(v.name);
                const resetBtn = isProtected
                    ? `<button class="btn btn-sm btn-ghost btn-reset-var" data-bidx="${v.builtinIdx}">&#x21BA; Reset</button>`
                    : "";
                const regexCell = isProtected
                    ? `<td style="color:var(--text-tertiary);font-size:11px;padding-left:8px">—</td>`
                    : `<td><input class="table-input mono"
             data-type="${v.isBuiltin ? "builtin" : "custom"}"
             data-idx="${v.isBuiltin ? v.builtinIdx : v.customIdx}"
             data-field="regex"
             data-row-key="${rowKey}"
             value="${escHtml(v.regex ?? "")}"
             placeholder="e.g. [a-zA-Z]+-[A-Z]+-\\d+" /></td>`;
                const nameCell = isProtected
                    ? `<td style="width:130px;min-width:130px;max-width:130px"><span class="badge badge-hotkey">{{${v.name}}}</span></td>`
                    : `<td style="width:130px;min-width:130px;max-width:130px"><input class="table-input mono"
                         data-type="${v.isBuiltin ? "builtin" : "custom"}"
                         data-idx="${v.isBuiltin ? v.builtinIdx : v.customIdx}"
                         data-field="name"
                         value="{{${escHtml(v.name)}}}"
                         placeholder="{{var_name}}" /></td>`;
                const deleteBtn = isProtected
                    ? ""
                    : `<button class="btn btn-sm btn-danger btn-del-var"
                    data-bidx="${v.isBuiltin ? v.builtinIdx : ""}"
                    data-cidx="${v.isBuiltin ? "" : v.customIdx}"
                    data-is-builtin="${v.isBuiltin}">Delete</button>`;
                return `<tr>
        ${nameCell}
        <td>
          <div style="display:flex;gap:6px;align-items:center">
            <input class="table-input mono"
                 data-type="${v.isBuiltin ? "builtin" : "custom"}"
                 data-idx="${v.isBuiltin ? v.builtinIdx : v.customIdx}"
                 data-field="selector"
                 data-row-key="${rowKey}"
                 value="${escHtml(v.selector)}"
                 placeholder="CSS selector" style="flex:1" />
            <button type="button" class="btn btn-sm btn-ghost btn-check-row-selector"
                    data-row-key="${rowKey}" title="Check this selector on an open tab">🔍</button>
          </div>
          <div class="selector-check-result hidden" id="row-check-result-${rowKey}"></div>
        </td>
        <td><input class="table-input"
             data-type="${v.isBuiltin ? "builtin" : "custom"}"
             data-idx="${v.isBuiltin ? v.builtinIdx : v.customIdx}"
             data-field="domain"
             data-row-key="${rowKey}"
             value="${escHtml(v.domain)}"
             placeholder="*.atlassian.net" /></td>
        ${regexCell}
        <td>
          <div style="display:flex;gap:6px">
            ${resetBtn}
            ${deleteBtn}
          </div>
        </td>
      </tr>`;
            })
            .join("");

        // Inline edit save
        tbody.querySelectorAll("input[data-type]").forEach((input) => {
            input.addEventListener("change", async () => {
                const type = input.dataset.type;
                const idx = +input.dataset.idx;
                const field = input.dataset.field;
                // Strip {{ }} from name field if user typed them
                let val = input.value.trim();
                if (field === "name") val = val.replace(/^\{\{|\}\}$/g, "").trim();
                if (type === "builtin") state.variables.builtin[idx][field] = val;
                else state.variables.custom_dynamic[idx][field] = val;
                await saveStorage({ variables: state.variables });
                notifySettingsUpdated();
                showToast("Saved \u2713");
            });
        });

        // Reset builtin
        tbody.querySelectorAll(".btn-reset-var").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const idx = +btn.dataset.bidx;
                const name = state.variables.builtin[idx]?.name ?? "";
                if (!confirm(`Reset "{{${name}}}" selector back to default?`)) return;
                state.variables.builtin[idx].selector = DEFAULT_VARIABLES.builtin[idx]?.selector ?? "";
                state.variables.builtin[idx].domain = DEFAULT_VARIABLES.builtin[idx]?.domain ?? "";
                await saveStorage({ variables: state.variables });
                renderDynamicVars();
                showToast("Reset to default \u2713");
            });
        });

        // Delete (both builtin and custom)
        tbody.querySelectorAll(".btn-del-var").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const isBuiltin = btn.dataset.isBuiltin === "true";
                const idx = isBuiltin ? +btn.dataset.bidx : +btn.dataset.cidx;
                const list = isBuiltin ? state.variables.builtin : state.variables.custom_dynamic;
                const name = list[idx]?.name ?? "";
                if (!confirm(`Delete variable "{{${name}}}"? This cannot be undone.`)) return;
                list.splice(idx, 1);
                await saveStorage({ variables: state.variables });
                renderDynamicVars();
                showToast("Variable deleted");
            });
        });

        // Check selector (audit follow-up: replaces the old non-functional
        // "open DevTools and run querySelector yourself" hint with a real check)
        tbody.querySelectorAll(".btn-check-row-selector").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const rowKey = btn.dataset.rowKey;
                const selectorInput = tbody.querySelector(`input[data-field="selector"][data-row-key="${rowKey}"]`);
                const domainInput = tbody.querySelector(`input[data-field="domain"][data-row-key="${rowKey}"]`);
                const regexInput = tbody.querySelector(`input[data-field="regex"][data-row-key="${rowKey}"]`);
                const resultEl = document.getElementById(`row-check-result-${rowKey}`);
                if (!resultEl) return;
                await runSelectorCheckFlow({
                    selector: selectorInput?.value ?? "",
                    domain: domainInput?.value ?? "",
                    regex: regexInput?.value ?? "",
                    resultEl,
                });
            });
        });
    }

    // Always wire up Add button
    const addCustomBtn = document.getElementById("btn-add-custom-var");
    if (addCustomBtn) addCustomBtn.onclick = () => openVarEditor("custom_dynamic", null);
}

function renderStaticVars() {
    const tbody = document.getElementById("static-vars-tbody");
    if (!tbody) {
        console.warn("[J-Dock] static-vars-tbody not found");
        return;
    }
    const vars = state.variables.static ?? [];
    tbody.innerHTML =
        vars.length === 0
            ? '<tr><td colspan="3" style="padding:12px 16px;color:var(--text-tertiary);font-size:12px">No static variables yet.</td></tr>'
            : vars
                  .map(
                      (v, i) => `
      <tr>
        <td style="width:130px;min-width:130px;max-width:130px">
          <input class="table-input mono" data-static-name="${i}"
            value="{{${escHtml(v.name)}}}" placeholder="{{var_name}}" />
        </td>
        <td><input class="table-input" data-sidx="${i}" value="${escHtml(v.value)}" placeholder="Value" /></td>
        <td><button class="btn btn-sm btn-danger btn-del-static" data-idx="${i}">Delete</button></td>
      </tr>`
                  )
                  .join("");

    tbody.querySelectorAll("input[data-static-name]").forEach((input) =>
        input.addEventListener("change", async () => {
            const idx = +input.dataset.staticName;
            let val = input.value.trim().replace(/^\{\{|\}\}$/g, "").trim();
            if (!val) return;
            state.variables.static[idx].name = val;
            input.value = `{{${val}}}`;
            await saveStorage({ variables: state.variables });
            notifySettingsUpdated();
        })
    );
    tbody.querySelectorAll("input[data-sidx]").forEach((input) =>
        input.addEventListener("change", async () => {
            state.variables.static[+input.dataset.sidx].value = input.value;
            await saveStorage({ variables: state.variables });
            notifySettingsUpdated();
        })
    );
    tbody.querySelectorAll(".btn-del-static").forEach((btn) =>
        btn.addEventListener("click", async () => {
            state.variables.static.splice(+btn.dataset.idx, 1);
            await saveStorage({ variables: state.variables });
            renderStaticVars();
            showToast("Deleted");
        })
    );
    const addStaticBtn = document.getElementById("btn-add-static-var");
    if (addStaticBtn) addStaticBtn.onclick = () => openVarEditor("static", null);
}

function openVarEditor(type, index) {
    editingVarType = type;
    editingVarIndex = index;
    const editor = document.getElementById("variable-editor");
    const body = document.getElementById("var-editor-body");
    const existing = index !== null ? state.variables[type][index] : null;
    document.getElementById("var-editor-title").textContent = index !== null ? "Edit Variable" : "New Variable";

    if (type === "static") {
        body.innerHTML = `
      <div class="field-group">
        <label class="field-label">Variable name</label>
        <input type="text" class="field-input field-mono" id="var-name" value="${escHtml(
            existing?.name ?? ""
        )}" placeholder="my_variable" />
      </div>
      <div class="field-group">
        <label class="field-label">Value</label>
        <input type="text" class="field-input" id="var-value" value="${escHtml(
            existing?.value ?? ""
        )}" placeholder="Your value" />
      </div>`;
    } else {
        body.innerHTML = `
      <div class="field-group">
        <label class="field-label">Variable name</label>
        <input type="text" class="field-input field-mono" id="var-name" value="${escHtml(
            existing?.name ?? ""
        )}" placeholder="my_variable" />
      </div>
      <div class="field-group">
        <label class="field-label">CSS Selector</label>
        <input type="text" class="field-input field-mono" id="var-selector" value="${escHtml(
            existing?.selector ?? ""
        )}" placeholder="h1[data-testid='title']" />
        <p class="field-hint">Tells the extension where on the page to find the text.</p>
        <p class="field-hint">Tip: DevTools → right-click element → Copy → Copy selector</p>
        <div class="selector-check-row">
          <button type="button" class="btn btn-sm btn-ghost" id="btn-check-selector">🔍 Check</button>
          <p class="field-hint" style="margin:0">Click "Check" — we'll find an open tab that matches your Domain and show what your selector finds there.</p>
        </div>
        <div class="selector-check-result hidden" id="selector-check-result"></div>
      </div>
      <div class="field-group">
        <label class="field-label">Regex <span style="font-weight:400;opacity:0.6">(optional)</span></label>
        <input type="text" class="field-input field-mono" id="var-regex" value="${escHtml(
            existing?.regex ?? ""
        )}" placeholder="e.g. [a-zA-Z]+-[A-Z]+-\\d+" />
        <p class="field-hint">Pulls out just part of the text — for example, only the task ID from a longer title. Leave empty to use the full text.</p>
      </div>
      <div class="field-group">
        <label class="field-label">Domain</label>
        <input type="text" class="field-input" id="var-domain" value="${escHtml(
            existing?.domain ?? ""
        )}" placeholder="*.atlassian.net" />
        <p class="field-hint">Which website this applies to. Use * as a wildcard, e.g. *.atlassian.net</p>
      </div>`;
    }

    editor.classList.remove("hidden");
    editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
    document.getElementById("btn-var-cancel").onclick = () => editor.classList.add("hidden");
    document.getElementById("btn-var-editor-close").onclick = () => editor.classList.add("hidden");
    document.getElementById("btn-var-save").onclick = saveVarEditor;

    // Check selector (only present for the custom_dynamic branch above)
    const checkBtn = document.getElementById("btn-check-selector");
    if (checkBtn) {
        checkBtn.addEventListener("click", async () => {
            const resultEl = document.getElementById("selector-check-result");
            if (!resultEl) return;
            await runSelectorCheckFlow({
                selector: document.getElementById("var-selector")?.value ?? "",
                domain: document.getElementById("var-domain")?.value ?? "",
                regex: document.getElementById("var-regex")?.value ?? "",
                resultEl,
            });
        });
    }
}

async function saveVarEditor() {
    const name = document.getElementById("var-name")?.value.trim();
    if (!name || !/^[a-zA-Z0-9_]+$/.test(name)) {
        showToast("Invalid name — letters/numbers/underscore only", "error");
        return;
    }
    if (editingVarIndex === null) {
        const allNames = [
            "jira_url",
            "jira_title",
            "jira_desc",
            ...(state.variables.builtin?.map((v) => v.name) ?? []),
            ...(state.variables.custom_dynamic?.map((v) => v.name) ?? []),
            ...(state.variables.static?.map((v) => v.name) ?? []),
        ];
        if (allNames.includes(name)) {
            showToast(`"${name}" already exists`, "error");
            return;
        }
    }
    if (editingVarType === "static") {
        const entry = { name, value: document.getElementById("var-value")?.value ?? "" };
        if (editingVarIndex !== null) state.variables.static[editingVarIndex] = entry;
        else state.variables.static.push(entry);
    } else {
        const regexVal = document.getElementById("var-regex")?.value.trim() ?? "";
        const entry = {
            name,
            selector: document.getElementById("var-selector")?.value.trim() ?? "",
            domain: document.getElementById("var-domain")?.value.trim() ?? "",
            ...(regexVal ? { regex: regexVal } : {}),
        };
        if (editingVarIndex !== null) state.variables.custom_dynamic[editingVarIndex] = entry;
        else state.variables.custom_dynamic.push(entry);
    }
    await saveStorage({ variables: state.variables });
    notifySettingsUpdated();
    document.getElementById("variable-editor").classList.add("hidden");
    renderVariables();
    showToast("Variable saved ✓");
}

// ─── AUTO-FILL RULES ────────────────────────────────────────────────────────

/**
 * Find all open http(s) tabs whose URL matches the given urlPattern.
 */
async function findOpenTabsForCheck(urlPattern) {
    const allTabs = await chrome.tabs.query({});
    const httpTabs = allTabs.filter((tab) => tab.url && /^https?:\/\//.test(tab.url));
    return httpTabs.filter((tab) => urlPatternMatches(urlPattern, tab.url));
}

/**
 * "Check" flow for Auto-Fill Rules: shows a picker of every open tab whose
 * URL matches the rule's URL Pattern, so the user can pick exactly which
 * one to test the selector against.
 */
async function runAutofillCheckFlow({ selector, urlPattern, resultEl }) {
    if (!urlPattern || !urlPattern.trim()) {
        applySelectorCheckResult(resultEl, "warn", "⚠ Please fill in URL Pattern first");
        return;
    }
    if (!selector || !selector.trim()) {
        applySelectorCheckResult(resultEl, "warn", "⚠ Please fill in CSS Selector first");
        return;
    }

    applySelectorCheckResult(resultEl, "warn", `Looking for tabs matching <code>${escHtml(urlPattern)}</code>…`);

    let tabs;
    try {
        tabs = await findOpenTabsForCheck(urlPattern);
    } catch (e) {
        applySelectorCheckResult(resultEl, "fail", "⚠ Couldn't search open tabs.");
        return;
    }

    if (tabs.length === 0) {
        applySelectorCheckResult(resultEl, "fail", `❌ No open tab matches "${escHtml(urlPattern)}". Open the page and try again.`);
        return;
    }

    // Always show the picker (even for a single tab) — the user chooses,
    // rather than the flow silently auto-checking one and looking like
    // nothing happened if that tab turns out to be the wrong one.
    resultEl.classList.remove("hidden", "ok", "fail", "warn");
    resultEl.classList.remove("test-result");
    resultEl.innerHTML = `
      <div class="selector-check-tab-picker">
        <p class="field-hint" style="margin:0 0 4px 0">Pick an open tab to check this selector against:</p>
        ${tabs
            .map(
                (t, i) =>
                    `<button type="button" class="btn btn-sm btn-ghost autofill-check-tab-btn" data-tab-idx="${i}">${escHtml(
                        t.title || t.url || "Untitled tab"
                    )}</button>`
            )
            .join("")}
      </div>`;

    resultEl.querySelectorAll(".autofill-check-tab-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const tab = tabs[+btn.dataset.tabIdx];
            applySelectorCheckResult(resultEl, "warn", `Checking "${escHtml(tab.title || tab.url)}"…`);
            const result = await checkSelectorOnTab(tab.id, selector, null);
            renderSelectorCheckResult(resultEl, result);
        });
    });
}

function renderAutofillRules() {
    const tbody = document.getElementById("autofill-tbody");
    if (!tbody) return;
    const rules = state.autofill ?? [];

    if (rules.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="5" style="padding:14px 16px;color:var(--text-tertiary);font-size:12px">No rules yet.</td></tr>';
    } else {
        tbody.innerHTML = rules
            .map(
                (r) => `<tr data-id="${r.id}">
        <td><input class="table-input mono" data-field="urlPattern"
             value="${escHtml(r.urlPattern)}" placeholder="https://*.example.com/su/login" /></td>
        <td>
          <div style="display:flex;gap:6px;align-items:center">
            <input class="table-input mono" data-field="selector"
                 value="${escHtml(r.selector)}" placeholder="CSS selector" style="flex:1" />
            <button type="button" class="btn btn-sm btn-ghost btn-check-autofill" data-id="${r.id}"
                    title="Check this selector on an open tab">🔍</button>
          </div>
          <div class="selector-check-result hidden" id="autofill-check-result-${r.id}"></div>
        </td>
        <td>
          <div style="display:flex;gap:6px;align-items:center">
            <input type="password" class="table-input mono" data-field="value"
                 value="${escHtml(r.value)}" placeholder="Value" style="flex:1" />
            <button type="button" class="btn-icon btn-toggle-autofill-value" data-id="${r.id}"
                    title="Show/hide value">👁</button>
          </div>
        </td>
        <td><label class="toggle-wrap"><input type="checkbox" data-field="enabled" ${r.enabled ? "checked" : ""}><span class="toggle"></span></label></td>
        <td><button class="btn btn-sm btn-danger btn-del-autofill" data-id="${r.id}">Delete</button></td>
      </tr>`
            )
            .join("");
    }

    tbody.querySelectorAll('.table-input, input[type="checkbox"]').forEach((input) =>
        input.addEventListener("change", () => saveAutofillRow(input))
    );

    tbody.querySelectorAll(".btn-toggle-autofill-value").forEach((btn) => {
        btn.addEventListener("click", () => {
            const input = btn.closest("td").querySelector('input[data-field="value"]');
            if (!input) return;
            input.type = input.type === "password" ? "text" : "password";
        });
    });

    tbody.querySelectorAll(".btn-check-autofill").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const row = btn.closest("tr");
            const resultEl = document.getElementById(`autofill-check-result-${btn.dataset.id}`);
            if (!resultEl) return;
            await runAutofillCheckFlow({
                urlPattern: row.querySelector('input[data-field="urlPattern"]')?.value ?? "",
                selector: row.querySelector('input[data-field="selector"]')?.value ?? "",
                resultEl,
            });
        });
    });

    tbody.querySelectorAll(".btn-del-autofill").forEach((btn) =>
        btn.addEventListener("click", async () => {
            state.autofill = state.autofill.filter((r) => r.id !== btn.dataset.id);
            await saveStorage({ autofill: state.autofill });
            notifySettingsUpdated();
            renderAutofillRules();
            showToast("Rule deleted");
        })
    );

    document.getElementById("btn-add-autofill").onclick = addAutofillRow;
}

async function saveAutofillRow(input) {
    const id = input.closest("tr").dataset.id;
    const idx = state.autofill.findIndex((r) => r.id === id);
    if (idx === -1) return;
    const field = input.dataset.field;
    const val = input.type === "checkbox" ? input.checked : input.value.trim();
    state.autofill[idx][field] = field === "value" ? input.value : val;
    await saveStorage({ autofill: state.autofill });
    notifySettingsUpdated();
}

async function addAutofillRow() {
    state.autofill.push({
        id: generateId("af"),
        urlPattern: "",
        selector: "",
        value: "",
        enabled: true,
    });
    await saveStorage({ autofill: state.autofill });
    renderAutofillRules();
    document.querySelector("#autofill-tbody tr:last-child .table-input")?.focus();
}

// ─── WIDGET SETTINGS ──────────────────────────────────────────────────────

function populateWidgetSettings() {
    const w = state.widget;
    document
        .querySelectorAll(".theme-btn")
        .forEach((btn) => btn.classList.toggle("active", btn.dataset.theme === (w.theme ?? "dark")));

    const themeDef = THEME_DEFAULTS[w.theme] ?? THEME_DEFAULTS.dark;

    const widgetColor = w.widgetColor || themeDef.widgetColor;
    document.getElementById("widget-color-picker").value = widgetColor;
    document.getElementById("widget-color-hex").value = widgetColor;

    document.getElementById("border-color-picker").value = w.borderColor ?? "#1F1F21";
    document.getElementById("border-color-hex").value = w.borderColor ?? "#1F1F21";

    document.getElementById("opacity-slider").value = w.opacity ?? 100;
    document.getElementById("opacity-val").textContent = `${w.opacity ?? 100}%`;
    document.getElementById("collapsible-toggle").checked = w.collapsible ?? false;
    document.getElementById("work-with-buffer-toggle").checked = w.workWithBuffer ?? false;

    document.getElementById("accent-color-picker").value = w.accentColor ?? "#ffffff";
    document.getElementById("accent-color-hex").value = w.accentColor ?? "#ffffff";

    document.getElementById("ctx-desc-color-picker").value = w.contextTitleColor ?? "#ffffff";
    document.getElementById("ctx-desc-color-hex").value = w.contextTitleColor ?? "#ffffff";

    document.getElementById("context-button-bg-picker").value = w.contextButtonBg ?? "#8a8a8a";
    document.getElementById("context-button-bg-hex").value = w.contextButtonBg ?? "#8a8a8a";

    document.getElementById("active-tab-color-picker").value = w.activeTabColor ?? "#7F77DD";
    document.getElementById("active-tab-color-hex").value = w.activeTabColor ?? "#7F77DD";

    document.getElementById("inactive-tab-color-picker").value = w.inactiveTabColor ?? "#888888";
    document.getElementById("inactive-tab-color-hex").value = w.inactiveTabColor ?? "#888888";

    document.getElementById("button-hover-color-picker").value = w.buttonHoverColor ?? "#7F77DD";
    document.getElementById("button-hover-color-hex").value = w.buttonHoverColor ?? "#7F77DD";
    document.getElementById("button-title-color-picker").value = w.buttonTitleColor ?? "#ffffff";
    document.getElementById("button-title-color-hex").value = w.buttonTitleColor ?? "#ffffff";
    document.getElementById("lucide-icon-color-picker").value = w.lucideIconColor ?? "#ffffff";
    document.getElementById("lucide-icon-color-hex").value = w.lucideIconColor ?? "#ffffff";

    document
        .querySelectorAll(".orient-btn")
        .forEach((btn) => btn.classList.toggle("active", btn.dataset.orient === (w.orientation ?? "vertical")));
    toggleSizeRowsForOrientation(w.orientation ?? "vertical");

    document.getElementById("shell-width-slider").value = w.shellWidth ?? 55;
    document.getElementById("shell-width-val").textContent = `${w.shellWidth ?? 55}px`;
    document.getElementById("shell-height-slider").value = w.shellHeight ?? 73;
    document.getElementById("shell-height-val").textContent = `${w.shellHeight ?? 73}px`;
    document.getElementById("tab-thickness-slider").value = w.tabIndicatorThickness ?? 2;
    document.getElementById("tab-thickness-val").textContent = `${w.tabIndicatorThickness ?? 2}px`;

    syncShapeBtns("buttons_style.shape", w.buttons_style?.shape ?? "rounded");
    syncShapeBtns("buttons_style.size",  w.buttons_style?.size  ?? "small");
    document.getElementById("buttons-per-page").textContent = w.buttons_style?.buttonsPerPage ?? 3;
    document.getElementById("widget-enabled-toggle").checked = w.enabled ?? true;
    document.getElementById("allowed-domains").value = w.allowedDomains ?? "*.atlassian.net, *.atlassian.com";
}

function syncShapeBtns(target, value) {
    document
        .querySelectorAll(`.shape-btns[data-target="${target}"] .shape-btn`)
        .forEach((btn) => btn.classList.toggle("active", btn.dataset.val === value));
}

// Vertical Widget Width only applies in Vertical layout, Horizontal Widget
// Height only applies in Horizontal layout — hide whichever doesn't apply.
function toggleSizeRowsForOrientation(orientation) {
    document.getElementById("shell-width-row").style.display  = orientation === "horizontal" ? "none" : "";
    document.getElementById("shell-height-row").style.display = orientation === "horizontal" ? "" : "none";
}

function populateContextDisplay() {
    const ctx = state.context;
    const el = document.getElementById("context-display");
    el.innerHTML = ctx?.key
        ? `<span class="context-key">✓ ${escHtml(ctx.key)}</span><span class="context-title">${escHtml(
              (ctx.title ?? "").slice(0, 80)
          )}</span>`
        : '<span class="context-none">No task loaded</span>';
}

function setupWidgetListeners() {
    document.querySelectorAll(".theme-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            document.querySelectorAll(".theme-btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            state.widget.theme = btn.dataset.theme;

            // Prefill Widget Color with this theme's solid color
            const def = THEME_DEFAULTS[btn.dataset.theme] ?? THEME_DEFAULTS.dark;
            state.widget.widgetColor = def.widgetColor;
            document.getElementById("widget-color-picker").value = def.widgetColor;
            document.getElementById("widget-color-hex").value = def.widgetColor;
        })
    );

    // Generic helper for plain "picker + hex" color rows that write directly
    // to a top-level widget.* field — no Auto/reset behavior.
    function bindColorField(pickerId, hexId, widgetKey) {
        const picker = document.getElementById(pickerId);
        const hex = document.getElementById(hexId);
        picker.addEventListener("input", () => {
            hex.value = picker.value;
            state.widget[widgetKey] = picker.value;
        });
        hex.addEventListener("change", () => {
            if (/^#[0-9a-fA-F]{6}$/.test(hex.value)) {
                picker.value = hex.value;
                state.widget[widgetKey] = hex.value;
            }
        });
    }

    const wcp = document.getElementById("widget-color-picker"),
        wch = document.getElementById("widget-color-hex");
    wcp.addEventListener("input", () => {
        wch.value = wcp.value;
        state.widget.widgetColor = wcp.value;
    });
    wch.addEventListener("change", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(wch.value)) {
            wcp.value = wch.value;
            state.widget.widgetColor = wch.value;
        }
    });

    bindColorField("border-color-picker", "border-color-hex", "borderColor");
    bindColorField("accent-color-picker", "accent-color-hex", "accentColor");
    bindColorField("ctx-desc-color-picker", "ctx-desc-color-hex", "contextTitleColor");
    bindColorField("context-button-bg-picker", "context-button-bg-hex", "contextButtonBg");
    bindColorField("active-tab-color-picker", "active-tab-color-hex", "activeTabColor");
    bindColorField("inactive-tab-color-picker", "inactive-tab-color-hex", "inactiveTabColor");
    bindColorField("button-hover-color-picker", "button-hover-color-hex", "buttonHoverColor");
    bindColorField("button-title-color-picker", "button-title-color-hex", "buttonTitleColor");
    bindColorField("lucide-icon-color-picker",  "lucide-icon-color-hex",  "lucideIconColor");


    const slider = document.getElementById("opacity-slider");
    slider.addEventListener("input", () => {
        document.getElementById("opacity-val").textContent = `${slider.value}%`;
        state.widget.opacity = +slider.value;
    });

    const shellWidthSlider = document.getElementById("shell-width-slider");
    shellWidthSlider.addEventListener("input", () => {
        document.getElementById("shell-width-val").textContent = `${shellWidthSlider.value}px`;
        state.widget.shellWidth = +shellWidthSlider.value;
    });

    const shellHeightSlider = document.getElementById("shell-height-slider");
    shellHeightSlider.addEventListener("input", () => {
        document.getElementById("shell-height-val").textContent = `${shellHeightSlider.value}px`;
        state.widget.shellHeight = +shellHeightSlider.value;
    });

    const tabThicknessSlider = document.getElementById("tab-thickness-slider");
    tabThicknessSlider.addEventListener("input", () => {
        document.getElementById("tab-thickness-val").textContent = `${tabThicknessSlider.value}px`;
        state.widget.tabIndicatorThickness = +tabThicknessSlider.value;
    });

    document.getElementById("collapsible-toggle").addEventListener("change", (e) => {
        state.widget.collapsible = e.target.checked;
    });

    document.getElementById("widget-enabled-toggle").addEventListener("change", (e) => {
        state.widget.enabled = e.target.checked;
    });

    document.getElementById("work-with-buffer-toggle").addEventListener("change", (e) => {
        state.widget.workWithBuffer = e.target.checked;
    });

    document.querySelectorAll(".orient-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            document.querySelectorAll(".orient-btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            state.widget.orientation = btn.dataset.orient;
            state.widget.position = { x: null, y: null };
            toggleSizeRowsForOrientation(btn.dataset.orient);
        })
    );

    document.querySelectorAll(".shape-btns").forEach((group) =>
        group.querySelectorAll(".shape-btn").forEach((btn) =>
            btn.addEventListener("click", () => {
                group.querySelectorAll(".shape-btn").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                setNestedProp(state.widget, group.dataset.target, btn.dataset.val);
            })
        )
    );

    document.querySelectorAll(".counter-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            const displayId = "buttons-per-page";
            const display = document.getElementById(displayId);
            let val = +display.textContent;
            val = btn.dataset.action === "inc" ? Math.min(8, val + 1) : Math.max(3, val - 1);
            display.textContent = val;
            setNestedProp(state.widget, btn.dataset.target, val);
        })
    );

    document.getElementById("btn-reset-position").addEventListener("click", () => {
        state.widget.position = { x: null, y: null };
        showToast("Position reset ✓");
    });
    document.getElementById("btn-clear-context").addEventListener("click", async () => {
        await chrome.runtime.sendMessage({ type: "CLEAR_CONTEXT" });
        state.context = null;
        populateContextDisplay();
        showToast("Context cleared");
    });
    document.getElementById("btn-save-widget").addEventListener("click", async () => {
        state.widget.allowedDomains = document.getElementById("allowed-domains").value.trim();
        await saveStorage({ widget: state.widget });
        notifySettingsUpdated();
        showToast("Widget settings saved ✓");
    });
}

// ─── HOTKEY RECORDER ──────────────────────────────────────────────────────

function setupHotkeyRecorder() {
    const input = document.getElementById("tpl-hotkey");
    input.addEventListener("focus", () => {
        recordingHotkey = true;
        input.value = "";
        input.placeholder = "Press your hotkey…";
    });
    input.addEventListener("blur", () => {
        recordingHotkey = false;
        input.placeholder = "Click and press keys…";
    });
    input.addEventListener("keydown", (e) => {
        if (!recordingHotkey) return;
        e.preventDefault();
        const parts = [];
        if (e.ctrlKey) parts.push("Ctrl");
        if (e.altKey) parts.push("Alt");
        if (e.shiftKey) parts.push("Shift");
        if (e.metaKey) parts.push("Meta");
        if (!["Control", "Alt", "Shift", "Meta"].includes(e.key)) {
            // Use e.code for digit/letter keys — layout-independent (matches widget.js behaviour)
            const keyName = e.code.startsWith("Digit")
                ? e.code.replace("Digit", "")
                : e.code.startsWith("Key")
                ? e.code.replace("Key", "")
                : e.key.length === 1
                ? e.key.toUpperCase()
                : e.key;
            parts.push(keyName);
            input.value = parts.join("+");
            recordingHotkey = false;
            input.blur();
            updateHotkeyHint();
        }
    });
}

function updateHotkeyHint() {
    const hint = document.getElementById("hotkey-hint");
    const val = document.getElementById("tpl-hotkey")?.value;
    const isVisible = document.getElementById("tpl-show")?.checked ?? true;
    if (!hint) return;
    if (!val) {
        hint.textContent = "";
        hint.style.color = "";
        return;
    }
    // If "Show in widget" is OFF, the hotkey is also disabled — HOTKEY_FIRED
    // in service-worker.js filters on showInWidget !== false, so the hotkey
    // genuinely won't fire. Show a clear grey warning instead of "✓ Active".
    if (!isVisible) {
        hint.textContent = "⚠ Hotkey disabled — turn on Show in widget to activate";
        hint.style.color = "var(--text-tertiary)";
        return;
    }
    // FIX #5: the extension does not use chrome.commands so there are no true
    // "global" hotkeys. All hotkeys fire only when the widget is active on an
    // allowed domain. Show a neutral informational hint instead of the misleading
    // "global / local" wording.
    const conflict = state.templates.find((t) => t.hotkey === val && t.id !== editingTemplateId);
    if (conflict) {
        hint.textContent = `⚠ Already used by "${conflict.name}"`;
        hint.style.color = "var(--red, #e05252)";
    } else {
        hint.textContent = "✓ Active on allowed domains";
        hint.style.color = "var(--green)";
    }
}

// FIX #8: use module-scoped variable instead of window._importData to avoid
// polluting the global object and prevent other scripts from reading/tampering.
let _pendingImportData = null;

function setupBackupListeners() {
    document.getElementById("btn-export").addEventListener("click", async () => {
        const data = await loadStorage();
        downloadJSON(
            {
                version: "2.2",
                exportedAt: new Date().toISOString(),
                templates: data.templates,
                redirects: data.redirects,
                variables: data.variables,
                autofill: data.autofill,
                widget: {
                    enabled: data.widget.enabled,
                    orientation: data.widget.orientation,
                    allowedDomains: data.widget.allowedDomains,
                    theme: data.widget.theme,
                    widgetColor: data.widget.widgetColor,
                    borderColor: data.widget.borderColor,
                    accentColor: data.widget.accentColor,
                    contextTitleColor: data.widget.contextTitleColor,
                    contextButtonBg: data.widget.contextButtonBg,
                    activeTabColor: data.widget.activeTabColor,
                    inactiveTabColor: data.widget.inactiveTabColor,
                    buttonHoverColor: data.widget.buttonHoverColor,
                    buttonTitleColor: data.widget.buttonTitleColor,
                    lucideIconColor:  data.widget.lucideIconColor,
                    opacity: data.widget.opacity,
                    collapsible: data.widget.collapsible,
                    collapsed: data.widget.collapsed,
                    buttons_style: data.widget.buttons_style,
                },
            },
            "j-dock-backup.json"
        );
        showToast("Exported ✓");
    });

    const fileInput = document.getElementById("import-file-input");
    document.getElementById("btn-choose-file").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files[0];
        if (!file) return;
        document.getElementById("import-filename").textContent = file.name;
        try {
            _pendingImportData = JSON.parse(await file.text());
            const ver = _pendingImportData.version;
            const warn = document.getElementById("import-warning");
            if (ver && ver !== "2.2" && ver !== "2.1" && ver !== "2.0") {
                warn.textContent = `⚠ Version mismatch (${ver}). May still work.`;
                warn.classList.remove("hidden");
            } else warn.classList.add("hidden");
            document.getElementById("import-error").classList.add("hidden");
            document.getElementById("import-mode-block").classList.remove("hidden");
            document.getElementById("btn-import").disabled = false;
        } catch {
            document.getElementById("import-error").textContent = "❌ Cannot parse — invalid JSON.";
            document.getElementById("import-error").classList.remove("hidden");
            document.getElementById("import-mode-block").classList.add("hidden");
        }
    });

    document.getElementById("btn-import").addEventListener("click", async () => {
        const data = _pendingImportData,
            errEl = document.getElementById("import-error");
        const mode = document.querySelector('input[name="import-mode"]:checked').value;
        if (!data) return;
        if (mode === "merge") {
            const existHK = state.templates.filter((t) => t.hotkey).map((t) => ({ hk: t.hotkey, name: t.name }));
            const conflicts = (data.templates ?? [])
                .filter((t) => t.hotkey)
                .flatMap((t) => {
                    const clash = existHK.find((e) => e.hk === t.hotkey);
                    return clash && clash.name !== t.name ? [`"${t.hotkey}" (${clash.name} vs ${t.name})`] : [];
                });
            if (conflicts.length) {
                errEl.textContent = `❌ Hotkey conflict: ${conflicts.join("; ")}`;
                errEl.classList.remove("hidden");
                return;
            }
            const exIds = new Set(state.templates.map((t) => t.id));
            state.templates = [...state.templates, ...(data.templates ?? []).filter((t) => !exIds.has(t.id))];
            const exRIds = new Set(state.redirects.map((r) => r.id));
            state.redirects = [...state.redirects, ...(data.redirects ?? []).filter((r) => !exRIds.has(r.id))];
            if (data.variables?.static) {
                const exN = new Set(state.variables.static.map((v) => v.name));
                state.variables.static = [
                    ...state.variables.static,
                    ...data.variables.static.filter((v) => !exN.has(v.name)),
                ];
            }
            if (data.variables?.custom_dynamic) {
                const exN = new Set(state.variables.custom_dynamic.map((v) => v.name));
                state.variables.custom_dynamic = [
                    ...state.variables.custom_dynamic,
                    ...data.variables.custom_dynamic.filter((v) => !exN.has(v.name)),
                ];
            }
            const exAIds = new Set(state.autofill.map((r) => r.id));
            state.autofill = [...state.autofill, ...(data.autofill ?? []).filter((r) => !exAIds.has(r.id))];
        } else {
            // FIX #9: validate redirect URLs on replace-import — block javascript: / data: schemes
            state.templates = data.templates ?? state.templates;
            state.redirects = (data.redirects ?? state.redirects).map((r) => ({
                ...r,
                url: sanitizeImportUrl(r.url),
            }));
            state.variables = data.variables ?? state.variables;
            state.autofill = data.autofill ?? state.autofill;
            // Builtin vars are owned by the extension, not the user —
            // always merge imported builtin with current defaults so new
            // builtins added in later versions (e.g. jira_ac) are never lost.
            if (state.variables?.builtin) {
                const importedBuiltinNames = new Set(state.variables.builtin.map(v => v.name));
                const missingDefaults = DEFAULT_VARIABLES.builtin.filter(v => !importedBuiltinNames.has(v.name));
                if (missingDefaults.length) {
                    state.variables.builtin = [...state.variables.builtin, ...missingDefaults];
                }
            } else {
                state.variables = { ...DEFAULT_VARIABLES, ...state.variables };
            }
            if (data.widget) {
                const importedWidget = { ...data.widget };
                // Old backups (pre-Widget Color feature) won't have widgetColor —
                // prefill it from the imported theme instead of the dark default.
                if (importedWidget.widgetColor === undefined && importedWidget.theme && THEME_DEFAULTS[importedWidget.theme]) {
                    importedWidget.widgetColor = THEME_DEFAULTS[importedWidget.theme].widgetColor;
                }
                state.widget = migrateWidgetDefaults({
                    ...DEFAULT_WIDGET,
                    ...importedWidget,
                    buttons_style: { ...DEFAULT_WIDGET.buttons_style, ...(importedWidget.buttons_style ?? {}) },
                });
            }
        }
        await saveStorage({
            templates: state.templates,
            redirects: state.redirects,
            variables: state.variables,
            widget: state.widget,
            autofill: state.autofill,
        });
        notifySettingsUpdated();
        renderTemplates();
        renderRedirects();
        renderVariables();
        renderAutofillRules();
        populateWidgetSettings();
        errEl.classList.add("hidden");
        document.getElementById("import-mode-block").classList.add("hidden");
        document.getElementById("import-filename").textContent = "No file selected";
        fileInput.value = "";
        _pendingImportData = null;
        showToast(`Import (${mode}) ✓`);
    });
}

// ─── Helpers ──────────────────────────────────────────────────────────────

// FIX #9: strip unsafe URL schemes (javascript:, data:, vbscript:) from imported redirects
function sanitizeImportUrl(url) {
    if (!url) return "";
    try {
        const u = new URL(url.startsWith("http") ? url : "https://" + url);
        if (u.protocol === "http:" || u.protocol === "https:") return u.href;
    } catch (_) {}
    return "";
}

function escHtml(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
// Mirrors content/widget.js's sanitizeAttrValue — used by renderLucideSvg's
// fallback SVG-string builder (Method 2) to keep the two icon renderers consistent.
function sanitizeAttrValue(v) {
    return String(v ?? "").replace(/['"<>&]/g, (c) => ({
        "'": "&#39;", '"': "&quot;", "<": "&lt;", ">": "&gt;", "&": "&amp;"
    }[c]));
}
function getDomain(url) {
    try {
        return new URL(url.startsWith("http") ? url : "https://" + url).hostname;
    } catch {
        return "";
    }
}
function downloadJSON(data, filename) {
    const a = Object.assign(document.createElement("a"), {
        href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })),
        download: filename,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function setNestedProp(obj, path, value) {
    const parts = path.split(".");
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]]) cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
}
async function notifySettingsUpdated() {
    try {
        await chrome.runtime.sendMessage({ type: "SETTINGS_UPDATED" });
    } catch (_) {}
}
