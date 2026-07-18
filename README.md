# J-Dock

**A floating QA toolkit for Jira — built for engineers who live in the browser**

---

## Changelog

| Version | Date | What's new |
|---|---|---|
| `2.0.0` | 2026-07 | Auto-Fill Rules, collapsible widget, full widget customization (dimensions/colors/opacity), capture of all Dynamic Variables on Get Context, Lucide icon pickers, Shift+Scroll tab switching, live context sync across tabs, prompt text formatting (bold/italic/underline), copy-to-clipboard for context & prompts, "Show floating widget" master toggle, security/audit fixes |
| `1.0.0` | 2026-06 | Initial release - themes, custom variables, horizontal layout, paginated dock |

---

## What is J-Dock?

J-Dock is a lightweight Chrome extension that lives as a floating widget on any page. It's designed for QA engineers and testers who work daily in Jira — helping you **capture ticket context in one click**, fire off AI prompts instantly, jump to your most-used tools without breaking focus, and **auto-fill specific fields on specific pages** without touching them by hand.

No more copy-pasting Jira titles and descriptions into ChatGPT. No more hunting for Jenkins links in bookmarks. No more manually re-typing the same login field every time you open a staging environment. J-Dock brings it all to wherever your cursor is — or handles it silently in the background.

---

## Features

### 🎯 Jira Context Capture
Open any Jira ticket, click **Get Context** — J-Dock extracts the title, description, and acceptance criteria and stores them. It also captures **every Dynamic Variable** you've configured on the Variables tab (any custom CSS-selector-based field — Priority, Assignee, Labels, whatever you've set up), not just the three built-in fields. That context then auto-fills into any prompt template you fire, on any tab — and **updates live across every open tab** running the widget the moment you re-capture it anywhere.

### 📋 Prompt Templates
A scrollable button dock for your most-used AI prompts. Each template supports dynamic variables:

| Variable | Description |
|---|---|
| `{{jira_title}}` | Ticket title *(default variable — selector editable, name/entry protected)* |
| `{{jira_url}}` | Ticket URL |
| `{{jira_desc}}` | Full description *(default variable — selector editable, name/entry protected)* |
| `{{jira_ac}}` | Acceptance criteria *(ordinary variable — fully editable/deletable like a custom one)* |
| `{{my_name}}` | Your name (configurable) |
| `{{team_name}}` | Team name (configurable) |
| `{{response_language}}` | Response language (default: English) |
| *any custom variable* | Anything you add on the Variables tab (CSS selector + optional regex) |

Prompt text supports basic formatting — **bold**, *italic*, and underline — which carries over into rich-text targets (e.g. ProseMirror-based editors) when inserted.

Templates insert directly into any focused text field — Claude, ChatGPT, Gemini, Slack, you name it. Each template can also have a custom **Lucide icon** assigned from an icon picker, instead of a plain emoji.

Optionally, context and prompt text can be **auto-copied to your clipboard** ("Work with buffer") whenever they're captured/inserted, so you can paste manually wherever the auto-insert doesn't apply.

### 🔐 Auto-Fill Rules
A new settings tab for **silently filling a specific field on a specific page** — no clicking required. Each rule is `URL Pattern → CSS Selector → Value`:

