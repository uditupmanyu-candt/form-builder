/*
 * Form Builder — what each sheet type means to an author.
 *
 * One entry per tab: the sheet columns it owns (in sheet order, for new rows), and the
 * settings panel groups. Each setting maps to ONE sheet column; `input` picks the control:
 *   text | textarea | number | toggle | select | options | rule
 * A blank cell shows the first choice of a select (the block's default) until it is changed.
 * `when(row)` hides a setting that doesn't apply (a date never shows "Max chars").
 * Any sheet column not listed here still shows, under "Other columns", so nothing is lost.
 * To support a new block column: add it to `columns` and to a group.
 */

const isNumber = (r) => /^number$/i.test(r.Constraint);
const isStatic = (r) => !r.Source || /^static$/i.test(r.Source);
const on = (v) => /^(true|yes|1|on)$/i.test(String(v ?? '').trim());

const RULE = { col: 'Conditions', label: 'Show when', input: 'rule' };
const help = (col, label = 'Help (info icon)') => ({
  col, label, input: 'textarea', hint: 'Shown when the visitor clicks the ⓘ next to the label.',
});
const description = {
  col: 'Description', label: 'Description', input: 'textarea', hint: 'Text under the label. A blank line starts a new paragraph, [text](url) makes a link, **text** is bold.',
};
const required = [
  { col: 'Required', label: 'Required', input: 'toggle' },
  {
    col: 'Required Message', label: 'Message when empty', input: 'text', placeholder: 'This field is required', when: (r) => on(r.Required),
  },
];

