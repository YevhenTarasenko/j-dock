// options/options.js — standalone, no ES module imports

// ─── Inline defaults (duplicated from storage-schema to avoid import issues) ──

const DEFAULT_VARIABLES = {
    builtin: [
        {
            name: "jira_title",
            selector:
                'h1[data-testid="issue-title"], h1[data-testid="issue.views.issue-base.foundation.summary.heading"]',
            domain: "*.atlassian.net",
            description: "Jira issue title",
        },
        {
            name: "jira_desc",
            selector: '[data-testid="issue.views.field.rich-text.description"]',
            domain: "*.atlassian.net",
            description: "Jira description",
        },
    ],
    custom_dynamic: [],
    static: [
        { name: "my_name", value: "" },
        { name: "team_name", value: "" },
        { name: "response_language", value: "English" },
    ],
};

const DEFAULT_WIDGET = {
    orientation: "vertical",
    position: { x: null, y: null },
    locked: false,
    activeTab: 0,
    theme: "dark",
    accentColor: "#ffffff",
    contextButtonBg: "#8a8a8a",
    contextButtonText: "#ffffff",
    opacity: 100,
    allowedDomains: "*.atlassian.net, *.atlassian.com",
    prompts_style: {
        shape: "rounded",
        background: "transparent",
        customBg: "",
        accentColor: "#7F77DD",
        size: "small",
        buttonsPerPage: 3,
    },
    redirector_style: {
        shape: "rounded",
        background: "transparent",
        customBg: "",
        accentColor: "#DC5050",
        size: "small",
        buttonsPerPage: 3,
    },
};
const LEGACY_ALLOWED_DOMAINS = "*.atlassian.net, *.rovo.ai";

function migrateWidgetDefaults(widget) {
    if (widget.accentColor === "#7F77DD") widget.accentColor = DEFAULT_WIDGET.accentColor;
    if (widget.opacity === 90) widget.opacity = DEFAULT_WIDGET.opacity;
    if (widget.allowedDomains === LEGACY_ALLOWED_DOMAINS) widget.allowedDomains = DEFAULT_WIDGET.allowedDomains;

    if (widget.prompts_style?.size === "medium") widget.prompts_style.size = DEFAULT_WIDGET.prompts_style.size;

    if (widget.redirector_style?.background === "accent")
        widget.redirector_style.background = DEFAULT_WIDGET.redirector_style.background;
    if (widget.redirector_style?.size === "medium") widget.redirector_style.size = DEFAULT_WIDGET.redirector_style.size;

    return widget;
}

const DEFAULT_TEMPLATES = [
    {
        id: "tpl-1",
        name: "Checklist",
        icon: "📋",
        hotkey: "Alt+1",
        prompt: "Generate a QA checklist for:\n\nTask: {{jira_title}}\nURL: {{jira_url}}\n\nAC:\n{{jira_ac}}",
        showInWidget: true,
        order: 0,
    },
    {
        id: "tpl-2",
        name: "Bug Report",
        icon: "🐛",
        hotkey: "Alt+2",
        prompt: "Create a bug report for:\n\nTask: {{jira_title}}\nURL: {{jira_url}}",
        showInWidget: true,
        order: 1,
    },
    {
        id: "tpl-3",
        name: "Test Cases",
        icon: "🔍",
        hotkey: "Alt+3",
        prompt: "Generate test cases for:\n\nTask: {{jira_title}}\n\nAC:\n{{jira_ac}}",
        showInWidget: true,
        order: 2,
    },
    {
        id: "tpl-4",
        name: "Risk Analysis",
        icon: "🚀",
        hotkey: "Alt+4",
        prompt: "Analyze QA risks for:\n\nTask: {{jira_title}}\nURL: {{jira_url}}\n\nDesc:\n{{jira_desc}}",
        showInWidget: true,
        order: 3,
    },
];

const DEFAULT_REDIRECTS = [
    {
        id: "red-1",
        title: "Jenkins",
        url: "https://jenkins.example.com",
        icon: "",
        showInWidget: true,
        order: 0,
    },
    {
        id: "red-2",
        title: "Kibana",
        url: "https://kibana.example.com",
        icon: "",
        showInWidget: true,
        order: 1,
    },
];

