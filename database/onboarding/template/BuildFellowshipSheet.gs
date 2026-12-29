/**
 * Kairos branch onboarding sheet (branch fellowships).
 *
 * GENERATED FILE - do not edit by hand. The dropdown lists come from
 * database/onboarding/reference/*.csv and the master branch list
 * database/legacy_data_load/groups/branches.csv. To change them, edit those
 * CSVs and run `npm run onboard:build-template` in packages/database.
 *
 * How to use (central team, once per branch and per sheet):
 *   1. Create a new Google Sheet.
 *   2. Extensions > Apps Script, delete the sample code, paste this whole file, Save.
 *   3. Reload the sheet. A "Kairos onboarding" menu appears (if not, pick
 *      "onOpen" in the Apps Script function dropdown and click Run).
 *   4. Menu > "1. Set up this sheet" (approve the permissions the first time).
 *   5. Share the sheet with the branch contact.
 *
 * When the branch has finished: Menu > "2. Export CSV files". Files are saved
 * into a new Drive folder; put them in database/onboarding/fellowships/<branch>/.
 */

const REFERENCE = {
  "branches": [
    "Accra",
    "Birmingham",
    "Brighton",
    "Bristol",
    "Chatham",
    "Chelmsford",
    "Coventry",
    "Croydon",
    "Freetown",
    "Kharis Phase 2 Barking",
    "Kharis Phase 2 Birmingham",
    "Kharis Phase 2 London",
    "Kharis Phase 2 Peterborough",
    "Kharis Phase 2 Romford",
    "Kharis Phase 2 Southampton",
    "London",
    "Luton",
    "Manchester",
    "Northampton",
    "Nottingham",
    "Orpington",
    "Reading"
  ],
  "regions": [
    "United Kingdom",
    "Greater Accra",
    "Western Area"
  ],
  "branchTypes": [
    "Main",
    "Satellite",
    "Campus",
    "Cell",
    "Online"
  ],
  "leadershipRoles": [
    "Main Pastor",
    "Elder"
  ],
  "appAccess": [
    "None",
    "Branch System Admin",
    "Branch Data Admin",
    "Safeguarding Lead"
  ],
  "honorifics": [
    "Pastor",
    "Rev.",
    "Rev. Dr",
    "Dr",
    "Elder",
    "Mr",
    "Mrs",
    "Miss",
    "Ms"
  ],
  "fellowshipTypes": [
    "K-Groups",
    "Kharis Express",
    "New Breeds",
    "Kharis on Campus",
    "Kharis on Campus Colleges"
  ],
  "departments": [
    "Admin",
    "Audio Messages",
    "Baptism",
    "Careers",
    "Children's Ministry",
    "Choir",
    "Contacts",
    "Creativity",
    "Data Protection",
    "Departmental Heads",
    "Design / Graphic Design",
    "Drama",
    "Evangelism",
    "Events",
    "Finance",
    "First Aid",
    "Follow Up",
    "Guest Relations",
    "Home Visits / Visitation",
    "Hospitality",
    "Host Team",
    "HR",
    "K-Dancers",
    "Kgroup Admin",
    "Live Visuals",
    "Marriage",
    "Media",
    "Membership Admin",
    "Mentees",
    "Music",
    "New Believers",
    "Prayer",
    "Protocol",
    "Safeguarding",
    "Sanctuary Keepers",
    "Security",
    "Service Coordination",
    "Setup",
    "Social Media",
    "Sound",
    "Spoken Word",
    "Styling",
    "Tech",
    "Uniform",
    "Usher",
    "Video Production",
    "Wedding Coordination",
    "Welcome Team",
    "Welfare",
    "Workers"
  ],
  "days": [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday"
  ],
  "genders": [
    "Male",
    "Female"
  ]
};

// Which sheet this script builds: 'leadership' or 'fellowships'.
const SHEET_KIND = 'fellowships';

const MAX_ROWS = 300; // data rows available per tab
const HEADER_COLOUR = '#1f3a5f';

// Column types: text | phone | email | date | time | list:<name> | list-open:<name> | person | person-optional
const BRANCH_NAME_COLUMN = {
  key: 'branch_name',
  label: 'Branch name *',
  type: 'list:branches',
  width: 220,
  note: 'Pick your branch from the list. Do not type it - the spelling must match exactly.',
};

