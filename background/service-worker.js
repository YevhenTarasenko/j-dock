// background/service-worker.js
import {
  loadStorage,
  saveStorage,
  DEFAULT_CONTEXT,
} from './storage-schema.js';

// ─── Init on install ──────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    const defaults = await loadStorage();
    await chrome.storage.local.set({
      templates: defaults.templates,
      redirects: defaults.redirects,
      variables: defaults.variables,
      widget:    defaults.widget,
      context:   defaults.context,
    });
    console.log('[J-Dock] Initialized with defaults.');
  }
});

// ─── Message handler ──────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender, sendResponse);
  return true;
});

async function handleMessage(message, sender, sendResponse) {
  switch (message.type) {

    case 'SAVE_CONTEXT': {
      const context = {
        url:      message.context.url   ?? '',
        key:      message.context.key   ?? '',
        title:    message.context.title ?? '',
        desc:     message.context.desc  ?? '',
        ac:       message.context.ac    ?? '',
        loadedAt: Date.now(),
      };
      await saveStorage({ context });
      broadcastToAllTabs({ type: 'CONTEXT_UPDATED', context });
      sendResponse({ success: true, context });
      break;
    }

    case 'GET_CONTEXT': {
      const { context } = await loadStorage();
      sendResponse({ context });
      break;
    }

    case 'CLEAR_CONTEXT': {
      await saveStorage({ context: DEFAULT_CONTEXT });
      broadcastToAllTabs({ type: 'CONTEXT_UPDATED', context: DEFAULT_CONTEXT });
      sendResponse({ success: true });
      break;
    }

    case 'GET_ALL_STORAGE': {
      const data = await loadStorage();
      sendResponse(data);
      break;
    }

    case 'OPEN_URL': {
      chrome.tabs.create({ url: message.url });
      sendResponse({ success: true });
      break;
    }

    case 'SETTINGS_UPDATED': {
      const data = await loadStorage();
      broadcastToAllTabs({ type: 'SETTINGS_UPDATED', data });
      sendResponse({ success: true });
      break;
    }

    // Hotkey fired from content script — find template and dispatch
    case 'HOTKEY_FIRED': {
      const { hotkey } = message;
      const { templates, context } = await loadStorage();
      const sorted = [...templates].sort((a, b) => a.order - b.order);
      const tpl    = sorted.find(t => t.hotkey === hotkey && t.showInWidget !== false);
      if (!tpl) { sendResponse({ found: false }); break; }

      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab) { sendResponse({ found: false }); break; }

      if (isJiraPage(activeTab.url)) {
        chrome.tabs.sendMessage(activeTab.id, { type: 'CAPTURE_AND_INSERT', template: tpl });
      } else {
        chrome.tabs.sendMessage(activeTab.id, { type: 'INSERT_TEMPLATE', template: tpl, context });
      }
      sendResponse({ found: true });
      break;
    }

    default:
      sendResponse({ error: 'Unknown message type' });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function isJiraPage(url) {
  return !!(url?.includes('.atlassian.net') && url.includes('/browse/'));
}

async function broadcastToAllTabs(message) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id) {
      chrome.tabs.sendMessage(tab.id, message).catch(() => {});
    }
  }
}
