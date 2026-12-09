// Matches form fields to the user's stored data.
//
// A field is described by "candidates" (label text, aria-label, placeholder,
// name, id, autocomplete). Each candidate becomes a set of word tokens.
// A stored key matches when ALL words of the key (or one of its aliases) appear
// in the field's words, and the field has no conflicting qualifier word: key
// "name" must not fill "Company name", "phone" must not fill "Alternate phone",
// "current_ctc" must not fill "Expected CTC".
//
// Labels were collected from real Greenhouse / Lever forms and portal docs:
// see docs/field-research.md.

(() => {
    if (globalThis.FieldMatcher) return; // already loaded (script injected twice)

    // Words that carry no meaning for matching.
    const NOISE = new Set([
        'a', 'an', 'the', 'your', 'you', 'my', 'of', 'in', 'is', 'are', 'what', 'please', 'or',
        'enter', 'provide', 'do', 'have', 'here', 'for', 'to', 'and', 'with', 'on', 'this', 'us',
        'input', 'field', 'form', 'text', 'txt', 'lbl', 'label', 'value', 'box', 'data',
        'required', 'req', 'mandatory', 'optional', 'opt', 'applicant', 'candidate', 'user',
    ]);

    // If the field contains one of these words, the matched phrase must contain it too.
    const HARD_QUALIFIERS = new Set([
        'first', 'last', 'middle', 'given', 'family', 'surname', 'preferred', 'nick', 'nickname',
        'current', 'expected', 'previous', 'desired', 'permanent',
        'alternate', 'alternative', 'secondary', 'other', 'emergency',
        'reference', 'referee', 'referrer', 'manager', 'recruiter',
        'father', 'mother', 'parent', 'guardian', 'spouse',
        'start', 'end', 'birth', 'code', '1', '2', '3', '10th', '12th', 'ssc', 'hsc',
        'pronunciation', 'pronounce', 'pronouns',
    ]);
    // Softer: allowed when any alias of the same key contains the word
    // (so "University / College" can fill the "college" key).
    const SOFT_QUALIFIERS = new Set([
        'company', 'employer', 'organization', 'organisation',
        'school', 'college', 'university', 'institute', 'institution',
    ]);

    // Concepts: canonical key -> aliases (phrases seen on real forms).
    //   not:  words that rule the concept out ("authorized to work" vs a sponsorship question)
    //   long: may match long question text (Yes/No questions are full sentences)
    const CONCEPTS = {
        // personal
        'name': { aliases: ['full name', 'legal name', 'your name', 'complete name'] },
        'first name': { aliases: ['given name', 'fname', 'legal first name', 'first'] },
        'middle name': { aliases: ['middle'] },
        'last name': { aliases: ['family name', 'surname', 'lname', 'legal last name'] },
        'preferred name': { aliases: ['preferred first name', 'nickname'] },
        'email': { aliases: ['e mail', 'email address', 'mail id', 'email id'] },
        'phone': { not: ['device', 'extension', 'type'], aliases: ['mobile', 'mobile number', 'mobile no', 'cell', 'telephone', 'contact number', 'phone number', 'whatsapp', 'contact no', 'mobile code', 'phone with code', 'mobile with code'] },
        'phone type': { aliases: ['phone device type', 'device type'] },
        'country code': { aliases: ['dial code', 'isd code', 'calling code', 'phone code', 'country phone code', 'mobile country code', 'phone country code'] },
        'alternate phone': { aliases: ['alternate mobile', 'alternate number', 'alternative number', 'alternative mobile', 'secondary phone', 'alternate contact number', 'other phone'] },
        'date of birth': { aliases: ['dob', 'birth date', 'birthday', 'date birth'] },
        'gender': { aliases: ['sex'] },
        'father name': { aliases: ['fathers name', 'father'] },
        'mother name': { aliases: ['mothers name', 'mother'] },
        // address
        'address line 1': { aliases: ['address', 'street address', 'address line', 'current address', 'residential address', 'correspondence address'] },
        'address line 2': { aliases: ['apartment', 'suite', 'landmark'] },
        'city': { aliases: ['location', 'current location', 'current city', 'city of residence', 'town'] },
        'state': { aliases: ['province', 'state province', 'region'] },
        'country': { aliases: ['country of residence', 'country region'] },
        'pincode': { aliases: ['pin code', 'pin', 'postal code', 'zip code', 'zip', 'postcode', 'zip postal code', 'current pincode', 'current pin code'] },
        // links
        'linkedin': { aliases: ['linkedin profile', 'linkedin url'] },
        'github': { aliases: ['github profile', 'github url'] },
        'portfolio': { aliases: ['website', 'personal website', 'portfolio url', 'personal site', 'portfolio link'] },
        'twitter': { aliases: ['twitter url', 'twitter profile', 'x profile'] },
        'leetcode': { aliases: ['leetcode profile', 'leetcode url'] },
        // work
        'current company': { aliases: ['current employer', 'company', 'employer', 'organization', 'org', 'company name', 'current organization', 'current previous employer', 'current previous company'] },
        'current title': { aliases: ['current designation', 'designation', 'job title', 'current role', 'current position', 'current job title', 'current previous job title'] },
        'experience': { aliases: ['years experience', 'total experience', 'total years experience', 'experience years', 'work experience', 'general experience', 'relevant experience'] },
        'current ctc': { aliases: ['ctc', 'current salary', 'current compensation', 'current package', 'present salary', 'present ctc', 'current annual ctc', 'current fixed ctc'] },
        'expected ctc': { aliases: ['expected salary', 'salary expectation', 'salary expectations', 'expected compensation', 'expected package', 'desired salary', 'desired compensation'] },
        'notice period': { aliases: ['notice', 'how soon can join', 'joining time', 'earliest start', 'when can join', 'availability join', 'current notice period', 'notice period current'] },
        // education
        'college': { not: ['high', 'secondary'], aliases: ['university', 'institute', 'institution', 'college name', 'university name', 'school or university', 'school university', 'school name'] },
        'degree': { aliases: ['qualification', 'highest qualification', 'highest degree', 'education', 'highest education'] },
        'branch': { aliases: ['specialization', 'specialisation', 'major', 'stream', 'discipline', 'field study'] },
        'graduation year': { aliases: ['year graduation', 'passing year', 'year passing', 'batch', 'graduation date'] },
        'cgpa': { aliases: ['gpa', 'cgpa percentage', 'graduation percentage'] },
        'class 10 percent': { aliases: ['10th percentage', '10th marks', '10th', 'ssc percentage', 'ssc', 'class 10'] },
        'class 12 percent': { aliases: ['12th percentage', '12th marks', '12th', 'hsc percentage', 'hsc', 'class 12'] },
        'skills': { aliases: ['key skills', 'technical skills', 'primary skills', 'skill set'] },
        'summary': { aliases: ['professional summary', 'about yourself', 'tell about yourself', 'profile summary'] },
        // yes / no questions
        'authorized to work': { aliases: ['authorized work', 'authorised work', 'legally authorized', 'work authorization', 'eligible work', 'right work', 'work permit'], not: ['sponsorship', 'sponsor'], long: true },
        'needs sponsorship': { aliases: ['sponsorship', 'require sponsorship', 'visa sponsorship', 'sponsor', 'need sponsorship'], long: true },
        'willing to relocate': { aliases: ['relocate', 'relocation', 'open relocation'], long: true },
        'worked here before': { aliases: ['ever worked', 'previously worked', 'ever been employed', 'ever employed', 'previously employed', 'previously been employed', 'former employee', 'worked before'], long: true },
        'over 18': { aliases: ['18 years', 'least 18', '18 older', 'above 18'], long: true },
        'source': { aliases: ['how did hear', 'where did hear', 'hear about', 'how did get know', 'how did come know', 'how did find', 'referral source'], long: true },
    };

    // HTML autocomplete tokens -> concept, very reliable when present.
    const AUTOCOMPLETE = {
        'name': 'name', 'given-name': 'first name', 'additional-name': 'middle name', 'family-name': 'last name',
        'nickname': 'preferred name', 'email': 'email', 'tel': 'phone', 'tel-national': 'phone',
        'tel-country-code': 'country code', 'organization': 'current company', 'organization-title': 'current title',
        'address-line1': 'address line 1', 'address-line2': 'address line 2', 'street-address': 'address line 1',
        'address-level2': 'city', 'address-level1': 'state', 'country-name': 'country', 'country': 'country',
        'postal-code': 'pincode', 'bday': 'date of birth', 'sex': 'gender', 'url': 'portfolio',
    };

    const MAX_EXTRA_SHORT = 6;   // field words beyond the phrase, for normal fields
    const MAX_EXTRA_LONG = 30;   // for Yes/No style questions

    function tokenize(text) {
        if (!text) return [];
        return String(text)
            .replace(/([a-z])([A-Z])/g, '$1 $2')       // firstName -> first Name
            .replace(/([a-zA-Z])(\d)/g, '$1 $2')       // line1 -> line 1
            .toLowerCase()
            .replace(/e-mail/g, 'email')
            .replace(/\blinked in\b/g, 'linkedin')     // undo the camelCase split for brands
            .replace(/\bgit hub\b/g, 'github')
            .replace(/\bleet code\b/g, 'leetcode')
            .split(/[^a-z0-9]+/)
            .filter(t => (t && t.length > 1) || /^[1-3]$/.test(t))
            .filter(t => !NOISE.has(t) && !/^\d{3,}$/.test(t));
    }

    const canon = text => tokenize(text).join(' ');

    // Which concept does a user key belong to? ("mobile" -> phone, "relocate" -> willing to relocate)
    const CONCEPT_BY_PHRASE = new Map();
    for (const [c, def] of Object.entries(CONCEPTS)) CONCEPT_BY_PHRASE.set(canon(c), c);
    for (const [c, def] of Object.entries(CONCEPTS)) {
        for (const a of def.aliases) if (!CONCEPT_BY_PHRASE.has(canon(a))) CONCEPT_BY_PHRASE.set(canon(a), c);
    }
    const conceptOf = key => CONCEPT_BY_PHRASE.get(canon(key)) || null;

    class FieldMatcher {
        constructor(storedData) {
            this.data = FieldMatcher.withDerivedValues(storedData || {});
            this.phrases = []; // { key, concept, words, family, not, long }
            for (const key of Object.keys(this.data)) {
                const words = tokenize(key);
                if (!words.length) continue;
                const concept = conceptOf(key);
                const def = concept ? CONCEPTS[concept] : {};
                const lists = [words];
                if (concept) lists.push(tokenize(concept), ...def.aliases.map(tokenize));
                const family = new Set(lists.flat());
                const not = new Set(def.not || []);
                for (const w of lists) {
                    if (w.length) this.phrases.push({ key, concept, words: w, family, not, long: !!def.long });
                }
            }
        }

        // name <-> first/last name, so users only have to store one form.
        static withDerivedValues(stored) {
            const out = { ...stored };
            const find = c => Object.keys(out).find(k => conceptOf(k) === c && String(out[k]).trim());
            const nameKey = find('name');
            const firstKey = find('first name');
            const lastKey = find('last name');
            if (nameKey) {
                const parts = String(out[nameKey]).trim().split(/\s+/);
                if (!firstKey && parts.length > 1) out['first name'] = parts.slice(0, -1).join(' ');
                if (!lastKey && parts.length > 1) out['last name'] = parts[parts.length - 1];
            } else if (firstKey && lastKey) {
                out['full name'] = `${out[firstKey]} ${out[lastKey]}`.trim();
            }
            // Workday asks for a phone device type; almost everyone means Mobile.
            if (find('phone') && !find('phone type')) out['phone type'] = 'Mobile';
            return out;
        }

        static tokenize(text) { return tokenize(text); }
        static conceptOf(key) { return conceptOf(key); }

        // Score one phrase against one candidate's words. 0 = no match.
        static score(p, fieldWords) {
            if (!p.words.length || !fieldWords.length) return 0;
            const field = new Set(fieldWords);
            if (!p.words.every(w => field.has(w))) return 0;
            const phrase = new Set(p.words);
            for (const w of field) {
                if (p.not.has(w)) return 0;
                if (p.long) continue; // Yes/No questions are sentences; their wording varies too much
                if (HARD_QUALIFIERS.has(w) && !phrase.has(w)) return 0;       // "company name" vs "name"
                if (SOFT_QUALIFIERS.has(w) && !p.family.has(w)) return 0;
            }
            const extra = field.size - phrase.size;
            // one-word phrases ("notice", "city") need a short label, else "…Privacy Notice" matches
            const maxExtra = p.long ? MAX_EXTRA_LONG : phrase.size === 1 ? 3 : MAX_EXTRA_SHORT;
            if (extra > maxExtra) return 0;
            // More matched words beats fewer; fewer leftover words breaks ties;
            // a phrase ending in the field's last word (its head noun) wins remaining ties
            // ("Current city pincode" is a pincode, not a city).
            const head = fieldWords[fieldWords.length - 1] === p.words[p.words.length - 1] ? 3 : 0;
            return phrase.size * 10 - extra + head;
        }

        // Returns { storedKey, concept, value, score } or null.
        findMatch(candidates, autocomplete) {
            const lists = candidates.map(tokenize).filter(l => l.length);
            const acConcept = AUTOCOMPLETE[(autocomplete || '').trim().toLowerCase().split(/\s+/).pop()];
            if (acConcept) lists.unshift(tokenize(acConcept));

            let best = null;
            for (const fieldWords of lists) {
                for (const p of this.phrases) {
                    const s = FieldMatcher.score(p, fieldWords);
                    if (s > 0 && (!best || s > best.score)) best = { storedKey: p.key, concept: p.concept, score: s };
                }
            }
            if (!best) return null;
            const value = this.data[best.storedKey];
            return value !== undefined && String(value).trim() ? { ...best, value: String(value).trim() } : null;
        }
    }

    globalThis.FieldMatcher = FieldMatcher;
})();