const PEOPLE_TAB = {
  name: 'People',
  file: 'people.csv',
  help: 'List every leader ONCE here, then pick them by email on the other tabs. Email is required: it is their login.',
  columns: [
    { key: 'first_name', label: 'First name *', type: 'text', width: 120 },
    { key: 'middle_name', label: 'Middle name', type: 'text', width: 110 },
    { key: 'last_name', label: 'Last name *', type: 'text', width: 120 },
    { key: 'honorific', label: 'Title', type: 'list-open:honorifics', width: 80, note: 'e.g. Pastor, Dr, Mrs' },
    { key: 'gender', label: 'Gender', type: 'list:genders', width: 80 },
    { key: 'email', label: 'Email *', type: 'email', width: 220, note: 'Required and must be unique. Use the email they will log in with.' },
    { key: 'phone', label: 'Phone', type: 'phone', width: 120, note: 'Keep the leading 0' },
    { key: 'date_of_birth', label: 'Date of birth (YYYY-MM-DD)', type: 'date', width: 150, note: 'Optional' },
  ],
  check: (r) =>
    `=IF(COUNTA(A${r}:H${r})=0,"",IF(OR(A${r}="",C${r}="",F${r}=""),"Need first name, last name and email",IF(COUNTIF($F$2:$F$${MAX_ROWS + 1},F${r})>1,"This email is listed more than once","OK")))`,
};

const TABS_BY_KIND = {
  // Branch, People, Leadership, Departments
  leadership: [
    {
      name: 'Branch',
      file: 'branch.csv',
      maxRows: 1,
      help: 'Fill in ONE row for your branch.',
      columns: [
        BRANCH_NAME_COLUMN,
        { key: 'region_name', label: 'Region *', type: 'list:regions', width: 150, note: 'Pick from the list' },
        { key: 'branch_type', label: 'Branch type *', type: 'list:branchTypes', width: 120, note: 'Pick from the list' },
        { key: 'address', label: 'Address', type: 'text', width: 220, note: 'Where the church meets' },
        { key: 'city', label: 'Town / city', type: 'text', width: 120 },
        { key: 'postal_code', label: 'Postcode', type: 'text', width: 90 },
        { key: 'phone', label: 'Phone', type: 'phone', width: 120, note: 'Keep the leading 0' },
        { key: 'email', label: 'Branch email', type: 'email', width: 200 },
        { key: 'established_date', label: 'Started on (YYYY-MM-DD)', type: 'date', width: 150, note: 'An approximate date is fine, e.g. 2015-09-06' },
      ],
    },
    PEOPLE_TAB,
    {
      name: 'Leadership',
      file: 'leadership.csv',
      help: 'Pastors and elders of the branch, and anyone who should get access to run the branch in the Kairos app.',
      columns: [
        { key: 'email', label: 'Person (email) *', type: 'person', width: 240, note: 'Pick from the People tab' },
        { key: 'leadership_role', label: 'Leadership role', type: 'list:leadershipRoles', width: 140, note: 'Only ONE Main Pastor per branch' },
        { key: 'app_access', label: 'App access', type: 'list:appAccess', width: 170, note: 'Who may run the branch in the Kairos app. Leave as None if unsure.' },
        { key: 'start_date', label: 'Start date (YYYY-MM-DD)', type: 'date', width: 150, note: 'Optional' },
      ],
      check: (r) =>
        `=IF(COUNTA(A${r}:D${r})=0,"",IF(A${r}="","Pick a person",IF(AND(B${r}="",OR(C${r}="",C${r}="None")),"Nothing to load: pick a role or app access","OK")))`,
    },
    {
      name: 'Departments',
      file: 'departments.csv',
      help: 'One row per department that runs in the branch. Pick the name from the list; if it is missing, tell the central team.',
      columns: [
        { key: 'department_name', label: 'Department *', type: 'list:departments', width: 240, note: 'Pick from the list' },
        { key: 'lead_email', label: 'Lead (email)', type: 'person-optional', width: 240, note: 'Pick from the People tab' },
        { key: 'deputy_email', label: 'Deputy (email)', type: 'person-optional', width: 240, note: 'Pick from the People tab' },
        { key: 'description', label: 'Notes', type: 'text', width: 240 },
      ],
      check: (r) =>
        `=IF(COUNTA(A${r}:D${r})=0,"",IF(A${r}="","Pick a department",IF(AND(B${r}<>"",COUNTIF(People!$F$2:$F$${MAX_ROWS + 1},B${r})=0),"Lead is not on the People tab (OK only if listed in another branch)",IF(AND(C${r}<>"",COUNTIF(People!$F$2:$F$${MAX_ROWS + 1},C${r})=0),"Deputy is not on the People tab (OK only if listed in another branch)",IF(B${r}="","No lead yet","OK")))))`,
    },
  ],

  // Branch (name only), People, Fellowships
  fellowships: [
    {
      name: 'Branch',
      file: 'branch.csv',
      maxRows: 1,
      help: 'Pick your branch. This sheet only collects fellowships; the branch itself is set up separately.',
      columns: [BRANCH_NAME_COLUMN],
    },
    PEOPLE_TAB,
    {
      name: 'Fellowships',
      file: 'fellowships.csv',
      help: 'One row per fellowship / Kgroup in the branch.',
      columns: [
        { key: 'fellowship_name', label: 'Fellowship name *', type: 'text', width: 200 },
        { key: 'fellowship_type', label: 'Type *', type: 'list:fellowshipTypes', width: 180 },
        { key: 'leader_email', label: 'Leader (email)', type: 'person-optional', width: 240, note: 'Pick from the People tab' },
        { key: 'co_leader_email', label: 'Co-leader (email)', type: 'person-optional', width: 240, note: 'Pick from the People tab' },
        { key: 'meeting_day', label: 'Meeting day', type: 'list:days', width: 100 },
        { key: 'meeting_time', label: 'Meeting time (HH:MM, 24-hour)', type: 'time', width: 150, note: 'e.g. 19:00' },
        { key: 'description', label: 'Notes', type: 'text', width: 240 },
      ],
      check: (r) =>
        `=IF(COUNTA(A${r}:G${r})=0,"",IF(OR(A${r}="",B${r}=""),"Need a name and a type",IF(AND(C${r}<>"",COUNTIF(People!$F$2:$F$${MAX_ROWS + 1},C${r})=0),"Leader is not on the People tab (OK only if already on the branch leadership sheet)",IF(AND(D${r}<>"",COUNTIF(People!$F$2:$F$${MAX_ROWS + 1},D${r})=0),"Co-leader is not on the People tab (OK only if already on the branch leadership sheet)",IF(C${r}="","No leader yet","OK")))))`,
    },
  ],
};

