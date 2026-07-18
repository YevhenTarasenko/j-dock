// storage-schema.js
// Single source of truth for all default values and storage keys.
// Imported by both service-worker and options page.

export const STORAGE_KEYS = {
    TEMPLATES: "templates",
    REDIRECTS: "redirects",
    VARIABLES: "variables",
    WIDGET: "widget",
    CONTEXT: "context",
    AUTOFILL: "autofill",
};

export const DEFAULT_TEMPLATES = [
    {
        id: "tpl-1",
        name: "Checklist",
        icon: "📋",
        hotkey: "Alt+1",
        prompt: "Generate a detailed QA checklist for the following task:\n\nTask: {{jira_title}}\nURL: {{jira_url}}\n\nAcceptance Criteria:\n{{jira_ac}}\n\nDescription:\n{{jira_desc}}",
        showInWidget: true,
        order: 0,
    },
    {
        id: "tpl-2",
        name: "Bug Report",
        icon: "🐛",
        hotkey: "Alt+2",
        prompt: "Create a bug report template for:\n\nTask: {{jira_title}}\nURL: {{jira_url}}\n\n**Steps to Reproduce:**\n1. \n\n**Expected Result:**\n\n**Actual Result:**\n\n**Environment:**",
        showInWidget: true,
        order: 1,
    },
    {
        id: "tpl-3",
        name: "Test Cases",
        icon: "🔍",
        hotkey: "Alt+3",
        prompt: "Generate test cases for:\n\nTask: {{jira_title}}\nURL: {{jira_url}}\n\nAcceptance Criteria:\n{{jira_ac}}",
        showInWidget: true,
        order: 2,
    },
    {
        id: "tpl-4",
        name: "Risk Analysis",
        icon: "🚀",
        hotkey: "Alt+4",
        prompt: "Analyze QA risks for:\n\nTask: {{jira_title}}\nURL: {{jira_url}}\n\nDescription:\n{{jira_desc}}",
        showInWidget: true,
        order: 3,
    },
];

export const DEFAULT_REDIRECTS = [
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

export const DEFAULT_VARIABLES = {
    // Builtin selectors — user can edit selector but not name/delete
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
            description: "Jira issue description",
        },
        {
            name: "jira_ac",
            selector: '[data-testid*="AcceptanceCriteria"] .ProseMirror',
            domain: "*.atlassian.net",
            description: "Jira acceptance criteria",
        },
    ],
    // User-defined dynamic variables with CSS selectors
    // Each entry: { name, selector, domain, regex? }
    // regex (optional): if set, extracts first match from element text instead of full innerText
    custom_dynamic: [],
    // User-defined static variables (key-value)
    static: [
        { name: "my_name", value: "" },
        { name: "team_name", value: "" },
        { name: "response_language", value: "English" },
    ],
};

export const DEFAULT_WIDGET = {
    enabled: true, // master on/off for the floating widget — independent of allowedDomains and of Auto-Fill Rules
    orientation: "vertical", // 'vertical' | 'horizontal'
    position: { x: null, y: null },
    locked: false,
    activeTab: 0, // 0 = Prompts, 1 = Links
    theme: "dark", // 'dark'|'light'|'purple'|'red'|'green'
    shellWidth: 55, // vertical-orientation widget width, px (45-90)
    shellHeight: 73, // horizontal-orientation widget height, px (50-100)
    tabIndicatorThickness: 2, // Prompts/Links switch dash thickness, px (2-8)
    widgetColor: "#1F1F21", // solid background color of the widget shell
    borderColor: "#1F1F21", // shell border + all internal separators
    accentColor: "#ffffff", // Get Context Title Accent Color — issue key + Get Context button text
    contextDescriptionColor: "#ffffff", // DEPRECATED — see contextTitleColor (kept only for migration of old configs)
    contextTitleColor: "#ffffff", // issue title text color (was mislabeled "description" — desc is never shown in the widget)
    contextButtonBg: "#8a8a8a",
    activeTabColor: "#7F77DD", // selected indicator strip in the Prompts/Links switcher
    inactiveTabColor: "#888888", // unselected indicator strip
    buttonHoverColor: "#7F77DD", // hover border color for Prompt/Link buttons
    buttonTitleColor: "#ffffff", // button title color
    lucideIconColor:  "#ffffff", // Lucide SVG icon color
    workWithBuffer: false, // copy context/prompt to clipboard automatically
    collapsible: false, // enable collapse-to-button mode
    collapsed: false, // current collapsed state (persisted)
    collapseAnchor: "start", // "start" (top/left) | "end" (bottom/right) — which widget edge the
                              // collapsed button last touched, so re-collapsing returns it to the
                              // same spot instead of jumping to the opposite edge
    opacity: 100, // widget transparency, 20-100 (%)
    allowedDomains: "*.atlassian.net, *.atlassian.com",
    buttons_style: {
        shape: "rounded",
        size: "small",
        buttonsPerPage: 3,
    },
    // Legacy — kept for migration only
    prompts_style: undefined,
    redirector_style: undefined,
};

