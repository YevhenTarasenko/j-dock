// storage-schema.js
// Single source of truth for all default values and storage keys.
// Imported by both service-worker and options page.

export const STORAGE_KEYS = {
    TEMPLATES: "templates",
    REDIRECTS: "redirects",
    VARIABLES: "variables",
    WIDGET: "widget",
    CONTEXT: "context",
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
    orientation: "vertical", // 'vertical' | 'horizontal'
    position: { x: null, y: null },
    locked: false,
    activeTab: 0, // 0 = Prompts, 1 = Links
    theme: "dark", // 'dark'|'light'|'purple'|'red'|'green'
    accentColor: "#ffffff",
    contextButtonBg: "#8a8a8a",
    contextButtonText: "#ffffff",
    opacity: 100,
    allowedDomains: "*.atlassian.net, *.atlassian.com",
    prompts_style: {
        shape: "rounded", // 'square'|'rounded'|'pill'|'circle'
        background: "transparent", // 'transparent'|'accent'|'custom'
        customBg: "",
        accentColor: "#7F77DD",
        size: "small", // 'small'|'medium'|'large'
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

export const DEFAULT_CONTEXT = {
    url: "",
    key: "",
    title: "",
    desc: "",
    ac: "",
    loadedAt: null,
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

// ─── Themes ────────────────────────────────────────────────────────────────

export const THEMES = {
    dark: { bg: "rgba(30,30,35,0.88)", accent: "#7F77DD", text: "#ffffff" },
    light: { bg: "rgba(255,255,255,0.92)", accent: "#534AB7", text: "#1a1a2e" },
    purple: { bg: "rgba(60,52,137,0.88)", accent: "#AFA9EC", text: "#ffffff" },
    red: { bg: "rgba(90,30,30,0.88)", accent: "#DC5050", text: "#ffffff" },
    green: { bg: "rgba(30,70,40,0.88)", accent: "#5DCAA5", text: "#ffffff" },
};

// ─── Helpers ───────────────────────────────────────────────────────────────

export function generateId(prefix = "id") {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
    ]);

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

/**
 * Save a partial update to storage.
 * Usage: await saveStorage({ templates: [...] })
 */
export async function saveStorage(partial) {
    await chrome.storage.local.set(partial);
}