const TABS = TABS_BY_KIND[SHEET_KIND];

const INSTRUCTIONS_BY_KIND = {
  leadership: [
    'KHARIS - BRANCH LEADERSHIP SHEET',
    '',
    'Thank you for helping us set up your branch. This takes about 20-30 minutes.',
    '',
    'HOW TO FILL IN THIS SHEET',
    '1. Branch tab: pick your branch from the list, then describe it in one row.',
    '2. People tab: list every pastor, elder and department leader ONCE. An email address is required for each person.',
    '3. Leadership tab: pick the people (by email) who are pastors or elders, and anyone who should run the branch in the Kairos app.',
    '4. Departments tab: one row for each department (Choir, Media, Ushers...), with its lead and deputy.',
    '',
    'Fellowships / Kgroups are collected on a separate sheet - you do not need to list them here.',
  ],
  fellowships: [
    'KHARIS - BRANCH FELLOWSHIPS SHEET',
    '',
    'Thank you for helping us set up the fellowships (Kgroups) in your branch.',
    '',
    'HOW TO FILL IN THIS SHEET',
    '1. Branch tab: pick your branch from the list.',
    '2. People tab: list every fellowship leader and co-leader ONCE. An email address is required for each person.',
    '3. Fellowships tab: one row for each fellowship / Kgroup, with its leader and co-leader.',
    '',
    'Pastors, elders and department leaders are collected on a separate sheet. If a fellowship leader is also one of them, list them here as well: we match people by email.',
  ],
};