// Auto-Fill Rules — { id, urlPattern, selector, value, enabled }
// One rule = one field. urlPattern is matched against the *full* URL (not
// just hostname, unlike Variables' `domain`), so "*/login" or
// "https://*.my-staging-app.com/login" both work — see urlPatternMatches() below.
export const DEFAULT_AUTOFILL = [];

export const DEFAULT_CONTEXT = {
    url: "",
    key: "",
    title: "",
    desc: "",
    ac: "",
    customVars: {},
    loadedAt: null,
};

const LEGACY_ALLOWED_DOMAINS = "*.atlassian.net, *.rovo.ai";

export function migrateWidgetDefaults(widget) {
    // ── Legacy value migrations ──────────────────────────────────────────────
    // accentColor was previously #7F77DD (now per-theme default is #ffffff)
    if (widget.accentColor === "#7F77DD") widget.accentColor = DEFAULT_WIDGET.accentColor;

    // allowedDomains legacy value
    if (widget.allowedDomains === LEGACY_ALLOWED_DOMAINS) widget.allowedDomains = DEFAULT_WIDGET.allowedDomains;

    // prompts/redirector_style → buttons_style (already migrated in loadStorage, clean up)
    delete widget.prompts_style;
    delete widget.redirector_style;

    // ── Remove deprecated fields ─────────────────────────────────────────────
    // (opacity intentionally NOT removed — it's a live, user-facing setting)

    // ── Ensure new fields exist for old users ────────────────────────────────
    if (!widget.buttons_style) widget.buttons_style = { ...DEFAULT_WIDGET.buttons_style };
    if (widget.workWithBuffer      === undefined) widget.workWithBuffer      = DEFAULT_WIDGET.workWithBuffer;
    if (widget.enabled            === undefined) widget.enabled            = DEFAULT_WIDGET.enabled;
    if (widget.locked             === undefined) widget.locked             = DEFAULT_WIDGET.locked;
    if (widget.collapsible        === undefined) widget.collapsible        = DEFAULT_WIDGET.collapsible;
    if (widget.collapsed          === undefined) widget.collapsed          = DEFAULT_WIDGET.collapsed;
    if (widget.collapseAnchor     === undefined) widget.collapseAnchor     = DEFAULT_WIDGET.collapseAnchor;
    if (widget.opacity            === undefined) widget.opacity            = DEFAULT_WIDGET.opacity;
    if (widget.shellWidth             === undefined) widget.shellWidth             = DEFAULT_WIDGET.shellWidth;
    if (widget.shellHeight            === undefined) widget.shellHeight            = DEFAULT_WIDGET.shellHeight;
    if (widget.tabIndicatorThickness  === undefined) widget.tabIndicatorThickness  = DEFAULT_WIDGET.tabIndicatorThickness;
    if (widget.borderColor        === undefined) widget.borderColor        = widget.widgetColor ?? DEFAULT_WIDGET.borderColor;
    if (widget.activeTabColor     === undefined) widget.activeTabColor     = DEFAULT_WIDGET.activeTabColor;
    if (widget.inactiveTabColor   === undefined) widget.inactiveTabColor   = DEFAULT_WIDGET.inactiveTabColor;
    if (widget.buttonHoverColor   === undefined) widget.buttonHoverColor   = DEFAULT_WIDGET.buttonHoverColor;
    if (widget.buttonTitleColor   === undefined) widget.buttonTitleColor   = DEFAULT_WIDGET.buttonTitleColor;
    if (widget.lucideIconColor    === undefined) widget.lucideIconColor    = DEFAULT_WIDGET.lucideIconColor;
    if (widget.contextButtonBg    === undefined) widget.contextButtonBg    = DEFAULT_WIDGET.contextButtonBg;
    if (widget.accentColor        === undefined) widget.accentColor        = DEFAULT_WIDGET.accentColor;

    // contextDescriptionColor -> contextTitleColor (renamed: it always controlled the
    // issue TITLE color, never the description — description text isn't shown in the widget)
    if (widget.contextTitleColor === undefined) {
        widget.contextTitleColor = widget.contextDescriptionColor ?? DEFAULT_WIDGET.contextTitleColor;
    }
    delete widget.contextDescriptionColor;

    return widget;
}

// ─── Themes ────────────────────────────────────────────────────────────────

