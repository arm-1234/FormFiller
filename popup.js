// Popup: manage stored data, résumé, auto-fill sites; trigger fill / undo.

const MAX_RESUME_BYTES = 4 * 1024 * 1024;
const DEFAULT_SITES = [
    'greenhouse.io', 'lever.co', 'myworkdayjobs.com', 'ashbyhq.com',
    'smartrecruiters.com', 'workable.com', 'recruitee.com', 'breezy.hr', 'jobvite.com',
];

let storedData = {};
const $ = id => document.getElementById(id);

function flashStatus(message, ok = true) {
    const status = $('status');
    status.textContent = message;
    status.className = ok ? 'status' : 'status inactive';
    setTimeout(updateStatus, 2500);
}

async function loadData() {
    const s = await chrome.storage.local.get(['formfillData', 'autoFillEnabled', 'autoFillSites', 'resume']);
    storedData = s.formfillData || {};
    $('autoFillToggle').checked = s.autoFillEnabled !== false;
    $('sitesInput').value = (s.autoFillSites || DEFAULT_SITES).join('\n');
    showResume(s.resume);
    displayData();
    updateStatus();
}

// Built with DOM nodes + textContent, so values containing < or " display safely.
function displayData() {
    const list = $('dataList');
    list.replaceChildren();
    const entries = Object.entries(storedData);
    if (!entries.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No data stored yet';
        list.append(empty);
        return;
    }
    for (const [key, value] of entries) {
        const item = document.createElement('div');
        item.className = 'data-item';

        const k = document.createElement('span');
        k.className = 'data-key';
        k.textContent = key;

        const v = document.createElement('span');
        v.className = 'data-value';
        v.textContent = value;
        v.title = value;

        const copy = document.createElement('span');
        copy.className = 'data-copy';
        copy.title = 'Copy value';
        copy.textContent = '❐';
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(value);
                copy.textContent = '✓';
                setTimeout(() => { copy.textContent = '❐'; }, 1500);
            } catch (err) {
                console.error('Failed to copy', err);
            }
        });

        const del = document.createElement('span');
        del.className = 'data-delete';
        del.title = 'Delete';
        del.textContent = '×';
        del.addEventListener('click', () => deleteData(key));

        item.append(k, v, copy, del);
        list.append(item);
    }
}

function updateStatus() {
    const status = $('status');
    const count = Object.keys(storedData).length;
    if (!$('autoFillToggle').checked) {
        status.textContent = '⏸️ Auto-fill is off (button and shortcut still work)';
        status.className = 'status inactive';
    } else if (!count) {
        status.textContent = '⚠️ No data stored - add your information below';
        status.className = 'status inactive';
    } else {
        status.textContent = `✓ Ready to fill ${count} fields`;
        status.className = 'status';
    }
}

async function addData() {
    const key = $('newKey').value.trim();
    const value = $('newValue').value.trim();
    if (!key || !value) {
        flashStatus('Enter both a key and a value', false);
        return;
    }
    storedData[key] = value;
    await chrome.storage.local.set({ formfillData: storedData });
    $('newKey').value = '';
    $('newValue').value = '';
    $('newKey').focus();
    displayData();
    flashStatus(`✓ Added: ${key}`);
}

async function deleteData(key) {
    if (!confirm(`Delete "${key}"?`)) return;
    delete storedData[key];
    await chrome.storage.local.set({ formfillData: storedData });
    displayData();
    updateStatus();
}

async function clearAll() {
    if (!confirm('Clear ALL data? This cannot be undone.')) return;
    storedData = {};
    await chrome.storage.local.set({ formfillData: {} });
    displayData();
    updateStatus();
}

async function toggleAutoFill() {
    await chrome.storage.local.set({ autoFillEnabled: $('autoFillToggle').checked });
    updateStatus();
}

async function fillNow() {
    const res = await chrome.runtime.sendMessage({ type: 'FILL_ACTIVE_TAB' });
    if (!res?.ok) {
        flashStatus("Can't fill this page (browser pages and the Web Store are blocked)", false);
    } else {
        const n = res.result?.filled ?? 0;
        flashStatus(n ? `✓ Filled ${n} field${n === 1 ? '' : 's'}` : 'No matching empty fields found', n > 0);
    }
}

