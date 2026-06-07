
# J-Dock

**A floating QA toolkit for Jira — built for engineers who live in the browser**

---

## Changelog

| Version | Date | What's new |
|---|---|---|
| `1.0.0` | 2026-06 | Initial release - themes, custom variables, horizontal layout, paginated dock |

---

## What is J-Dock?

J-Dock is a lightweight Chrome extension that lives as a floating widget on any page. It's designed for QA engineers and testers who work daily in Jira — helping you **capture ticket context in one click**, fire off AI prompts instantly, and jump to your most-used tools without breaking focus.

No more copy-pasting Jira titles and descriptions into ChatGPT. No more hunting for Jenkins links in bookmarks. J-Dock brings it all to wherever your cursor is.

---

## Features

### 🎯 Jira Context Capture
Open any Jira ticket, click **Get Context** — J-Dock extracts the title, description, and acceptance criteria and stores them. That context then auto-fills into any prompt template you fire, on any tab.

### 📋 Prompt Templates
A paginated button dock for your most-used AI prompts. Each template supports dynamic variables:

| Variable | Description |
|---|---|
| `{{jira_title}}` | Ticket title |
| `{{jira_url}}` | Ticket URL |
| `{{jira_desc}}` | Full description |
| `{{jira_ac}}` | Acceptance criteria |
| `{{my_name}}` | Your name (configurable) |
| `{{team_name}}` | Team name (configurable) |
| `{{response_language}}` | Response language (default: English) |

Templates insert directly into any focused text field — Claude, ChatGPT, Slack, you name it.

### ⌨️ Hotkeys
Trigger any template without touching the mouse. Default bindings: `Alt+1` through `Alt+4`. Fully customizable per template.

### 🔗 Quick Redirects
A second dock tab for one-click links to your internal tools: Jenkins, Kibana, staging environments, whatever your team uses daily.

### 🎨 Full Customization
- **5 themes**: Dark, Light, Purple, Red, Green
- **Widget orientation**: Vertical or horizontal
- **Button shapes**: Square, Rounded, Pill, Circle
- **Opacity control**, drag & lock positioning
- **Domain allowlist** — only show the widget on approved sites

### 🔧 Custom Variables
Define your own CSS-selector-based dynamic variables for any domain, or simple static key-value variables. Great for teams with custom Jira fields or internal tools.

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
3. Switch to any tab (Claude, ChatGPT, etc.)
4. Click a prompt template button  →  text inserts instantly
```

### Hotkey workflow

```
1. Open a Jira ticket  (context captures automatically on hotkey)
2. Focus a text field anywhere
3. Press  Alt+1  →  checklist prompt inserts with live Jira data
```

### Managing templates & redirects

Click the extension icon → **Open Settings** (or right-click → Options).

From the settings page you can:
- Add, edit, reorder, and delete templates
- Set custom hotkeys per template
- Manage redirect links
- Configure variables (static and dynamic)
- Tune widget appearance

---

## Project Structure

```
j-dock/
├── manifest.json              # Extension manifest (MV3)
├── background/
│   └── service-worker.js      # Background logic, message routing
├── content/
│   ├── widget.js              # Floating widget UI & logic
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

By default J-Dock only shows on `*.atlassian.net` and `*.atlassian.com`. Change this in Settings → Widget → Allowed Domains. Supports wildcard patterns like `*.example.com`.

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

---