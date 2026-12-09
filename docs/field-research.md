# Job-portal form field research (Dec 2026)

**Method**
- **Greenhouse and Lever:** I pulled real application forms from public job boards and APIs and counted how each field is labelled. That's 32 Greenhouse applications from Stripe, Airbnb, Discord, Databricks, Figma, Coinbase, Groww and InMobi, plus 8 Lever applications from Palantir, CRED, Zeta and Meesho.
- **Everything else:** Ashby, Workday, Naukri, LinkedIn and Indian campus forms come from public documentation and search results, so they are **less certain**.

## 1. What each portal asks

### Greenhouse (measured: 32 forms)
| Label (exact) | Seen | `name` attr | Notes |
|---|---|---|---|
| First Name / Last Name | 32/32 | `first_name`, `last_name` | always split |
| Email / Phone | 32/32 | `email`, `phone` | phone usually without a separate country code |
| Resume/CV | 32/32 | `resume` (file) or `resume_text` | |
| Location | 29/32 | `location` + hidden `latitude`/`longitude` | **typeahead: you must pick a suggestion** |
| Cover Letter | 23/32 | `cover_letter` (file/text) | must NOT get the résumé |
| LinkedIn Profile / Linkedin Profile URL / LinkedIn Profile Link | 26/32 | `question_<id>` | label wording varies |
| Preferred First Name | 12/32 | `preferred_name` | should stay empty unless the user sets it |
| Website / Other Website | 13/32 | `question_<id>` | |
| How did you hear about this job? | 13/32 | | text or dropdown |
| Who is your **current or previous** employer? / job title? | 4/32 | | ⚠ the current matcher rejects these (see §3) |
| Work authorisation / sponsorship / "worked here before?" / 18+ | very common | | **Yes/No dropdowns** |
| Notice period (Groww) | | | dropdown |
| Gender, race, veteran, disability, pronouns | EEO section | | optional: leave for the user |
| "Why do you want to work at X?" | common | textarea | free text (AI later) |

The new Greenhouse UI (job-boards.greenhouse.io) draws its dropdowns as **custom React comboboxes, not `<select>`**.

### Lever (measured: 8 forms)
| Label | `name` attr | Notes |
|---|---|---|
| **Full name** (single field) | `name` | no first/last split |
| Email, Phone | `email`, `phone` | |
| Current location | `location` | typeahead |
| Current company | `org` | |
| LinkedIn URL / GitHub URL / Portfolio URL / Twitter URL / Other website / Naukri URL | `urls[LinkedIn]`, `urls[GitHub]`, `urls[Portfolio]`, … | |
| Resume/CV | `resume` (file) | |
| Custom "cards" (India companies) | `cards[...]` | **Total Years of experience**, **Current Compensation (Yearly)**, **Expected Compensation (Yearly)**, **Notice Period (In days)**, "What is your current CTC", "Are you based out of Bangalore?", "Willing to relocate to Bangalore?", "How did you get to know about this role?", Gender, university |

Lever's custom questions are mostly **radio buttons and checkboxes** (126 of 180 custom inputs).

### Ashby (docs)
- Built-in fields are `_systemfield_name` (one name field), `_systemfield_email` and `_systemfield_resume`. Location, education and social links are common. Custom question IDs are generated per form.

### Workday (not verified)
- Search turned up no public list of Workday's form field IDs. From general knowledge: it's a multi-step wizard, labels are linked to inputs, and the dropdowns (country, phone device type, "How did you hear") are **custom listbox buttons**. It asks for legal first/last name, address line 1, city, state, **postal code**, and phone with a separate country code and device type.

### Naukri, LinkedIn Easy Apply, Indian company forms (docs/search)
- **Naukri** defaults to screening questions on experience, key skills, designation, CTC, current location, education and notice period. Notice period is often **bucketed** ("< 1 month", "1 month", "2 months", "3 months").
- **LinkedIn Easy Apply** asks name, email and phone (mobile optional), plus employer questions such as years of experience with a skill and Yes/No authorisation/relocation questions.
- **Campus, TCS and Google Forms** ask for full name, **father's / mother's name**, **date of birth**, mobile + **alternate mobile**, **current and permanent pincode**, address, **highest qualification**, and sometimes Aadhaar. Google Forms connects each question's title to its input through `aria-labelledby`.