const INSTRUCTIONS_COMMON = [
  '',
  'RULES THAT KEEP THINGS SIMPLE',
  '- Use the dropdowns wherever they appear. Do not type a different spelling.',
  '- Do not rename, move or delete the column headings.',
  '- Dates look like 2024-03-17 (year-month-day). Times use 24 hours, e.g. 19:00.',
  '- Phone numbers: keep the leading 0.',
  '- Add new rows underneath the last one. Do not leave blank rows in the middle.',
  '- The grey "Check" column on the right tells you if a row needs attention. Aim for every row to say OK.',
  '- We are only collecting leaders for now - you do NOT need to list ordinary members.',
  '',
  'WHEN YOU HAVE FINISHED',
  'Tell the central team. They will check the sheet and load it.',
  '',
  'Your information is only used to set up church administration for Kharis and will be handled in line with our privacy policy.',
];

const LIST_ORDER = ['branches', 'regions', 'branchTypes', 'leadershipRoles', 'appAccess', 'honorifics', 'fellowshipTypes', 'departments', 'days', 'genders'];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Kairos onboarding')
    .addItem('1. Set up this sheet (run once)', 'buildTemplate')
    .addItem('2. Export CSV files', 'exportCsv')
    .addToUi();
}

function colLetter(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function buildTemplate() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert('Set up this sheet?', 'This creates the tabs and clears anything already on them.', ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lists = buildLists(ss);
  buildInstructions(ss);
  TABS.forEach((tab) => buildTab(ss, tab, lists));

  // Order: Instructions first, Lists last (hidden).
  ss.getSheetByName('Instructions').activate();
  ss.moveActiveSheet(1);
  TABS.forEach((tab, i) => {
    ss.setActiveSheet(ss.getSheetByName(tab.name));
    ss.moveActiveSheet(i + 2);
  });
  ss.setActiveSheet(ss.getSheetByName('Instructions'));
  lists.sheet.hideSheet();

  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);
}