- **URL Pattern** supports `*` wildcards against the *full URL* (not just the domain), so you can scope a rule to one exact page — e.g. `https://*.your-staging-app.com/login`, `https://app.example.com/login`, or `*/login/*`.
- Runs automatically on page load, independently of the widget's own visibility/domain settings — it fires even on pages where the floating widget itself doesn't appear (e.g. a client portal that isn't in your Allowed Domains list).
- Handles JS-rendered (SPA) pages by waiting for the target field to appear, and writes the value through a React-safe method so framework-controlled inputs actually pick it up.
- A **Check** button lets you pick from your currently open tabs and verify the selector actually finds the right field before relying on it.
- Values are stored **unencrypted** in `chrome.storage.local` — fine for test/QA accounts on your own staging environments, not recommended for production credentials.

### ⌨️ Hotkeys
Trigger any template without touching the mouse. Default bindings: `Alt+1` through `Alt+4`. Fully customizable per template. You can also switch between the Prompts/Links tabs using **mouse wheel scroll**, or **Shift+Scroll** for horizontal-orientation widgets.

### 🔗 Quick Redirects
A second dock tab for one-click links to your internal tools: Jenkins, Kibana, staging environments, whatever your team uses daily. Each redirect can have a custom Lucide icon.

### 🎨 Full Customization
- **5 themes**: Dark, Light, Purple, Red, Green
- **Widget orientation**: Vertical or horizontal
- **Button shapes**: Square, Rounded, Pill, Circle
- **Collapsible widget** — collapses to a small floating button on mouse-leave / tab switch, and remembers which edge it was last collapsed to
- **Show floating widget** — a master on/off toggle for the widget itself, independent from Auto-Fill Rules and from the domain allowlist below
- **Fine-grained sizing** — vertical width, horizontal height, and tab-indicator thickness, each independently adjustable
- **Color customization** — widget background, border, accent, tab indicators, button hover/title colors, and Lucide icon color, all independently settable
- **Opacity control**, drag & lock positioning
- **Domain allowlist** — only show the widget on approved sites (wildcards supported)

### 🔧 Custom Variables
Define your own CSS-selector-based dynamic variables for any domain (with an optional regex to extract just part of the matched text), or simple static key-value variables. Great for teams with custom Jira fields or internal tools. Each dynamic variable also has a **Check** button to verify its selector against a currently open tab before you rely on it.

---

## Installation

> J-Dock is not on the Chrome Web Store yet. Load it manually in developer mode.

1. **Clone the repository**
   ```bash
   git clone https://github.com/your-username/j-dock.git
   cd j-dock
   ```

2. **Open Chrome Extensions**
   Navigate to `chrome://extensions/`

3. **Enable Developer Mode**
   Toggle the switch in the top-right corner

4. **Load the extension**
   Click **Load unpacked** → select the `j-dock` folder

5. **You're done** — the widget will appear on Jira pages automatically

---

## Usage

### Basic workflow

```
1. Open a Jira ticket
2. Click "Get Context" in the J-Dock widget
3. Switch to any tab (Claude, ChatGPT, Gemini, etc.)
4. Click a prompt template button  →  text inserts instantly
```

### Hotkey workflow

```
1. Open a Jira ticket  (context captures automatically on hotkey)
2. Focus a text field anywhere
3. Press  Alt+1  →  checklist prompt inserts with live Jira data
```

### Auto-Fill Rules workflow

```
1. Settings → Auto-Fill Rules → + Add Rule
2. Set a URL Pattern scoped to the exact page (e.g. https://*.your-app.com/login)
3. Set the CSS Selector for the target field, and the Value to insert
4. Hit Check to confirm the selector finds the right field on an open tab
5. Enable the rule — from then on, that field fills itself on every matching page load
```

### Managing templates & redirects

Click the extension icon → **Open Settings** (or right-click → Options).

From the settings page you can:
- Add, edit, reorder, and delete templates — with custom Lucide icons
- Set custom hotkeys per template
- Manage redirect links
- Configure variables (static and dynamic, with selector-checking)
- Set up Auto-Fill Rules
- Tune widget appearance (theme, size, colors, opacity, collapsibility)
- Toggle whether the widget shows at all, independent of the domain allowlist

---

## Project Structure

```
j-dock/
├── manifest.json              # Extension manifest (MV3)
├── background/
│   └── service-worker.js      # Background logic, message routing
├── content/
│   ├── widget.js              # Floating widget UI & logic, Auto-Fill Rules execution
│   └── widget.css             # Widget styles
├── options/
│   ├── index.html             # Settings page
│   ├── options.js             # Settings page logic
│   └── options.css            # Settings page styles
├── storage-schema.js          # Default values & storage helpers
└── icons/
    └── icon128.png
```

---

## Configuration

All settings are stored in `chrome.storage.local` and persist across sessions. The `storage-schema.js` file is the single source of truth for all defaults — edit it to change what new users get out of the box.

### Allowed Domains

By default J-Dock only shows the floating widget on `*.atlassian.net` and `*.atlassian.com`. Change this in Settings → Widget → Allowed Domains. Supports wildcard patterns like `*.example.com`. This setting only controls the widget's visibility — it does **not** affect Auto-Fill Rules, which run based on their own URL Pattern regardless of this list.

### Show Floating Widget

A separate master toggle (Settings → Widget) to hide the widget everywhere, without touching the Allowed Domains list or disabling Auto-Fill Rules. Useful once you're relying mostly on Auto-Fill Rules and don't need the dock UI on a given machine/profile.

### Auto-Fill Rules

Settings → Auto-Fill Rules. Each rule is independent, matched against the full page URL (wildcards supported), and fires once per matching page load. See the Features section above for details and the security caveat about plaintext storage.

### Default Templates

Four templates ship by default: **Checklist**, **Bug Report**, **Test Cases**, and **Risk Analysis**. All are fully editable or deletable from Settings.

---

## Versioning

This project follows [Semantic Versioning](https://semver.org/):

```
MAJOR.MINOR.PATCH
```

| Type | When to bump | Example |
|---|---|---|
| `PATCH` | Bug fix, no new features | `1.0.0` → `1.0.1` |
| `MINOR` | New feature, backwards-compatible | `1.0.0` → `1.1.0` |
| `MAJOR` | Breaking change (e.g. storage format) | `1.0.0` → `2.0.0` |

When releasing a new version, update **both**:
- `manifest.json` → `"version": "x.x.x"`
- The Changelog table in this README