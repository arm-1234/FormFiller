// Finds form fields on the page and fills them with the user's stored data.
// Auto-fills only on sites in the user's auto-fill list; everywhere else it
// waits for the "Fill form" button or the keyboard shortcut.
//
// Handles: text inputs, textareas, native <select>, Yes/No radio groups,
// custom dropdowns (React comboboxes on Greenhouse/Ashby, Workday listbox
// buttons), location typeaheads, and résumé file inputs.

(() => {
    if (globalThis.__formFillerLoaded) return; // injected twice (manifest + manual)
    globalThis.__formFillerLoaded = true;

    const DEFAULT_SITES = [
        'greenhouse.io', 'lever.co', 'myworkdayjobs.com', 'ashbyhq.com',
        'smartrecruiters.com', 'workable.com', 'recruitee.com', 'breezy.hr', 'jobvite.com',
        'myworkdaysite.com', 'icims.com', 'successfactors.com', 'successfactors.eu', 'taleo.net',
    ];
    const SKIP_INPUT_TYPES = new Set([
        'submit', 'button', 'hidden', 'image', 'reset', 'password', 'search',
        'checkbox', 'radio', 'range', 'color', 'file',
    ]);
    const RESUME_WORDS = /\b(resume|résumé|cv|curriculum)\b/i;
    const NOT_RESUME_WORDS = /\b(cover|letter|photo|picture|transcript|portfolio|other)\b/i;
    const PLACEHOLDER = /^(select|choose|please select|pick|search|type|--|—|none selected|start typing)/i;
    const FIELD_SELECTOR = 'input, textarea, select, [role="combobox"], button[aria-haspopup="listbox"]';
    const ON_WORKDAY = /(^|\.)(myworkdayjobs|myworkdaysite|myworkday|workday)\.com$/i.test(location.hostname);
    // Common spelling pairs so "Bangalore" finds "Bengaluru, Karnataka, India".
    const CITY_ALIASES = {
        bangalore: 'bengaluru', bengaluru: 'bangalore', bombay: 'mumbai', mumbai: 'bombay',
        gurgaon: 'gurugram', gurugram: 'gurgaon', calcutta: 'kolkata', kolkata: 'calcutta',
        madras: 'chennai', chennai: 'madras', trivandrum: 'thiruvananthapuram', poona: 'pune',
    };

    const touched = new WeakSet();   // fields we filled (or the user edited) — never refill
    let lastFill = [];               // [{ restore() }] for undo
    let running = false, rerun = false;

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    // ------------------------------------------------------------ settings
    async function getSettings() {
        const s = await chrome.storage.local.get(['formfillData', 'autoFillEnabled', 'autoFillSites', 'resume']);
        return {
            data: s.formfillData || {},
            autoFill: s.autoFillEnabled !== false,
            sites: s.autoFillSites || DEFAULT_SITES,
            resume: s.resume || null,
        };
    }

    function hostMatches(sites) {
        const host = location.hostname.toLowerCase();
        return sites.some(d => {
            d = d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
            return d && (host === d || host.endsWith('.' + d));
        });
    }

    // ------------------------------------------------------------ describing a field
    const text = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
    const norm = s => String(s || '').toLowerCase().replace(/[✱*]/g, '').replace(/\s+/g, ' ').trim();

    function labelTexts(el) {
        const out = [];
        if (el.labels) for (const l of el.labels) out.push(text(l)); // <label for> and wrapping <label>
        const labelledBy = el.getAttribute('aria-labelledby');
        if (labelledBy) {
            for (const id of labelledBy.split(/\s+/)) out.push(text(document.getElementById(id)));
        }
        if (!out.some(Boolean)) {
            // No real label: use short text just before the field (common in custom ATS layouts).
            let node = el;
            for (let depth = 0; depth < 4 && node && !out.some(Boolean); depth++) {
                let sib = node.previousElementSibling;
                while (sib && !text(sib)) sib = sib.previousElementSibling;
                const t = text(sib);
                if (t && t.length <= 300 && !sib.querySelector('input, select, textarea')) out.push(t);
                node = node.parentElement;
            }
            const legend = el.closest('fieldset')?.querySelector('legend');
            if (legend) out.push(text(legend));
        }
        return out.filter(Boolean);
    }

    function describe(el) {
        const attrs = ['aria-label', 'placeholder', 'name', 'id', 'data-name', 'data-field',
            'data-automation-id', 'title'];
        // Workday calls the State field "countryRegion"; don't let that read as Country.
        const values = attrs.map(a => el.getAttribute(a)).filter(Boolean).map(v => v.replace(/countryRegion/g, 'state'));
        return [...labelTexts(el), ...values];
    }

    function isVisible(el) {
        return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    }

    function kindOf(el) {
        if (el.tagName === 'SELECT') return 'select';
        if (el.tagName === 'TEXTAREA') return 'text';
        if (el.tagName !== 'INPUT') return 'button-combo';   // [role=combobox] div, listbox button
        if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list') return 'input-combo';
        // Workday search prompts ("How did you hear about us?", country phone code)
        if (el.getAttribute('data-automation-id') === 'searchBox' || el.getAttribute('data-uxi-widget-type') === 'selectinput') return 'input-combo';
        return 'text';
    }

    function isFillable(el) {
        if (el.disabled || el.readOnly || touched.has(el) || el.getAttribute('aria-disabled') === 'true') return false;
        if (el.tagName === 'INPUT' && SKIP_INPUT_TYPES.has((el.type || 'text').toLowerCase())) return false;
        return isVisible(el);
    }

    // ------------------------------------------------------------ value conversion
    // "30 days" -> 30, "2 months" -> 60, "Immediate" -> 0, "Less than 1 month" -> 29
    function parseDays(s) {
        const t = norm(s);
        if (/immediate|^0$|no notice|currently serving.*0/.test(t)) return 0;
        const m = t.match(/(\d+(?:\.\d+)?)\s*(day|week|month)/);
        let n = m ? parseFloat(m[1]) * { day: 1, week: 7, month: 30 }[m[2]] : (/^\d+$/.test(t) ? +t : null);
        if (n === null) return null;
        if (/less than|under|below|upto|up to|within|</.test(t)) n -= 1;
        if (/more than|above|over|>|\+/.test(t)) n += 1;
        return n;
    }

    const firstNumber = s => (String(s).match(/\d+(?:\.\d+)?/) || [null])[0];

    function toIsoDate(s) {
        let m = String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        m = String(s).match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy (Indian format)
        if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        return null;
    }

    // Adjust a stored value to what this particular field expects.
    function adaptValue(match, el, data) {
        const { concept } = match;
        let value = match.value;
        const label = norm(describe(el).join(' '));
        const isNumber = el.type === 'number';

        if (concept === 'notice period') {
            const days = parseDays(value);
            if (days !== null && (isNumber || /\bdays?\b/.test(label))) return String(Math.max(days, 0));
            if (days !== null && /\bmonths?\b/.test(label)) return String(Math.round(days / 30));
        }
        if (concept === 'current ctc' || concept === 'expected ctc') {
            const n = firstNumber(value);
            const inRupees = /rupees|\binr\b|₹/.test(label) && !/lakh|lpa|lac/.test(label);
            if (n !== null && inRupees && +n < 1000) return String(Math.round(+n * 100000)); // 12 (LPA) -> 1200000
            if (n !== null && (isNumber || /lakh|lpa|lac/.test(label))) return n;
        }
        if (concept === 'experience' && (isNumber || /\byears?\b|\byrs\b/.test(label))) {
            const n = firstNumber(value);
            if (n !== null) return n;
        }
        if (concept === 'phone' || concept === 'alternate phone') {
            const digits = value.replace(/[^\d+]/g, '');
            const cc = Object.entries(data).find(([k]) => FieldMatcher.conceptOf(k) === 'country code')?.[1];
            if (/(country|\+)\s*code|with code|\+code/.test(label) && cc && !digits.startsWith('+')) {
                return `${cc.startsWith('+') ? cc : '+' + cc} ${digits}`;
            }
            if (el.maxLength > 0 && el.maxLength <= 10) return digits.replace(/^\+\d{1,3}/, '').slice(-10);
        }
        if (el.type === 'date') return toIsoDate(value);
        if (isNumber) return firstNumber(value);
        return value;
    }

    // ------------------------------------------------------------ choosing an option
    // Returns the index of the best option text for value, or -1.
    function bestOption(texts, value, concept) {
        const want = norm(value);
        const t = texts.map(norm);
        const esc = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const startsWord = new RegExp(`^${esc}\\b`);
        let i = t.findIndex(o => o === want);
        if (i < 0) i = t.findIndex(o => startsWord.test(o));                       // "Yes" -> "Yes, I am authorized"
        if (i < 0 && want.length > 2) i = t.findIndex(o => o.includes(want));      // "India" -> "India (+91)"
        if (i < 0 && concept === 'city') {
            const alt = CITY_ALIASES[want.split(/[ ,]/)[0]];
            if (alt) i = t.findIndex(o => o.includes(alt));
        }
        if (i < 0 && /^\+?\d{1,4}$/.test(want)) {                                   // "+91" -> "India (+91)"
            const digits = want.replace('+', '');
            i = t.findIndex(o => new RegExp(`\\+\\s?${digits}\\b|\\(${digits}\\)`).test(o));
        }
        if (i < 0 && concept === 'notice period') {                                  // "30 days" -> "1 month"
            const days = parseDays(value);
            if (days !== null) {
                let best = Infinity;
                t.forEach((o, j) => {
                    const d = parseDays(o);
                    if (d !== null && Math.abs(d - days) < best) { best = Math.abs(d - days); i = j; }
                });
            }
        }
        return i;
    }

    // ------------------------------------------------------------ filling primitives
    // Use the browser's own value setter so frameworks like React see the change.
    function setNativeValue(el, value, { blur = true } = {}) {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
            : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        if (blur) {
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('blur', { bubbles: true }));
        }
    }

    function realClick(node) {
        const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
        node.dispatchEvent(new PointerEvent('pointerdown', opts));
        node.dispatchEvent(new MouseEvent('mousedown', opts));
        node.dispatchEvent(new PointerEvent('pointerup', opts));
        node.dispatchEvent(new MouseEvent('mouseup', opts));
        node.click();
    }

    function selectIsEmpty(sel) {
        if (sel.selectedIndex < 0) return true;
        const opt = sel.options[sel.selectedIndex];
        return !opt.value || PLACEHOLDER.test(opt.text.trim());
    }

    function fillText(el, value) {
        if (el.value && el.value.trim() !== '') return null; // never overwrite what's there
        if (el.type === 'email' && !value.includes('@')) return null;
        const prev = el.value;
        setNativeValue(el, value);
        return { restore: () => el.isConnected && setNativeValue(el, prev) };
    }

    function fillSelect(el, value, concept) {
        if (!selectIsEmpty(el)) return null;
        const opts = [...el.options].filter(o => o.value && !o.disabled && !PLACEHOLDER.test(o.text.trim()));
        const i = bestOption(opts.map(o => o.text), value, concept);
        if (i < 0) return null;
        const prev = el.value;
        setNativeValue(el, opts[i].value);
        return { restore: () => el.isConnected && setNativeValue(el, prev) };
    }

    // --- custom dropdowns (react-select, Workday, ARIA comboboxes) and typeaheads
    function comboIsEmpty(el, kind) {
        if (kind === 'input-combo') {
            if (el.value.trim()) return false;
            // Workday multiselect: chosen items show as pills next to the search box
            const wdField = el.closest('[data-automation-id^="formField"]');
            if (wdField?.querySelector('[data-automation-id="selectedItem"]')) return false;
            const control = el.closest('[class*="control"], [class*="Control"]') || el.parentElement?.parentElement;
            const chosen = control?.querySelector('[class*="single-value"], [class*="singleValue"], [class*="multi-value"], [class*="multiValue"]');
            return !chosen || !text(chosen);
        }
        const t = text(el);
        return !t || PLACEHOLDER.test(t);
    }

    function visibleOptions(el) {
        const ids = `${el.getAttribute('aria-controls') || ''} ${el.getAttribute('aria-owns') || ''}`.split(/\s+/).filter(Boolean);
        let opts = ids.flatMap(id => [...(document.getElementById(id)?.querySelectorAll('[role="option"]') || [])]);
        if (!opts.length) {
            opts = [...document.querySelectorAll('[role="option"], [id*="-option-"], [data-automation-id="promptOption"], [data-automation-id="menuItem"]')];
            // Workday nests a promptOption inside its role=option row: keep the row only.
            opts = opts.filter(o => !opts.some(p => p !== o && p.contains(o)));
        }
        return opts.filter(o => isVisible(o) && text(o) && o.getAttribute('aria-disabled') !== 'true');
    }

    async function waitForOptions(el, ms) {
        for (let t = 0; t < ms; t += 100) {
            const opts = visibleOptions(el);
            if (opts.length) return opts;
            await sleep(100);
        }
        return [];
    }

    function closeMenu(el) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    }

    function pressEnter(el) {
        for (const type of ['keydown', 'keypress', 'keyup']) {
            el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        }
    }

    function scrollParent(node) {
        for (; node && node !== document.body; node = node.parentElement) {
            const oy = getComputedStyle(node).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 4) return node;
        }
        return null;
    }

    async function fillCombo(el, kind, value, concept, data = {}) {
        // Workday pre-selects the employer's country (e.g. United States), which
        // then shows the wrong State list. Replace it with the user's country.
        const wrongDefaultCountry = ON_WORKDAY && kind === 'button-combo' && concept === 'country'
            && text(el) && bestOption([text(el)], value, concept) < 0;
        if (!wrongDefaultCountry && !comboIsEmpty(el, kind)) return null;
        let typed = false;
        if (kind === 'input-combo') el.focus();
        realClick(el);
        let opts = await waitForOptions(el, 700);
        let i = bestOption(opts.map(text), value, concept);

        if (i < 0 && kind === 'button-combo' && opts.length) {
            // Long lists (countries) only render what's on screen: scroll to find it.
            const scroller = scrollParent(opts[0].parentElement);
            for (let n = 0; scroller && i < 0 && n < 40; n++) {
                const before = scroller.scrollTop;
                scroller.scrollTop += Math.max(scroller.clientHeight * 0.8, 50);
                await sleep(120);
                opts = visibleOptions(el);
                i = bestOption(opts.map(text), value, concept);
                if (scroller.scrollTop === before) break;
            }
        }

        if (i < 0 && kind === 'input-combo') {
            // Typeahead (e.g. location): type and wait for suggestions.
            // Phone-code pickers list countries ("India (+91)"), so search by country.
            const query = concept === 'city' ? value.split(',')[0]
                : concept === 'country code' && data.country ? String(data.country)
                    : value;
            setNativeValue(el, query, { blur: false });
            if (ON_WORKDAY) pressEnter(el); // Workday searches only on Enter
            typed = true;
            opts = await waitForOptions(el, 2000);
            i = bestOption(opts.map(text), value, concept);
            if (i < 0 && concept === 'city') {
                // try the other common spelling (Bangalore / Bengaluru)
                const alt = CITY_ALIASES[norm(query)];
                if (alt) {
                    setNativeValue(el, alt, { blur: false });
                    if (ON_WORKDAY) pressEnter(el);
                    opts = await waitForOptions(el, 2000);
                    i = bestOption(opts.map(text), alt, concept);
                }
            }
        }
        if (i < 0) {
            closeMenu(el);
            if (typed) setNativeValue(el, '', { blur: false });
            return null;
        }
        realClick(opts[i]);
        await sleep(150);
        return { restore: null }; // custom widgets can't be reliably reverted
    }

    // --- Yes/No radio groups (Lever "cards", Google Forms, ...)
    function optionLabel(radio) {
        return text(radio.labels?.[0]) || radio.getAttribute('aria-label') || radio.value || '';
    }

    function radioGroups() {
        const groups = new Map();
        for (const r of document.querySelectorAll('input[type="radio"], [role="radio"]')) {
            const key = r.name || r.closest('[role="radiogroup"], fieldset') || r.parentElement;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(r);
        }
        return [...groups.values()];
    }

    function commonAncestor(nodes) {
        let a = nodes[0].parentElement;
        while (a && !nodes.every(n => a.contains(n))) a = a.parentElement;
        return a || document.body;
    }

    function groupQuestion(radios) {
        const box = commonAncestor(radios);
        const group = radios[0].closest('[role="radiogroup"]') || box;
        const out = [...labelTexts(group), ...labelTexts(box)];
        if (group.getAttribute('aria-label')) out.unshift(group.getAttribute('aria-label'));
        // Text of the question container minus the option labels.
        let container = box.parentElement;
        for (let i = 0; i < 2 && container && text(container).length < 20; i++) container = container.parentElement;
        let t = text(container);
        for (const r of radios) t = t.replace(optionLabel(r), ' ');
        if (t && t.length < 400) out.push(t);
        return out.filter(Boolean);
    }

    function isChecked(r) {
        return r.checked || r.getAttribute('aria-checked') === 'true';
    }

    function fillRadioGroup(radios, matcher) {
        if (radios.some(r => isChecked(r) || touched.has(r) || r.disabled)) return null;
        if (!radios.some(r => isVisible(r) || (r.labels?.[0] && isVisible(r.labels[0])))) return null;
        const match = matcher.findMatch(groupQuestion(radios));
        if (!match) return null;
        const i = bestOption(radios.map(optionLabel), match.value, match.concept);
        if (i < 0) return null;
        const r = radios[i];
        if (r.tagName === 'INPUT') r.click(); else realClick(r);
        radios.forEach(x => touched.add(x));
        return {
            key: match.storedKey, el: r.labels?.[0] || r,
            restore: () => { if (r.tagName === 'INPUT') { r.checked = false; r.dispatchEvent(new Event('change', { bubbles: true })); } },
        };
    }

    // ------------------------------------------------------------ résumé upload
    function isResumeInput(input) {
        const own = describe(input).join(' ');
        if (NOT_RESUME_WORDS.test(own)) return false; // "Cover letter" input next to the résumé one
        if (RESUME_WORDS.test(own)) return true;
        // Otherwise the nearest heading decides. Workday hides the input a few
        // levels below its "Resume/CV" section title.
        let node = input.parentElement;
        for (let i = 0; node && i < 6; i++, node = node.parentElement) {
            const t = (text(node) || '').slice(0, 300);
            if (RESUME_WORDS.test(t)) return true;
            if (NOT_RESUME_WORDS.test(t)) return false;
        }
        return false;
    }

    function attachResume(input, resume) {
        if (touched.has(input) || input.disabled || input.files?.length) return false;
        const accept = (input.accept || '').toLowerCase();
        if (accept && !accept.includes('pdf') && !accept.includes('application/') && !accept.includes('*')) {
            return false;
        }
        const bytes = Uint8Array.from(atob(resume.data), c => c.charCodeAt(0));
        const file = new File([bytes], resume.name, { type: resume.type || 'application/pdf' });
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        touched.add(input);
        return true;
    }

    // ------------------------------------------------------------ main
    async function fillPage({ manual = false } = {}) {
        if (running) { rerun = true; return { filled: 0, busy: true }; }
        running = true;
        try {
            return await fillPageOnce(manual);
        } finally {
            running = false;
            if (rerun) { rerun = false; scheduleFill(); }
        }
    }

    async function fillPageOnce(manual) {
        const settings = await getSettings();
        if (!manual && (!settings.autoFill || !hostMatches(settings.sites))) return { filled: 0 };
        if (!Object.keys(settings.data).length && !settings.resume) return { filled: 0 };

        const matcher = new FieldMatcher(settings.data);
        const countryKey = Object.keys(matcher.data).find(k => FieldMatcher.conceptOf(k) === 'country');
        const countryValue = countryKey ? matcher.data[countryKey] : '';
        const filled = [];
        let resumeAttached = false;

        for (const el of document.querySelectorAll(FIELD_SELECTOR)) {
            if (el.type === 'file') {
                if (settings.resume && !resumeAttached && isResumeInput(el) && attachResume(el, settings.resume)) {
                    resumeAttached = true;
                    flash(el.closest('div') || el);
                }
                continue;
            }
            if (!isFillable(el)) continue;
            const match = matcher.findMatch(describe(el), el.getAttribute('autocomplete'));
            if (!match) continue;
            const kind = kindOf(el);
            const value = adaptValue(match, el, matcher.data);
            if (!value) continue;

            let res = null;
            try {
                if (kind === 'select') res = fillSelect(el, value, match.concept);
                else if (kind === 'text') res = fillText(el, value);
                else res = await fillCombo(el, kind, value, match.concept, { country: countryValue });
            } catch (e) {
                console.warn('FormFiller: could not fill', describe(el)[0], e);
            }
            touched.add(el);
            if (!res) continue;
            filled.push({ key: match.storedKey, restore: res.restore });
            flash(kind === 'input-combo' ? (el.closest('[class*="control"]') || el) : el);
        }

        for (const radios of radioGroups()) {
            const res = fillRadioGroup(radios, matcher);
            if (!res) continue;
            filled.push(res);
            flash(res.el);
        }

        if (filled.length) lastFill = filled;
        const count = filled.length + (resumeAttached ? 1 : 0);
        if (count) {
            console.log('FormFiller: filled', filled.map(f => f.key), resumeAttached ? '+ résumé' : '');
            showToast(filled.length, resumeAttached);
            chrome.runtime.sendMessage({ type: 'FORM_FILLED', count }).catch(() => { });
        } else if (manual) {
            console.log('FormFiller: no matching empty fields in this frame');
        }
        return { filled: count };
    }

    function undoLastFill() {
        let n = 0;
        for (const f of lastFill) {
            if (f.restore) { f.restore(); n++; }
        }
        lastFill = [];
        return n;
    }

    // Stop refilling a field the user edits or clears themselves.
    document.addEventListener('input', e => {
        if (e.isTrusted && e.target instanceof Element) touched.add(e.target);
    }, true);

    // ------------------------------------------------------------ UI
    function flash(el) {
        const old = el.style.outline;
        el.style.outline = '2px solid #22c55e';
        setTimeout(() => { el.style.outline = old; }, 1800);
    }

    function showToast(fields, resume) {
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647';
        const root = host.attachShadow({ mode: 'closed' }); // page CSS can't touch it
        const box = document.createElement('div');
        box.style.cssText = 'font:14px/1.4 system-ui,sans-serif;background:#16a34a;color:#fff;padding:12px 16px;' +
            'border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center';
        const msg = document.createElement('span');
        msg.textContent = `FormFiller: filled ${fields} field${fields === 1 ? '' : 's'}${resume ? ' + résumé' : ''}`;
        box.append(msg);
        if (fields) {
            const undo = document.createElement('button');
            undo.textContent = 'Undo';
            undo.style.cssText = 'background:#fff;color:#166534;border:0;border-radius:6px;padding:4px 10px;cursor:pointer;font:inherit';
            undo.addEventListener('click', () => { undoLastFill(); host.remove(); });
            box.append(undo);
        }
        root.append(box);
        document.documentElement.append(host);
        setTimeout(() => host.remove(), 6000);
    }

    // ------------------------------------------------------------ triggers
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'FILL_FORM') {
            // Every frame gets this message but only the first reply counts, so a frame
            // that filled something answers right away; the top frame answers "0" a bit
            // later as a fallback; other empty frames stay quiet.
            fillPage({ manual: true }).then(res => {
                if (res.filled) sendResponse(res);
                else if (window === window.top) setTimeout(() => sendResponse(res), 400);
            });
            return true;
        }
        if (message.type === 'UNDO_FILL') {
            sendResponse({ undone: undoLastFill() });
        }
        return false;
    });

    let timer = null;
    function scheduleFill() {
        clearTimeout(timer);
        timer = setTimeout(() => fillPage(), 700);
    }

    (async () => {
        const { autoFill, sites } = await getSettings();
        if (!autoFill || !hostMatches(sites)) return; // other sites: manual only, no observer
        scheduleFill();
        // Job forms often render late or step-by-step: rescan when new fields appear.
        new MutationObserver(mutations => {
            if (running) return; // our own dropdown menus opening/closing
            for (const m of mutations) {
                for (const n of m.addedNodes) {
                    if (n.nodeType === 1 && (n.matches(FIELD_SELECTOR) || n.querySelector(FIELD_SELECTOR))) {
                        scheduleFill();
                        return;
                    }
                }
            }
        }).observe(document.documentElement, { childList: true, subtree: true });
    })();
})();