export const TYPES = {
  'form-container': {
    label: 'Section',
    labelCol: 'Title',
    columns: ['ID', 'Parent', 'Title', 'Title Level', 'Description', 'Conditions', 'Logical Operator', 'Get data from', 'Populate HTTP method', 'Data Pre-population Endpoint', 'Submit HTTP method', 'Data Submission Endpoint', 'Redirect URL', 'Refresh Page After Submit', 'Clear Form After Submit', 'Post Body Map', 'Submit Data Path', 'Submit Data Name', 'Additional Payload Mapping', 'Init Array Elements', 'Submit Pristine Form', 'Error Map', 'Default Error Message', 'Prepopulated Map', 'API Base', 'Auth Token Key', 'Sign-in Message', 'Sign-in URL', 'Preview Data', 'Aria Label', 'Desktop Grid Columns', 'Tablet Grid Columns', 'Mobile Grid Columns'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Title', label: 'Title', input: 'text' },
          {
            col: 'Title Level', label: 'Heading level', input: 'select', options: [['h2', 'h2'], ['h3', 'h3'], ['h4', 'h4']],
          },
          description,
        ],
      },
      { title: 'Show when', fields: [RULE], sectionOnly: true },
      {
        title: 'Layout grid',
        hint: 'How many columns the fields inside are laid out on. Blank = same as the section around it (12 by default).',
        fields: [
          {
            col: 'Desktop Grid Columns', label: 'Desktop', input: 'number', min: 1, max: 12,
          },
          {
            col: 'Tablet Grid Columns', label: 'Tablet', input: 'number', min: 1, max: 12,
          },
          {
            col: 'Mobile Grid Columns', label: 'Mobile', input: 'number', min: 1, max: 12,
          },
        ],
      },
      {
        title: 'Load data',
        formOnly: true,
        fields: [
          {
            col: 'Get data from', label: 'Pre-fill from', input: 'select', options: [['none', 'Nothing'], ['api', 'API (signed-in visitor)']],
          },
          {
            col: 'Populate HTTP method', label: 'Method', input: 'select', options: [['GET', 'GET'], ['POST', 'POST']], when: (r) => /^api$/i.test(r['Get data from']),
          },
          {
            col: 'Data Pre-population Endpoint', label: 'Endpoint', input: 'text', placeholder: '/profile/me', when: (r) => /^api$/i.test(r['Get data from']),
          },
          {
            col: 'Post Body Map', label: 'Request body (POST)', input: 'textarea', hint: 'One `key = value` per line.', when: (r) => /^post$/i.test(r['Populate HTTP method']),
          },
          {
            col: 'Prepopulated Map', label: 'Rename incoming data', input: 'textarea', hint: 'One `from -> to` per line.',
          },
          {
            col: 'Init Array Elements', label: 'Create empty objects', input: 'text', hint: 'Comma-separated data paths, e.g. businessInfo,shippingAddress',
          },
        ],
      },
      {
        title: 'Saving',
        formOnly: true,
        fields: [
          {
            col: 'Submit HTTP method', label: 'Method', input: 'select', options: [['POST', 'POST'], ['PUT', 'PUT'], ['PATCH', 'PATCH']],
          },
          {
            col: 'Data Submission Endpoint', label: 'Endpoint', input: 'text', placeholder: '/profile/me/account', hint: 'Blank = the form is never sent.',
          },
          { col: 'Submit Pristine Form', label: 'Allow saving without changes', input: 'toggle' },
          { col: 'Submit Data Path', label: 'Send only this part of the data', input: 'text' },
          { col: 'Submit Data Name', label: 'Wrap the data in', input: 'text' },
          {
            col: 'Additional Payload Mapping', label: 'Extra values to send', input: 'textarea', hint: 'One `key = value` per line.',
          },
        ],
      },
      {
        title: 'After saving',
        formOnly: true,
        fields: [
          {
            col: 'Redirect URL', label: 'Go to page', input: 'text', placeholder: '/thank-you',
          },
          { col: 'Refresh Page After Submit', label: 'Reload the page', input: 'toggle' },
          { col: 'Clear Form After Submit', label: 'Clear the form', input: 'toggle' },
        ],
      },
      {
        title: 'Messages',
        formOnly: true,
        fields: [
          {
            col: 'Default Error Message', label: 'When saving fails', input: 'textarea', placeholder: 'Something went wrong. Please try again.',
          },
          {
            col: 'Error Map', label: 'Messages per error code', input: 'textarea', hint: 'One `code = message` per line.',
          },
          {
            col: 'Sign-in Message', label: 'Signed-out message', input: 'textarea', hint: 'Shown at the top, and on the button, when the visitor is not signed in.',
          },
          { col: 'Sign-in URL', label: 'Sign-in page', input: 'text' },
        ],
      },
      {
        title: 'Connection',
        formOnly: true,
        open: false,
        fields: [
          {
            col: 'API Base', label: 'API base URL', input: 'text', placeholder: 'https://services.example.com/v1',
          },
          {
            col: 'Auth Token Key', label: 'Sign-in storage key', input: 'text', hint: 'The browser storage key the site keeps the visitor\'s sign-in under. It is a name, not a password.',
          },
          {
            col: 'Preview Data', label: 'Sample data sheet', input: 'text', hint: 'Sheet with key / value rows, shown while signed out.',
          },
          { col: 'Aria Label', label: 'Name for screen readers', input: 'text' },
        ],
      },
    ],
  },

  'form-text': {
    label: 'Text',
    labelCol: 'Label',
    nameCol: 'Name',
    typeLabel: (r) => ({
      email: 'Email', tel: 'Phone', phone: 'Phone', number: 'Number', zipcodeus: 'ZIP code', url: 'Web address', password: 'Password',
    }[String(r.Constraint || '').toLowerCase()] || 'Text'),
    columns: ['ID', 'Constraint', 'Label', 'Name', 'Hide Label', 'Transform Input', 'Trim input', 'Help Message', 'Input Placeholder', 'Description', 'Autocomplete', 'Constraint Message', 'Make read only', 'Lock if API not empty', 'Required', 'Required Message', 'Min chars', 'Max chars', 'Min chars message', 'Max chars message', 'Min Value', 'Max Value', 'Conditions', 'Logical Operator'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Label', label: 'Label', input: 'text' },
          {
            col: 'Constraint', label: 'Format', input: 'select', options: [['text', 'Text'], ['email', 'Email'], ['phone', 'Phone'], ['tel', 'Phone (any format)'], ['number', 'Number'], ['zipCodeUS', 'US ZIP code'], ['url', 'Web address'], ['password', 'Password']],
          },
          { col: 'Input Placeholder', label: 'Placeholder', input: 'text' },
          { col: 'Hide Label', label: 'Hide the label (screen readers still read it)', input: 'toggle' },
        ],
      },
      { title: 'Rules', fields: [...required, { col: 'Make read only', label: 'Read only', input: 'toggle' }, { col: 'Lock if API not empty', label: 'Lock once pre-filled', input: 'toggle' }] },
      {
        title: 'Validation',
        fields: [
          {
            col: 'Constraint Message', label: 'Message when the format is wrong', input: 'text', when: (r) => r.Constraint && !/^text$/i.test(r.Constraint),
          },
          {
            col: 'Min chars', label: 'Minimum characters', input: 'number', min: 0, when: (r) => !isNumber(r),
          },
          {
            col: 'Min chars message', label: 'Message when too short', input: 'text', when: (r) => !isNumber(r) && r['Min chars'],
          },
          {
            col: 'Max chars', label: 'Maximum characters', input: 'number', min: 1, when: (r) => !isNumber(r),
          },
          {
            col: 'Max chars message', label: 'Message when too long', input: 'text', when: (r) => !isNumber(r) && r['Max chars'],
          },
          {
            col: 'Min Value', label: 'Lowest number', input: 'number', when: isNumber,
          },
          {
            col: 'Max Value', label: 'Highest number', input: 'number', when: isNumber,
          },
        ],
      },
      {
        title: 'Help text',
        fields: [help('Help Message'), description],
      },
      {
        title: 'Clean-up as you type',
        open: false,
        fields: [
          {
            col: 'Transform Input', label: 'Change letters to', input: 'select', options: [['', 'Leave as typed'], ['uppercase', 'UPPER CASE'], ['lowercase', 'lower case'], ['capitalize', 'Capitalize Each Word']],
          },
          { col: 'Trim input', label: 'Remove spaces at the start and end', input: 'toggle' },
          {
            col: 'Autocomplete', label: 'Browser autofill', input: 'text', placeholder: 'e.g. email, given-name, postal-code',
          },
        ],
      },
      { title: 'Show when', fields: [RULE] },
      {
        title: 'Data',
        open: false,
        fields: [{
          col: 'Name', label: 'Saved as', input: 'text', hint: 'The data name sent to and read from the API. Dots nest: address.city',
        }],
      },
    ],
  },

  'form-dropdown': {
    label: 'Dropdown',
    labelCol: 'Title',
    nameCol: 'Name',
    columns: ['ID', 'Title', 'Name', 'Source', 'Datasource', 'Reference Endpoint', 'Options', 'Add empty option', 'Automatically set the first option if the response is null', 'Readonly', 'Required', 'Required Message', 'Help Message', 'Description', 'Conditions', 'Logical Operator'],
    groups: [
      { title: 'Basics', fields: [{ col: 'Title', label: 'Label', input: 'text' }] },
      {
        title: 'Options',
        fields: [
          {
            col: 'Source', label: 'Options come from', input: 'select', options: [['static', 'This list'], ['datasource', 'A shared sheet'], ['endpoint', 'The API']],
          },
          {
            col: 'Options', label: 'Options', input: 'options', when: isStatic,
          },
          {
            col: 'Datasource', label: 'Sheet', input: 'text', placeholder: '/forms/data/us-states.json', when: (r) => /^datasource$/i.test(r.Source),
          },
          {
            col: 'Reference Endpoint', label: 'API path', input: 'text', when: (r) => /^endpoint$/i.test(r.Source),
          },
          { col: 'Add empty option', label: 'Start with an empty choice', input: 'toggle' },
          { col: 'Automatically set the first option if the response is null', label: 'Pick the first option when there is no value', input: 'toggle' },
        ],
      },
      { title: 'Rules', fields: [...required, { col: 'Readonly', label: 'Read only', input: 'toggle' }] },
      { title: 'Help text', fields: [help('Help Message'), description] },
      { title: 'Show when', fields: [RULE] },
      {
        title: 'Data',
        open: false,
        fields: [{
          col: 'Name', label: 'Saved as', input: 'text', hint: 'The data name sent to and read from the API.',
        }],
      },
    ],
  },

  'form-options': {
    label: 'Choices',
    labelCol: 'Title',
    nameCol: 'Element name',
    typeLabel: (r) => (/checkbox/i.test(r.Type) ? 'Checkboxes' : 'Radio buttons'),
    columns: ['ID', 'Element name', 'API Element Name', 'Type', 'Title', 'Description', 'Source', 'Reference Endpoint', 'Options', 'Required', 'Required Message', 'Collapsible on Mobile breakpoint', 'Conditions', 'Logical Operator'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Title', label: 'Label', input: 'text' },
          {
            col: 'Type', label: 'Visitors can pick', input: 'select', options: [['Radio Group', 'One (radio buttons)'], ['Checkbox Group', 'Several (checkboxes)']],
          },
          description,
        ],
      },
      {
        title: 'Options',
        fields: [
          {
            col: 'Source', label: 'Options come from', input: 'select', options: [['static', 'This list'], ['endpoint', 'The API']],
          },
          {
            col: 'Options', label: 'Options', input: 'options', when: isStatic,
          },
          {
            col: 'Reference Endpoint', label: 'API path', input: 'text', when: (r) => /^endpoint$/i.test(r.Source),
          },
          { col: 'Collapsible on Mobile breakpoint', label: 'Fold the list on phones', input: 'toggle' },
        ],
      },
      { title: 'Rules', fields: required },
      { title: 'Show when', fields: [RULE] },
      {
        title: 'Data',
        open: false,
        fields: [
          {
            col: 'Element name', label: 'Saved as', input: 'text', hint: 'Also the name other fields\' "Show when" rules use.',
          },
          { col: 'API Element Name', label: 'API name (if different)', input: 'text' },
        ],
      },
    ],
  },

  'form-date': {
    label: 'Date',
    labelCol: 'Title',
    nameCol: 'Name',
    columns: ['ID', 'Title', 'Name', 'Start Year', 'End Year', 'Month Label', 'Day Label', 'Year Label', 'Readonly', 'Lock if API not empty', 'Required', 'Required Message', 'Help Message', 'Description', 'Age Verification', 'Min Age', 'Max Age', 'Age Verification Message', 'Conditions', 'Logical Operator'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Title', label: 'Label', input: 'text' },
          { col: 'Start Year', label: 'First year', input: 'number' },
          { col: 'End Year', label: 'Last year', input: 'number' },
        ],
      },
      {
        title: 'Labels',
        open: false,
        fields: [
          {
            col: 'Month Label', label: 'Month', input: 'text', placeholder: 'Month',
          },
          {
            col: 'Day Label', label: 'Day', input: 'text', placeholder: 'Day',
          },
          {
            col: 'Year Label', label: 'Year', input: 'text', placeholder: 'Year',
          },
        ],
      },
      {
        title: 'Rules',
        fields: [...required, { col: 'Readonly', label: 'Read only', input: 'toggle' }, { col: 'Lock if API not empty', label: 'Lock once pre-filled', input: 'toggle' }],
      },
      {
        title: 'Age check',
        fields: [
          { col: 'Age Verification', label: 'Check the visitor\'s age', input: 'toggle' },
          {
            col: 'Min Age', label: 'Youngest age', input: 'number', min: 0, when: (r) => on(r['Age Verification']),
          },
          {
            col: 'Max Age', label: 'Oldest age', input: 'number', min: 0, when: (r) => on(r['Age Verification']),
          },
          {
            col: 'Age Verification Message', label: 'Message when outside the range', input: 'text', when: (r) => on(r['Age Verification']),
          },
        ],
      },
      { title: 'Help text', fields: [help('Help Message'), description] },
      { title: 'Show when', fields: [RULE] },
      {
        title: 'Data',
        open: false,
        fields: [{
          col: 'Name', label: 'Saved as', input: 'text', hint: 'Saved as YYYY-MM-DD.',
        }],
      },
    ],
  },

  'form-button': {
    label: 'Button',
    labelCol: 'Title',
    nameCol: 'Name',
    typeLabel: (r) => (/^reset$/i.test(r.Type) ? 'Reset button' : 'Submit button'),
    columns: ['ID', 'Title', 'Name', 'Type', 'Submit Title', 'Sticky', 'Analytics Link', 'Conditions', 'Logical Operator'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Title', label: 'Button text', input: 'text' },
          {
            col: 'Type', label: 'What it does', input: 'select', options: [['submit', 'Submit the form'], ['reset', 'Reset the form']],
          },
          {
            col: 'Submit Title', label: 'Message after saving', input: 'text', placeholder: 'Saved', when: (r) => !/^reset$/i.test(r.Type),
          },
          { col: 'Sticky', label: 'Keep in view while scrolling', input: 'toggle' },
        ],
      },
      { title: 'Show when', fields: [RULE] },
      {
        title: 'Data',
        open: false,
        fields: [
          { col: 'Name', label: 'Name', input: 'text' },
          { col: 'Analytics Link', label: 'Analytics label', input: 'text' },
        ],
      },
    ],
  },
};