async function undo() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    try {
        const res = await chrome.tabs.sendMessage(tab.id, { type: 'UNDO_FILL' });
        flashStatus(res?.undone ? `↩ Undid ${res.undone} fields` : 'Nothing to undo', !!res?.undone);
    } catch {
        flashStatus('Nothing to undo', false);
    }
}

// ---------------------------------------------------------------- import / export
// Format: a flat JSON object of key -> value. {"formfillData": {...}} (an export of
// the raw storage) is accepted too. Empty values and nested objects are skipped.
async function importJson(file) {
    if (!file) return;
    let parsed;
    try {
        parsed = JSON.parse(await file.text());
    } catch (e) {
        flashStatus(`Not valid JSON: ${e.message}`, false);
        return;
    }
    if (parsed && typeof parsed.formfillData === 'object') parsed = parsed.formfillData;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        flashStatus('JSON must be an object like {"name": "..."}', false);
        return;
    }
    let added = 0, skipped = 0;
    for (const [key, value] of Object.entries(parsed)) {
        const ok = key.trim() && !key.startsWith('_') && ['string', 'number', 'boolean'].includes(typeof value)
            && String(value).trim() !== '';
        if (!ok) { skipped++; continue; }
        storedData[key.trim()] = String(value).trim();
        added++;
    }
    await chrome.storage.local.set({ formfillData: storedData });
    displayData();
    flashStatus(`✓ Imported ${added} field${added === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} empty/invalid` : ''}`, added > 0);
    $('importFile').value = '';
}

function exportJson() {
    const blob = new Blob([JSON.stringify(storedData, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'formfiller-profile.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- résumé
function showResume(resume) {
    $('resumeInfo').textContent = resume
        ? `📄 ${resume.name} (${Math.round(resume.size / 1024)} KB)`
        : 'No résumé saved';
}

async function saveResume(file) {
    if (!file) return;
    if (file.size > MAX_RESUME_BYTES) {
        flashStatus('Résumé is larger than 4 MB', false);
        return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const resume = { name: file.name, type: file.type || 'application/pdf', size: file.size, data: btoa(bin) };
    await chrome.storage.local.set({ resume });
    showResume(resume);
    flashStatus('✓ Résumé saved');
}

async function removeResume() {
    await chrome.storage.local.remove('resume');
    showResume(null);
}

// ---------------------------------------------------------------- sites
function cleanSite(s) {
    return s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/:].*$/, '');
}

async function saveSites() {
    const sites = [...new Set($('sitesInput').value.split(/[\s,]+/).map(cleanSite).filter(Boolean))];
    await chrome.storage.local.set({ autoFillSites: sites });
    $('sitesInput').value = sites.join('\n');
    flashStatus('✓ Sites saved (reload open tabs to apply)');
}

async function addCurrentSite() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^https?:/.test(tab.url)) {
        flashStatus("Can't read this tab's address", false);
        return;
    }
    const host = cleanSite(new URL(tab.url).hostname);
    const lines = $('sitesInput').value.split('\n').map(cleanSite).filter(Boolean);
    if (!lines.includes(host)) $('sitesInput').value = [...lines, host].join('\n');
    await saveSites();
}

// ---------------------------------------------------------------- wiring
$('addDataBtn').addEventListener('click', addData);
$('clearAllBtn').addEventListener('click', clearAll);
$('autoFillToggle').addEventListener('change', toggleAutoFill);
$('fillNowBtn').addEventListener('click', fillNow);
$('undoBtn').addEventListener('click', undo);
$('resumeUploadBtn').addEventListener('click', () => $('resumeFile').click());
$('resumeFile').addEventListener('change', e => saveResume(e.target.files[0]));
$('resumeRemoveBtn').addEventListener('click', removeResume);
$('saveSitesBtn').addEventListener('click', saveSites);
$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', e => importJson(e.target.files[0]));
$('exportBtn').addEventListener('click', exportJson);
$('addCurrentSiteBtn').addEventListener('click', addCurrentSite);
$('newValue').addEventListener('keydown', e => { if (e.key === 'Enter') addData(); });

loadData();
