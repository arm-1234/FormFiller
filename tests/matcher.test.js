// Matcher tests. Labels come from real Greenhouse / Lever forms (docs/field-research.md).
// Run on macOS:  cat field-matcher.js tests/matcher.test.js > /tmp/t.js && osascript -l JavaScript /tmp/t.js
const data = {
  name: 'Md Arman Ansari', email: 'me@example.com', phone: '6000000000', country_code: '+91',
  alternate_phone: '7000000000', date_of_birth: '2003-05-21', gender: 'Male', father_name: 'Father Name',
  address_line1: '12 MG Road', address_line2: 'Near Park', city: 'Bangalore', state: 'Karnataka',
  country: 'India', pincode: '560001',
  linkedin: 'linkedin.com/in/armsri', github: 'github.com/arm-1234', portfolio: 'arm.dev',
  current_company: 'Allen Digital', current_title: 'Software Engineer', experience: '1.7',
  current_ctc: '12', expected_ctc: '20', notice_period: '30 days',
  college: 'NIT Srinagar', degree: 'B.Tech', branch: 'IT', graduation_year: '2025', cgpa: '8.23',
  class_10_percent: '90', class_12_percent: '85', skills: 'Go', summary: 'Backend engineer',
  authorized_to_work: 'Yes', needs_sponsorship: 'No', willing_to_relocate: 'Yes',
  worked_here_before: 'No', over_18: 'Yes', source: 'LinkedIn',
};
const m = new FieldMatcher(data);
const k = (c, ac) => { const r = m.findMatch(c, ac); return r ? r.storedKey : null; };
const v = (c, ac) => { const r = m.findMatch(c, ac); return r ? r.value : null; };
const cases = [
  // names (Greenhouse split, Lever/Ashby single)
  ['First Name', ['First Name'], 'first name'],
  ['first name value', v(['firstName']), 'Md Arman'],
  ['Last Name value', v(['Last Name']), 'Ansari'],
  ['Full name (Lever)', ['Full name ✱'], 'name'],
  ['Name', ['Name'], 'name'],
  ['Legal first name', ['Legal First Name'], 'first name'],
  ['Preferred First Name stays empty', ['Preferred First Name'], null],
  ['Name pronunciation stays empty', ['Name Pronunciation | How do you pronounce your name?'], null],
  ['Emergency contact name', ['Emergency contact name'], null],
  ["Father's name", ["Father's Name"], 'father_name'],
  ["Mother's name not father", ["Mother's Name"], null],
  // contact
  ['Email (required)', ['Email (required)'], 'email'],
  ['E-mail address', ['E-mail address'], 'email'],
  ['Mobile Number', ['Mobile Number'], 'phone'],
  ['Alternate mobile', ['Alternate Mobile Number'], 'alternate_phone'],
  ['tel autocomplete', ['x1'], 'phone', 'tel'],
  ['Country code', ['Country code'], 'country_code'],
  ['Mobile (+Code)', ['Mobile (+Code)'], 'phone'],
  ['Mobile country code -> code', ['Mobile country code'], 'country_code'],
  ['Date of birth', ['Date of Birth'], 'date_of_birth'],
  ['DOB', ['DOB'], 'date_of_birth'],
  // address
  ['Address line 1', ['Address Line 1'], 'address_line1'],
  ['Address line 2', ['Address Line 2'], 'address_line2'],
  ['Address', ['Address'], 'address_line1'],
  ['Permanent address stays empty', ['Permanent Address'], null],
  ['Pincode', ['Pincode'], 'pincode'],
  ['PIN code', ['PIN Code'], 'pincode'],
  ['Postal code', ['Postal Code'], 'pincode'],
  ['ZIP / Postal', ['ZIP / Postal Code'], 'pincode'],
  ['Current city pincode', ['Current city pincode'], 'pincode'],
  ['Permanent pincode stays empty', ['Permanent city pin code'], null],
  ['City', ['City'], 'city'],
  ['Location (Greenhouse)', ['Location'], 'city'],
  ['Current location (Lever)', ['Current location ✱'], 'city'],
  ['State', ['State'], 'state'],
  ['Country/Region', ['Country/Region'], 'country'],
  ['postal-code autocomplete', ['zz'], 'pincode', 'postal-code'],
  // links (Greenhouse + Lever labels / names)
  ['LinkedIn Profile', ['LinkedIn Profile'], 'linkedin'],
  ['Linkedin Profile URL', ['Linkedin Profile URL'], 'linkedin'],
  ['LinkedIn Profile Link', ['LinkedIn Profile Link'], 'linkedin'],
  ['urls[LinkedIn]', ['urls[LinkedIn]'], 'linkedin'],
  ['GitHub URL', ['GitHub URL'], 'github'],
  ['Github / Stack Overflow URL', ['Github / Stack Overflow URL'], 'github'],
  ['Portfolio URL', ['Portfolio URL'], 'portfolio'],
  ['Website', ['Website'], 'portfolio'],
  ['Other website stays empty', ['Other Website'], null],
  // work
  ['Current company (Lever)', ['Current company ✱'], 'current_company'],
  ['current or previous employer', ['Who is your current or previous employer?'], 'current_company'],
  ['current or previous job title', ['What is your current or previous job title?'], 'current_title'],
  ['Previous employer stays empty', ['Previous employer'], null],
  ['Company name -> company', ['Company name'], 'current_company'],
  ['Designation', ['Current Designation'], 'current_title'],
  ['Title alone stays empty', ['Title'], null],
  ['Total Years of experience', ['Total Years of experience ✱'], 'experience'],
  ['current CTC question', ['What is your current CTC ✱'], 'current_ctc'],
  ['Current Compensation (Yearly)', ['Current Compensation (Yearly) ✱'], 'current_ctc'],
  ['Expected Compensation (Yearly)', ['Expected Compensation (Yearly) ✱'], 'expected_ctc'],
  ['Expected CTC', ['What is your expected CTC ✱'], 'expected_ctc'],
  ['CTC alone -> current', ['CTC'], 'current_ctc'],
  ['Notice Period (In days)', ['Notice Period (In days) ✱'], 'notice_period'],
  ['Notice in current employment (Groww)', ['What is the notice period in your current employment?'], 'notice_period'],
  ['Privacy Notice stays empty', ['Please confirm receipt of the above linked Global Data Privacy Notice and US Arbitration Agreement'], null],
  ['Short privacy notice stays empty', ['Please confirm receipt of the above linked Global Data Privacy Notice'], null],
  ['US city and state question stays empty', ['If located in the US, in what city and state do you reside?'], null],
  // education
  ['University / College', ['University / College'], 'college'],
  ['High school is not college', ['High school name'], null],
  ['Highest Qualification', ['Highest Qualification'], 'degree'],
  ['Specialization', ['Specialization'], 'branch'],
  ['Year of passing', ['Year of passing'], 'graduation_year'],
  ['CGPA', ['CGPA'], 'cgpa'],
  ['10th percentage', ['10th Percentage'], 'class_10_percent'],
  ['12th percentage', ['12th Percentage'], 'class_12_percent'],
  ['Key skills', ['Key Skills'], 'skills'],
  // yes / no questions (Greenhouse + Lever)
  ['authorized (Stripe)', ['Are you legally authorized to work in the country where the job is located?'], 'authorized_to_work'],
  ['authorized (Lever)', ['Are you legally authorized to work in the country for which you are applying? ✱'], 'authorized_to_work'],
  ['sponsorship long', ['Will you now or in the future require company sponsorship to retain or extend your work authorization?'], 'needs_sponsorship'],
  ['sponsorship visa', ['Will you require sponsorship for employment visa status now or in the future?'], 'needs_sponsorship'],
  ['relocate Bangalore', ['Are you willing to relocate to Bangalore? ✱'], 'willing_to_relocate'],
  ['worked at Airbnb', ['Are you currently or have you ever worked for Airbnb in any capacity?'], 'worked_here_before'],
  ['employed by Stripe', ['Have you ever been employed by Stripe or a Stripe affiliate?'], 'worked_here_before'],
  ['previously worked Databricks', ['Do you currently or have you previously worked for Databricks in the past?'], 'worked_here_before'],
  ['18 years', ['Are you at least 18 years of age?'], 'over_18'],
  ['how did you hear', ['How did you hear about this job?'], 'source'],
  ['how did you get to know', ['How did you get to know about this role? ✱'], 'source'],
  // things that must stay empty
  ['long unrelated question', ['Please describe a project where your name appeared in the credits and what you learned from it'], null],
  ['Why do you want to work here', ['Why do you want to work at Discord?'], null],
  ['Username', ['Username'], null],
  ['Payment reference', ['Payment reference'], null],
];
let fails = 0;
for (const [label, cand, want, ac] of cases) {
  const got = Array.isArray(cand) ? k(cand, ac) : cand;
  const ok = got === want; if (!ok) fails++;
  if (!ok) console.log('FAIL ' + label + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
}
console.log(fails ? fails + ' of ' + cases.length + ' FAILED' : 'ALL ' + cases.length + ' PASSED');