const DEFAULT_CONTEXT = {
    url: "",
    key: "",
    title: "",
    desc: "",
    ac: "",
    loadedAt: null,
};

function generateId(prefix = "id") {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function loadStorage() {
    const data = await chrome.storage.local.get(["templates", "redirects", "variables", "widget", "context"]);
    const storedWidget = data.widget ?? {};
    const widget = migrateWidgetDefaults({
        ...DEFAULT_WIDGET,
        ...storedWidget,
        prompts_style: { ...DEFAULT_WIDGET.prompts_style, ...(storedWidget.prompts_style ?? {}) },
        redirector_style: { ...DEFAULT_WIDGET.redirector_style, ...(storedWidget.redirector_style ?? {}) },
    });

    return {
        templates: data.templates ?? DEFAULT_TEMPLATES,
        redirects: data.redirects ?? DEFAULT_REDIRECTS,
        variables: data.variables ?? DEFAULT_VARIABLES,
        widget,
        context: data.context ?? DEFAULT_CONTEXT,
    };
}

async function saveStorage(partial) {
    await chrome.storage.local.set(partial);
}

// ─── State ────────────────────────────────────────────────────────────────

let state = {
    templates: [],
    redirects: [],
    variables: { builtin: [], custom_dynamic: [], static: [] },
    widget: { ...DEFAULT_WIDGET },
    context: null,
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
        if (!state.widget.prompts_style) state.widget.prompts_style = DEFAULT_WIDGET.prompts_style;
        if (!state.widget.redirector_style) state.widget.redirector_style = DEFAULT_WIDGET.redirector_style;

        setupNav();
        renderTemplates();
        renderRedirects();
        renderVariables();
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
    const hotkeyTpls = sorted.filter((t) => t.hotkey);

    if (sorted.length === 0) {
        list.innerHTML =
            '<div style="padding:20px 16px;color:var(--text-tertiary);font-size:13px">No templates yet. Click "+ Add Template" to create one.</div>';
    } else {
        list.innerHTML = sorted
            .map((tpl) => {
                const hkIdx = hotkeyTpls.indexOf(tpl);
                const isGlobal = tpl.hotkey && hkIdx < 4;
                const hkBadge = tpl.hotkey
                    ? `<span class="badge badge-hotkey">${tpl.hotkey}</span>
           <span class="badge ${isGlobal ? "badge-global" : "badge-local"}" title="${
                          isGlobal ? "Works on any website" : "Allowed domains only"
                      }">${isGlobal ? "🌐" : "📄"}</span>`
                    : '<span class="badge">No hotkey</span>';
                const wBadge = tpl.showInWidget
                    ? '<span class="badge badge-in-widget">In widget</span>'
                    : '<span class="badge badge-hidden">Hidden</span>';

                return `<div class="tpl-row" data-id="${tpl.id}" draggable="true">
        <span class="tpl-drag" title="Drag to reorder">⠿</span>
        <div class="tpl-info">
          <div class="tpl-name">${tpl.icon} ${escHtml(tpl.name)}</div>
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
    document.getElementById("tpl-icon-btn").textContent = tpl?.icon ?? "📋";
    document.getElementById("tpl-icon-val").value = tpl?.icon ?? "📋";
    document.getElementById("tpl-name").value = tpl?.name ?? "";
    document.getElementById("tpl-prompt").value = tpl?.prompt ?? "";
    document.getElementById("tpl-hotkey").value = tpl?.hotkey ?? "";
    document.getElementById("tpl-show").checked = tpl?.showInWidget ?? true;
    document.getElementById("btn-tpl-delete").style.display = tpl ? "" : "none";
    updateHotkeyHint();
    populateVariablesBar();
    const editor = document.getElementById("template-editor");
    editor.classList.remove("hidden");
    editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
    if (e.target.id === "tpl-icon-btn") {
        const emoji = prompt("Enter an emoji:", e.target.textContent);
        if (emoji?.trim()) {
            document.getElementById("tpl-icon-btn").textContent = emoji.trim();
            document.getElementById("tpl-icon-val").value = emoji.trim();
        }
    }
});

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
            const faviconSrc = `https://www.google.com/s2/favicons?domain=${domain}&sz=16`;
            const iconCell = r.icon
                ? `<span style="font-size:18px;line-height:1">${r.icon}</span>`
                : `<img class="favicon-img" src="${faviconSrc}" onerror="this.style.display='none'" alt="" />`;

            return `<tr data-id="${r.id}" draggable="true">
      <td><span class="drag-handle">⠿</span></td>
      <td><input class="table-input" data-field="title" value="${escHtml(r.title)}" placeholder="Title" /></td>
      <td class="col-url"><input class="table-input mono" data-field="url" value="${escHtml(
          r.url
      )}" placeholder="https://…" /></td>
      <td>
        <div class="favicon-cell">${iconCell}
          <span class="favicon-label">${r.icon ? "custom" : "auto-load"}</span>
        </div>
        <input class="table-input" data-field="icon" value="${escHtml(r.icon)}"
               placeholder="custom emoji" style="font-size:14px;margin-top:4px" />
      </td>
      <td><label class="toggle-wrap"><input type="checkbox" data-field="showInWidget" ${
          r.showInWidget ? "checked" : ""
      }><span class="toggle"></span></label></td>
      <td><button class="btn btn-sm btn-danger btn-del-redirect" data-id="${r.id}">Delete</button></td>
    </tr>`;
        })
        .join("");

    tbody
        .querySelectorAll('.table-input, input[type="checkbox"]')
        .forEach((input) => input.addEventListener("change", () => saveRedirectRow(input)));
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
        tbody.innerHTML = allRows
            .map((v) => {
                const resetBtn = v.isBuiltin
                    ? `<button class="btn btn-sm btn-ghost btn-reset-var" data-bidx="${v.builtinIdx}">&#x21BA; Reset</button>`
                    : "";
                const regexCell = v.isBuiltin
                    ? `<td style="color:var(--text-tertiary);font-size:11px;padding-left:8px">—</td>`
                    : `<td><input class="table-input mono"
             data-type="custom"
             data-idx="${v.customIdx}"
             data-field="regex"
             value="${escHtml(v.regex ?? "")}"
             placeholder="e.g. [a-zA-Z]+-[A-Z]+-\\d+" /></td>`;
                return `<tr>
        <td><span class="badge badge-hotkey">{{${v.name}}}</span></td>
        <td><input class="table-input mono"
             data-type="${v.isBuiltin ? "builtin" : "custom"}"
             data-idx="${v.isBuiltin ? v.builtinIdx : v.customIdx}"
             data-field="selector"
             value="${escHtml(v.selector)}"
             placeholder="CSS selector" /></td>
        <td><input class="table-input"
             data-type="${v.isBuiltin ? "builtin" : "custom"}"
             data-idx="${v.isBuiltin ? v.builtinIdx : v.customIdx}"
             data-field="domain"
             value="${escHtml(v.domain)}"
             placeholder="*.atlassian.net" /></td>
        ${regexCell}
        <td>
          <div style="display:flex;gap:6px">
            ${resetBtn}
            <button class="btn btn-sm btn-danger btn-del-var"
                    data-bidx="${v.isBuiltin ? v.builtinIdx : ""}"
                    data-cidx="${v.isBuiltin ? "" : v.customIdx}"
                    data-is-builtin="${v.isBuiltin}">Delete</button>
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
                if (type === "builtin") state.variables.builtin[idx][field] = input.value.trim();
                else state.variables.custom_dynamic[idx][field] = input.value.trim();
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
        <td><span class="badge badge-hotkey">{{${v.name}}}</span></td>
        <td><input class="table-input" data-sidx="${i}" value="${escHtml(v.value)}" placeholder="Value" /></td>
        <td><button class="btn btn-sm btn-danger btn-del-static" data-idx="${i}">Delete</button></td>
      </tr>`
                  )
                  .join("");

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
        <input type="text" class="field-input field-mono" id="var-name" value="${
            existing?.name ?? ""
        }" placeholder="my_variable" />
      </div>
      <div class="field-group">
        <label class="field-label">Value</label>
        <input type="text" class="field-input" id="var-value" value="${
            existing?.value ?? ""
        }" placeholder="Your value" />
      </div>`;
    } else {
        body.innerHTML = `
      <div class="field-group">
        <label class="field-label">Variable name</label>
        <input type="text" class="field-input field-mono" id="var-name" value="${
            existing?.name ?? ""
        }" placeholder="my_variable" />
      </div>
      <div class="field-group">
        <label class="field-label">CSS Selector</label>
        <input type="text" class="field-input field-mono" id="var-selector" value="${
            existing?.selector ?? ""
        }" placeholder="h1[data-testid='title']" />
        <p class="field-hint">Tip: DevTools → right-click element → Copy → Copy selector</p>
        <p class="field-hint" style="margin-top:4px;color:var(--text-tertiary)">💡 To verify: open DevTools on your Jira page and run <code>document.querySelector('your-selector')</code> in the Console.</p>
      </div>
      <div class="field-group">
        <label class="field-label">Regex <span style="font-weight:400;opacity:0.6">(optional)</span></label>
        <input type="text" class="field-input field-mono" id="var-regex" value="${
            existing?.regex ?? ""
        }" placeholder="e.g. [a-zA-Z]+-[A-Z]+-\\d+" />
        <p class="field-hint">If set, extracts the first match (or first capture group) from the element text. Leave empty to use full text.</p>
      </div>
      <div class="field-group">
        <label class="field-label">Domain</label>
        <input type="text" class="field-input" id="var-domain" value="${
            existing?.domain ?? ""
        }" placeholder="*.atlassian.net" />
      </div>`;
    }

    editor.classList.remove("hidden");
    editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
    document.getElementById("btn-var-cancel").onclick = () => editor.classList.add("hidden");
    document.getElementById("btn-var-editor-close").onclick = () => editor.classList.add("hidden");
    document.getElementById("btn-var-save").onclick = saveVarEditor;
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

// ─── WIDGET SETTINGS ──────────────────────────────────────────────────────

function populateWidgetSettings() {
    const w = state.widget;
    document
        .querySelectorAll(".theme-btn")
        .forEach((btn) => btn.classList.toggle("active", btn.dataset.theme === (w.theme ?? "dark")));
    document.getElementById("accent-color-picker").value = w.accentColor ?? "#ffffff";
    document.getElementById("accent-color-hex").value = w.accentColor ?? "#ffffff";
    document.getElementById("context-button-bg-picker").value = w.contextButtonBg ?? "#8a8a8a";
    document.getElementById("context-button-bg-hex").value = w.contextButtonBg ?? "#8a8a8a";
    document.getElementById("context-button-text-picker").value = w.contextButtonText ?? "#ffffff";
    document.getElementById("context-button-text-hex").value = w.contextButtonText ?? "#ffffff";
    document.getElementById("opacity-slider").value = w.opacity ?? 100;
    document.getElementById("opacity-val").textContent = `${w.opacity ?? 100}%`;
    document
        .querySelectorAll(".orient-btn")
        .forEach((btn) => btn.classList.toggle("active", btn.dataset.orient === (w.orientation ?? "vertical")));
    syncShapeBtns("prompts_style.shape", w.prompts_style?.shape ?? "rounded");
    syncShapeBtns("prompts_style.background", w.prompts_style?.background ?? "transparent");
    syncBackgroundColorRows("prompts_style", w.prompts_style?.background ?? "transparent");
    document.getElementById("prompts-accent-picker") &&
        (document.getElementById("prompts-accent-picker").value = w.prompts_style?.accentColor ?? "#7F77DD");
    document.getElementById("prompts-accent-hex") &&
        (document.getElementById("prompts-accent-hex").value = w.prompts_style?.accentColor ?? "#7F77DD");
    if (w.prompts_style?.customBg) {
        const pcp = document.getElementById("prompts-custom-picker");
        const pch = document.getElementById("prompts-custom-hex");
        if (pcp) pcp.value = w.prompts_style.customBg;
        if (pch) pch.value = w.prompts_style.customBg;
    }
    syncShapeBtns("prompts_style.size", w.prompts_style?.size ?? "small");
    document.getElementById("prompts-per-page").textContent = w.prompts_style?.buttonsPerPage ?? 3;
    syncShapeBtns("redirector_style.shape", w.redirector_style?.shape ?? "rounded");
    syncShapeBtns("redirector_style.background", w.redirector_style?.background ?? "transparent");
    syncBackgroundColorRows("redirector_style", w.redirector_style?.background ?? "transparent");
    syncShapeBtns("redirector_style.size", w.redirector_style?.size ?? "small");
    document.getElementById("redirects-per-page").textContent = w.redirector_style?.buttonsPerPage ?? 3;
    document.getElementById("red-accent-picker").value = w.redirector_style?.accentColor ?? "#DC5050";
    document.getElementById("red-accent-hex").value = w.redirector_style?.accentColor ?? "#DC5050";
    if (w.redirector_style?.customBg) {
        const rcp = document.getElementById("redirector-custom-picker");
        const rch = document.getElementById("redirector-custom-hex");
        if (rcp) rcp.value = w.redirector_style.customBg;
        if (rch) rch.value = w.redirector_style.customBg;
    }
    document.getElementById("allowed-domains").value = w.allowedDomains ?? "*.atlassian.net, *.atlassian.com";
}

function syncShapeBtns(target, value) {
    document
        .querySelectorAll(`.shape-btns[data-target="${target}"] .shape-btn`)
        .forEach((btn) => btn.classList.toggle("active", btn.dataset.val === value));
}

function syncBackgroundColorRows(target, background) {
    const prefix = target === "prompts_style" ? "prompts" : "redirector";
    document.getElementById(`${prefix}-custom-color-row`)?.classList.toggle("hidden", background !== "custom");
    document.getElementById(`${prefix}-accent-color-row`)?.classList.toggle("hidden", background !== "accent");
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
        })
    );

    const picker = document.getElementById("accent-color-picker"),
        hex = document.getElementById("accent-color-hex");
    picker.addEventListener("input", () => {
        hex.value = picker.value;
        state.widget.accentColor = picker.value;
    });
    hex.addEventListener("change", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(hex.value)) {
            picker.value = hex.value;
            state.widget.accentColor = hex.value;
        }
    });

    const cbp = document.getElementById("context-button-bg-picker"),
        cbh = document.getElementById("context-button-bg-hex");
    cbp.addEventListener("input", () => {
        cbh.value = cbp.value;
        state.widget.contextButtonBg = cbp.value;
    });
    cbh.addEventListener("change", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(cbh.value)) {
            cbp.value = cbh.value;
            state.widget.contextButtonBg = cbh.value;
        }
    });

    const ctp = document.getElementById("context-button-text-picker"),
        cth = document.getElementById("context-button-text-hex");
    ctp.addEventListener("input", () => {
        cth.value = ctp.value;
        state.widget.contextButtonText = ctp.value;
    });
    cth.addEventListener("change", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(cth.value)) {
            ctp.value = cth.value;
            state.widget.contextButtonText = cth.value;
        }
    });

    const rp = document.getElementById("red-accent-picker"),
        rh = document.getElementById("red-accent-hex");
    rp.addEventListener("input", () => {
        rh.value = rp.value;
        state.widget.redirector_style.accentColor = rp.value;
    });
    rh.addEventListener("change", () => {
        if (/^#[0-9a-fA-F]{6}$/.test(rh.value)) {
            rp.value = rh.value;
            state.widget.redirector_style.accentColor = rh.value;
        }
    });

    const slider = document.getElementById("opacity-slider");
    slider.addEventListener("input", () => {
        document.getElementById("opacity-val").textContent = `${slider.value}%`;
        state.widget.opacity = +slider.value;
    });

    document.querySelectorAll(".orient-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            document.querySelectorAll(".orient-btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            state.widget.orientation = btn.dataset.orient;
            state.widget.position = { x: null, y: null };
        })
    );

    document.querySelectorAll(".shape-btns").forEach((group) =>
        group.querySelectorAll(".shape-btn").forEach((btn) =>
            btn.addEventListener("click", () => {
                group.querySelectorAll(".shape-btn").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");
                setNestedProp(state.widget, group.dataset.target, btn.dataset.val);
                if (group.dataset.target.endsWith(".background")) {
                    syncBackgroundColorRows(group.dataset.target.replace(".background", ""), btn.dataset.val);
                }
            })
        )
    );

    // Prompts accent color
    const pap = document.getElementById("prompts-accent-picker");
    const pah = document.getElementById("prompts-accent-hex");
    if (pap && pah) {
        pap.addEventListener("input", () => {
            pah.value = pap.value;
            if (!state.widget.prompts_style) state.widget.prompts_style = {};
            state.widget.prompts_style.accentColor = pap.value;
        });
        pah.addEventListener("change", () => {
            if (/^#[0-9a-fA-F]{6}$/.test(pah.value)) {
                pap.value = pah.value;
                if (!state.widget.prompts_style) state.widget.prompts_style = {};
                state.widget.prompts_style.accentColor = pah.value;
            }
        });
    }

    // Prompts custom bg color pickers
    const pcp = document.getElementById("prompts-custom-picker");
    const pch = document.getElementById("prompts-custom-hex");
    if (pcp && pch) {
        pcp.addEventListener("input", () => {
            pch.value = pcp.value;
            if (!state.widget.prompts_style) state.widget.prompts_style = {};
            state.widget.prompts_style.customBg = pcp.value;
        });
        pch.addEventListener("change", () => {
            if (/^#[0-9a-fA-F]{6}$/.test(pch.value)) {
                pcp.value = pch.value;
                if (!state.widget.prompts_style) state.widget.prompts_style = {};
                state.widget.prompts_style.customBg = pch.value;
            }
        });
    }

    // Redirector custom bg color pickers
    const rcp = document.getElementById("redirector-custom-picker");
    const rch = document.getElementById("redirector-custom-hex");
    if (rcp && rch) {
        rcp.addEventListener("input", () => {
            rch.value = rcp.value;
            if (!state.widget.redirector_style) state.widget.redirector_style = {};
            state.widget.redirector_style.customBg = rcp.value;
        });
        rch.addEventListener("change", () => {
            if (/^#[0-9a-fA-F]{6}$/.test(rch.value)) {
                rcp.value = rch.value;
                if (!state.widget.redirector_style) state.widget.redirector_style = {};
                state.widget.redirector_style.customBg = rch.value;
            }
        });
    }

    document.querySelectorAll(".counter-btn").forEach((btn) =>
        btn.addEventListener("click", () => {
            const displayId = btn.dataset.target.includes("prompts") ? "prompts-per-page" : "redirects-per-page";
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
    if (!hint) return;
    if (!val) {
        hint.textContent = "";
        return;
    }
    const used = state.templates.filter((t) => t.hotkey && t.id !== editingTemplateId).length;
    hint.textContent =
        used < 4 ? "🌐 Will be registered globally (any website)" : "📄 Local only (Jira/Rovo) — global slots full";
    hint.style.color = used < 4 ? "var(--green)" : "var(--text-tertiary)";
}

// ─── BACKUP ───────────────────────────────────────────────────────────────

function setupBackupListeners() {
    document.getElementById("btn-export").addEventListener("click", async () => {
        const data = await loadStorage();
        downloadJSON(
            {
                version: "2.1",
                exportedAt: new Date().toISOString(),
                templates: data.templates,
                redirects: data.redirects,
                variables: data.variables,
                widget: {
                    orientation: data.widget.orientation,
                    allowedDomains: data.widget.allowedDomains,
                    theme: data.widget.theme,
                    accentColor: data.widget.accentColor,
                    opacity: data.widget.opacity,
                    prompts_style: data.widget.prompts_style,
                    redirector_style: data.widget.redirector_style,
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
            window._importData = JSON.parse(await file.text());
            const ver = window._importData.version;
            const warn = document.getElementById("import-warning");
            if (ver && ver !== "2.1" && ver !== "2.0") {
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
        const data = window._importData,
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
        } else {
            state.templates = data.templates ?? state.templates;
            state.redirects = data.redirects ?? state.redirects;
            state.variables = data.variables ?? state.variables;
            if (data.widget) state.widget = { ...DEFAULT_WIDGET, ...data.widget };
        }
        await saveStorage({
            templates: state.templates,
            redirects: state.redirects,
            variables: state.variables,
            widget: state.widget,
        });
        notifySettingsUpdated();
        renderTemplates();
        renderRedirects();
        renderVariables();
        populateWidgetSettings();
        errEl.classList.add("hidden");
        document.getElementById("import-mode-block").classList.add("hidden");
        document.getElementById("import-filename").textContent = "No file selected";
        fileInput.value = "";
        window._importData = null;
        showToast(`Import (${mode}) ✓`);
    });
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function escHtml(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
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
