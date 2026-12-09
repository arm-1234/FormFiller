# 🚀 FormFiller

A Chrome extension that fills job application forms with your saved details and attaches your résumé. It works on Greenhouse, Lever, Workday, Ashby and most other sites.

## ✨ Features

- **Auto-fill on job sites.** Forms on the sites in your list fill by themselves, including forms that appear step by step. On any other site, click **Fill Form Now** or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>.
- **Built from real forms.** The field names and wording come from real Greenhouse and Lever applications plus Workday, Ashby, Naukri and campus forms (see [docs/field-research.md](docs/field-research.md)). It knows that *Full name*, *First/Last name*, *Legal first name* and *Surname* are all your name, and that *Pincode*, *PIN code*, *Postal code* and *ZIP* are the same field.
- **Yes/No questions.** Work authorisation, visa sponsorship, relocation, "worked here before?" and 18+ are answered from your saved answers, as radio buttons or dropdowns.
- **Custom dropdowns.** Handles Greenhouse/Ashby-style comboboxes, Workday-style dropdowns, and location typeaheads (it finds "Bengaluru" when you saved "Bangalore").
- **Value conversion.** Notice period `30 days` becomes `30` for "(In days)" fields or "1 month" in a dropdown. CTC `12` becomes `1200000` when the form asks for INR. Phone gets `+91` when the label asks for a code, and dates are converted for date pickers.
- **Résumé upload.** Save your PDF once and it's attached to résumé/CV fields. Cover-letter fields are skipped.
- **Safe by default.** It never overwrites what's already there. It never touches passwords or checkboxes, or fields like *Preferred name*, *Alternate phone*, *Permanent address* or *Emergency contact* unless you saved a value for them.
- **Undo.** The toast and the popup both have an Undo button. Custom dropdowns can't be undone automatically.

## 📥 Installation

1. Clone or download this repository.
2. Open `chrome://extensions/` and turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.

## 🚦 Quick start

1. Add your details. The quickest way is to edit [`sample-profile.json`](sample-profile.json) and click **Import JSON** in the popup (empty values are skipped). You can also add keys one by one in the popup. Supported keys:

   | Group | Keys |
   |---|---|
   | Personal | `name`, `preferred_name`, `email`, `phone`, `country_code`, `alternate_phone`, `date_of_birth`, `gender`, `father_name` |
   | Address | `address_line1`, `address_line2`, `city`, `state`, `country`, `pincode` |
   | Links | `linkedin`, `github`, `portfolio`, `twitter`, `leetcode` |
   | Work | `current_company`, `current_title`, `experience`, `current_ctc`, `expected_ctc` (in lakhs), `notice_period` |
   | Education | `college`, `degree`, `branch`, `graduation_year`, `cgpa`, `class_10_percent`, `class_12_percent` |
   | Yes/No answers | `authorized_to_work`, `needs_sponsorship`, `willing_to_relocate`, `worked_here_before`, `over_18`, `source` |
   | Long text | `skills`, `summary` |

   Any other key works too: it fills fields whose label contains all of the key's words. **Export JSON** saves a backup.
2. Under **Résumé**, choose your PDF (max 4 MB).
3. Under **Auto-fill sites**, check the list and use **Add this site** for any other job portals you use.
4. Open a job application. Filled fields flash green, and a toast offers **Undo**.

### Workday

Workday needs a free account per company. FormFiller fills your email on the sign-up page, but you type the password. The best route is:

1. Choose **Autofill with Resume**. Workday reads your résumé and fills in your work history, education and their dates. FormFiller does not fill repeating sections like these.
2. On every step (My Information, Application Questions, …), FormFiller fills only the fields that are still empty: name, address, phone (device type defaults to *Mobile*, so add a `phone_type` key to change it), *How did you hear about us*, *Previously worked here* and the Yes/No questions. It also replaces the default Country with yours, because Workday shows the State list for whatever Country is selected.
3. Check each page and click **Save and Continue** yourself. FormFiller never submits anything.

### Company careers pages

Many company sites embed Greenhouse, Lever or Workday. Those forms auto-fill as usual. For any other site, press **Fill Form Now** or **Alt+Shift+F**. If you use a site often, open the popup there and click **Add this site**.

## 🧪 Tests

- Matcher (macOS):
  ```bash
  cat field-matcher.js tests/matcher.test.js > /tmp/t.js && osascript -l JavaScript /tmp/t.js
  ```
- Filling in a real page: open `tests/form-test.html` in Chrome. It shows PASS/FAIL for each field.

## 🔒 Privacy

Your data and résumé are stored only in your browser (`chrome.storage.local`). Nothing is sent anywhere.