function getOrCreate(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (sheet) {
    sheet.clear();
    sheet.clearConditionalFormatRules();
    sheet.getDataRange().clearDataValidations();
  } else {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function buildLists(ss) {
  const sheet = getOrCreate(ss, 'Lists');
  const ranges = {};
  LIST_ORDER.forEach((name, i) => {
    const values = REFERENCE[name] || [];
    sheet.getRange(1, i + 1).setValue(name).setFontWeight('bold');
    if (values.length > 0) {
      sheet.getRange(2, i + 1, values.length, 1).setValues(values.map((v) => [v]));
      ranges[name] = sheet.getRange(2, i + 1, values.length, 1);
    }
  });
  return { sheet, ranges };
}

function buildInstructions(ss) {
  const sheet = getOrCreate(ss, 'Instructions');
  const lines = INSTRUCTIONS_BY_KIND[SHEET_KIND].concat(INSTRUCTIONS_COMMON).map((line) => [line]);
  sheet.getRange(1, 1, lines.length, 1).setValues(lines).setWrap(true).setVerticalAlignment('top');
  sheet.setColumnWidth(1, 760);
  sheet.getRange('A1').setFontSize(16).setFontWeight('bold');
  lines.forEach((line, i) => {
    const text = line[0];
    if (i > 0 && text !== '' && text === text.toUpperCase()) sheet.getRange(i + 1, 1).setFontWeight('bold');
  });
  sheet.setHiddenGridlines(true);
}

function buildTab(ss, tab, lists) {
  const sheet = getOrCreate(ss, tab.name);
  const n = tab.columns.length;
  const rows = tab.maxRows || MAX_ROWS;

  // Header row
  const header = sheet.getRange(1, 1, 1, n);
  header.setValues([tab.columns.map((c) => c.label)]);
  header.setBackground(HEADER_COLOUR).setFontColor('#ffffff').setFontWeight('bold').setWrap(true).setVerticalAlignment('middle');
  sheet.setRowHeight(1, 44);
  sheet.setFrozenRows(1);

  tab.columns.forEach((col, i) => {
    const c = i + 1;
    sheet.setColumnWidth(c, col.width || 140);
    if (col.note) sheet.getRange(1, c).setNote(col.note);
    const body = sheet.getRange(2, c, rows, 1);
    const letter = colLetter(c);

    switch (col.type.split(':')[0]) {
      case 'phone':
        body.setNumberFormat('@');
        break;
      case 'date':
        body.setNumberFormat('yyyy-mm-dd');
        body.setDataValidation(
          SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).setHelpText('Use YYYY-MM-DD, e.g. 2024-03-17').build(),
        );
        break;
      case 'time':
        body.setNumberFormat('@');
        body.setDataValidation(
          SpreadsheetApp.newDataValidation()
            .requireFormulaSatisfied(`=OR(${letter}2="",REGEXMATCH(TO_TEXT(${letter}2),"^([01][0-9]|2[0-3]):[0-5][0-9]$"))`)
            .setAllowInvalid(false)
            .setHelpText('Use 24-hour HH:MM, e.g. 19:00')
            .build(),
        );
        break;
      case 'email':
        body.setDataValidation(
          SpreadsheetApp.newDataValidation()
            .requireFormulaSatisfied(`=OR(${letter}2="",REGEXMATCH(${letter}2,"^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"))`)
            .setAllowInvalid(false)
            .setHelpText('Enter a valid email address')
            .build(),
        );
        break;
      case 'list':
      case 'list-open': {
        const name = col.type.split(':')[1];
        const range = lists.ranges[name];
        if (range) {
          body.setDataValidation(
            SpreadsheetApp.newDataValidation().requireValueInRange(range, true).setAllowInvalid(col.type.startsWith('list-open')).build(),
          );
        }
        break;
      }
      case 'person':
      case 'person-optional': {
        const people = ss.getSheetByName('People');
        if (people) {
          body.setDataValidation(
            SpreadsheetApp.newDataValidation()
              .requireValueInRange(people.getRange(`F2:F${MAX_ROWS + 1}`), true)
              .setAllowInvalid(col.type === 'person-optional')
              .setHelpText('Pick someone from the People tab')
              .build(),
          );
        }
        break;
      }
      default:
        break;
    }
  });

  // Helper "Check" column (not exported)
  if (tab.check) {
    const checkCol = n + 1;
    sheet.getRange(1, checkCol).setValue('Check').setBackground('#6b7280').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setColumnWidth(checkCol, 320);
    const formulas = [];
    for (let r = 2; r <= rows + 1; r++) formulas.push([tab.check(r)]);
    sheet.getRange(2, checkCol, rows, 1).setFormulas(formulas).setBackground('#f3f4f6');
    const rule = SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(`=AND(${colLetter(checkCol)}2<>"",${colLetter(checkCol)}2<>"OK")`)
      .setBackground('#fde68a')
      .setRanges([sheet.getRange(2, checkCol, rows, 1)])
      .build();
    sheet.setConditionalFormatRules([rule]);
  }

  if (tab.help) {
    const noteCell = sheet.getRange(1, 1);
    noteCell.setNote((noteCell.getNote() ? noteCell.getNote() + '\n\n' : '') + tab.help);
  }
}

function csvCell(value) {
  const s = String(value === null || value === undefined ? '' : value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function exportCsv() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const branchSheet = ss.getSheetByName('Branch');
  if (!branchSheet) {
    SpreadsheetApp.getUi().alert('Run "1. Set up this sheet" first.');
    return;
  }
  const branchName = String(branchSheet.getRange('A2').getDisplayValue() || 'branch').trim();
  const slug = branchName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'branch';
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmm');
  const folder = DriveApp.createFolder(`kairos-onboarding-${SHEET_KIND}-${slug}-${stamp}`);

  TABS.forEach((tab) => {
    const sheet = ss.getSheetByName(tab.name);
    const n = tab.columns.length;
    const rows = tab.maxRows || MAX_ROWS;
    const values = sheet.getRange(2, 1, rows, n).getDisplayValues();
    const lines = [tab.columns.map((c) => c.key).join(',')];
    values.forEach((row) => {
      if (row.every((cell) => String(cell).trim() === '')) return;
      lines.push(row.map(csvCell).join(','));
    });
    folder.createFile(tab.file, lines.join('\n') + '\n', MimeType.CSV);
  });

  SpreadsheetApp.getUi().alert(
    'Export finished',
    `Saved ${TABS.length} CSV files in your Drive folder:\n${folder.getName()}\n\nSend the folder to the central team. They will place it in database/onboarding/${SHEET_KIND === 'fellowships' ? 'fellowships' : 'branches'}/${slug}/`,
    SpreadsheetApp.getUi().ButtonSet.OK,
  );
}