// NOTE: content/widget.js keeps its own local copy of the `text` and `widgetColor`
// fields below (content scripts can't import this ES module directly). If you
// change a theme's text or widgetColor here, mirror the change in widget.js's
// THEMES constant too, or the widget UI and the options page will drift apart.
export const THEMES = {
    dark: { accent: "#7F77DD", text: "#ffffff", widgetColor: "#1F1F21" },
    light: { accent: "#534AB7", text: "#1a1a2e", widgetColor: "#FFFFFF" },
    purple: { accent: "#AFA9EC", text: "#ffffff", widgetColor: "#3C3489" },
    red: { accent: "#DC5050", text: "#ffffff", widgetColor: "#5A1E1E" },
    green: { accent: "#5DCAA5", text: "#ffffff", widgetColor: "#1E4628" },
};

// ─── Helpers ───────────────────────────────────────────────────────────────

export function generateId(prefix = "id") {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Convert a single comma-separated domain pattern list (e.g. "*.atlassian.net,
 * *.atlassian.com") into a function that tests a hostname against it.
 * Mirrors the matching logic in content/widget.js's isAllowedDomain() — kept
 * here as a shared helper since widget.js (a content script) cannot import
 * this ES module and must keep its own copy.
 * Used by the options page "Check selector" feature to find open tabs whose
 * hostname matches a variable's Domain field.
 */
export function domainPatternMatches(domainsStr, hostname) {
    if (!domainsStr || !hostname) return false;
    return domainsStr
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean)
        .some((pattern) => {
            try {
                const rx = new RegExp("^" + pattern.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$");
                return rx.test(hostname);
            } catch {
                return false;
            }
        });
}

/**
 * Match a single Auto-Fill Rule's urlPattern (e.g. "https://*.my-staging-app.com/login"
 * or "*\/login/*") against a full page URL. Same wildcard syntax as
 * domainPatternMatches, but tested against the whole URL instead of just the
 * hostname, so patterns can pin down a specific path.
 * Mirrored in content/widget.js as matchesUrlPattern() (content scripts
 * can't import this ES module) — keep both in sync.
 */
export function urlPatternMatches(pattern, url) {
    if (!pattern || !url) return false;
    try {
        const rx = new RegExp("^" + pattern.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$");
        return rx.test(url);
    } catch {
        return false;
    }
}

/**
 * Load all storage data, filling in defaults for any missing keys.
 */
export async function loadStorage() {
    const data = await chrome.storage.local.get([
        STORAGE_KEYS.TEMPLATES,
        STORAGE_KEYS.REDIRECTS,
        STORAGE_KEYS.VARIABLES,
        STORAGE_KEYS.WIDGET,
        STORAGE_KEYS.CONTEXT,
        STORAGE_KEYS.AUTOFILL,
    ]);

    const storedWidget = data.widget ?? {};
    if (storedWidget.widgetColor === undefined && storedWidget.theme && THEMES[storedWidget.theme]) {
        storedWidget.widgetColor = THEMES[storedWidget.theme].widgetColor;
    }

    // Migrate prompts_style / redirector_style → buttons_style
    if (!storedWidget.buttons_style && (storedWidget.prompts_style || storedWidget.redirector_style)) {
        const src = storedWidget.prompts_style || storedWidget.redirector_style || {};
        storedWidget.buttons_style = {
            shape: src.shape ?? DEFAULT_WIDGET.buttons_style.shape,
            size:  src.size  ?? DEFAULT_WIDGET.buttons_style.size,
            buttonsPerPage: src.buttonsPerPage ?? DEFAULT_WIDGET.buttons_style.buttonsPerPage,
        };
    }

    const widget = migrateWidgetDefaults({
        ...DEFAULT_WIDGET,
        ...storedWidget,
        buttons_style: { ...DEFAULT_WIDGET.buttons_style, ...(storedWidget.buttons_style ?? {}) },
    });

    return {
        templates: data.templates ?? DEFAULT_TEMPLATES,
        redirects: data.redirects ?? DEFAULT_REDIRECTS,
        variables: data.variables ?? DEFAULT_VARIABLES,
        widget,
        context: data.context ?? DEFAULT_CONTEXT,
        autofill: data.autofill ?? DEFAULT_AUTOFILL,
    };
}

/**
 * Save a partial update to storage.
 * Usage: await saveStorage({ templates: [...] })
 */
export async function saveStorage(partial) {
    try {
        await chrome.storage.local.set(partial);
    } catch (e) {
        // FIX (audit 3.6): chrome.storage.local has a quota (~10MB without the
        // unlimitedStorage permission). Previously a quota-exceeded rejection
        // here would silently disappear into an unhandled promise rejection in
        // every caller, since none of the ~18 call sites in options.js wrap
        // saveStorage() in try/catch. We still re-throw (no behavior change for
        // callers that do handle it), but now there's a clear console signal
        // instead of a silent failed save.
        console.error('[J-Dock] saveStorage failed (possibly storage quota exceeded):', e);
        throw e;
    }
}