## 2. One concept, many labels

| Concept | Labels seen |
|---|---|
| full name | Full name, Name, Legal name, Candidate name |
| first / last | First Name, Given name, Legal first name / Last Name, Surname, Family name |
| phone | Phone, Mobile, Mobile Number, Contact number, Cell, "Mobile (+Code)" |
| location | Location, Current location, Current city, "If located in the US, in what city and state…", "From where do you intend to work?" |
| pincode | Pincode, PIN code, Postal code, ZIP code, ZIP / Postal code |
| company | Current company, Current employer, Who is your current or previous employer?, Organization |
| title | Current job title, Designation, What is your current or previous job title? |
| experience | Total years of experience, Years of experience, Experience (years), General Experience (Yrs) |
| current pay | Current CTC, Current Compensation (Yearly), Current salary, What is your current CTC |
| expected pay | Expected CTC, Expected Compensation (Yearly), Salary expectation, Desired salary |
| notice | Notice period, Notice Period (In days), What is the notice period in your current employment?, How soon can you join? |
| source | How did you hear about this job?, How did you get to know about this role?, Source |
| LinkedIn | LinkedIn, LinkedIn Profile, LinkedIn URL, Linkedin Profile URL, LinkedIn Profile Link |

## 3. Gaps in FormFiller that this exposes

1. **Custom dropdowns.** These are the React comboboxes on Greenhouse, Workday listbox buttons and Ashby. FormFiller only handles native `<select>`, so these are skipped today.
2. **Yes/No questions.** Radio buttons (Lever) and Yes/No dropdowns (Greenhouse) for authorisation, sponsorship, relocation, "worked here before?" and 18+ are currently skipped.
3. **A matcher bug.** "Who is your **current or previous** employer?" contains the word *previous*, which blocks `current_company`.
4. **Values need converting for the field:**
   - Notice period `30 days` should become `30` when the label says "in days" or the field is a number, or become the right bucket in a dropdown.
   - CTC stored as lakhs should become rupees when the label says so.
   - Phone with or without the country code.
5. **Missing fields:** address lines, state, pincode, DOB, gender, father's name, alternate phone, branch, 10th/12th %, preferred name, Twitter, LeetCode.
6. **Location typeaheads** (Greenhouse and Lever) need a suggestion picked after typing.

## Sources
- Greenhouse Job Board API (public): https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{id}?questions=true
- Lever Postings API + public apply pages: https://api.lever.co/v0/postings/{company}, https://jobs.lever.co/{company}/{id}/apply
- [Ashby: Creating a custom careers page](https://developers.ashbyhq.com/docs/creating-a-custom-careers-page), [Ashby application forms](https://docs.ashbyhq.com/application-forms)
- [Naukri: auto-generated questionnaire](https://recruiterzone.naukri.com/?p=5721), [Naukri: custom questions](https://recruiterzone.naukri.com/custom-questions-with-job-posting)
- [LinkedIn Easy Apply integration](https://developer.linkedin.com/docs/lts/easy-apply)
- [Campus recruitment Google Form example](https://docs.google.com/forms/d/e/1FAIpQLSeXP0V4-lUN560r7WJcwnctO4YxY-l2IZ-DGM5FNQ7--Hjygg/viewform), [APSSDC job-fair registration](https://docs.google.com/forms/d/e/1FAIpQLSeurgboWUHSRzQnEDtCdHBNPGX1DMiisD1zyhMFS-f1I79r7Q/viewform), [TCS NextStep registration manual](https://www.tcs.com/content/dam/global-tcs/en/pdfs/who-we-are/careers/tcs-nextstep-registration-manual-sigmahiring-2024.pdf)