/** The "+ Add" menu: what authors pick, and the row it starts as. */
const YEAR = String(new Date().getFullYear());
export const ADD_MENU = [
  { label: 'Text', kind: 'form-text', values: { Constraint: 'text', Label: 'Text' } },
  { label: 'Email', kind: 'form-text', values: { Constraint: 'email', Label: 'Email', Autocomplete: 'email' } },
  { label: 'Phone', kind: 'form-text', values: { Constraint: 'phone', Label: 'Phone', Autocomplete: 'tel' } },
  { label: 'Number', kind: 'form-text', values: { Constraint: 'number', Label: 'Number' } },
  {
    label: 'Dropdown', kind: 'form-dropdown', values: { Title: 'Dropdown', Source: 'static', Options: 'Option 1\nOption 2' },
  },
  {
    label: 'Radio buttons',
    kind: 'form-options',
    values: {
      Title: 'Choose one', Type: 'Radio Group', Source: 'static', Options: 'Yes | YES\nNo | NO',
    },
  },
  {
    label: 'Checkboxes',
    kind: 'form-options',
    values: {
      Title: 'Choose any', Type: 'Checkbox Group', Source: 'static', Options: 'Option 1\nOption 2',
    },
  },
  {
    label: 'Date', kind: 'form-date', values: { Title: 'Date', 'Start Year': '1930', 'End Year': YEAR },
  },
  { label: 'Button', kind: 'form-button', values: { Title: 'Submit', Type: 'submit' } },
  { label: 'Section', kind: 'form-container', values: { Title: 'New section', 'Title Level': 'h3' } },
];

export const isOn = on;
