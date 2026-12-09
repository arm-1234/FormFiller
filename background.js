// Service worker: defaults, keyboard shortcut, badge.

const DEFAULT_SITES = [
    'greenhouse.io', 'lever.co', 'myworkdayjobs.com', 'ashbyhq.com',
    'smartrecruiters.com', 'workable.com', 'recruitee.com', 'breezy.hr', 'jobvite.com',
];

chrome.runtime.onInstalled.addListener(async () => {
    // Only set defaults that are missing, so updates don't reset the user's settings.
    const s = await chrome.storage.local.get(['autoFillEnabled', 'autoFillSites']);
    const defaults = {};
    if (s.autoFillEnabled === undefined) defaults.autoFillEnabled = true;
    if (!s.autoFillSites) defaults.autoFillSites = DEFAULT_SITES;
    if (Object.keys(defaults).length) await chrome.storage.local.set(defaults);
});

// Ask every frame of the tab to fill. If the content script isn't there yet
// (tab was open before the extension was installed), inject it first.
async function fillTab(tabId) {
    try {
        return await chrome.tabs.sendMessage(tabId, { type: 'FILL_FORM' });
    } catch {
        await chrome.scripting.executeScript({
            target: { tabId, allFrames: true },
            files: ['field-matcher.js', 'content.js'],
        });
        return await chrome.tabs.sendMessage(tabId, { type: 'FILL_FORM' });
    }
}

chrome.commands.onCommand.addListener(async (command, tab) => {
    if (command === 'fill-form' && tab?.id) {
        try {
            await fillTab(tab.id);
        } catch (e) {
            console.warn('FormFiller: cannot fill this page', e);
        }
    }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'FILL_ACTIVE_TAB') {
        (async () => {
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                sendResponse({ ok: true, result: await fillTab(tab.id) });
            } catch (e) {
                sendResponse({ ok: false, error: String(e.message || e) });
            }
        })();
        return true;
    }
    if (message.type === 'FORM_FILLED' && sender.tab?.id) {
        const tabId = sender.tab.id;
        chrome.action.setBadgeText({ text: String(message.count), tabId });
        chrome.action.setBadgeBackgroundColor({ color: '#16a34a', tabId });
    }
    return false;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading') chrome.action.setBadgeText({ text: '', tabId });
});
