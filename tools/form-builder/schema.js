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

import { conditionNames } from '../../blocks/form-container/conditions.js';

const isNumber = (r) => /^number$/i.test(r.Constraint);
const hasAction = (r) => String(r['Action API'] ?? '').trim() !== '';
const isPopup = (r) => /^pop-?up$/i.test(String(r['Open As'] ?? '').trim());
const isWizard = (r) => /^wizard$/i.test(String(r.Display ?? '').trim());
/** `when(row, info)`: info.parent = the row of the section around this one (if any). */
const inWizard = (r, info) => !!info?.parent && isWizard(info.parent);
const usesVisitor = (r) => conditionNames(r.Conditions).some((n) => n.startsWith('visitor.'));
const isStatic = (r) => !r.Source || /^static$/i.test(r.Source);
const fromSheet = (r) => /^(datasource|sheet)$/i.test(r.Source || '');
const fromApi = (r) => /^(endpoint|api)$/i.test(r.Source || '');
const fromList = (r) => /^list$/i.test(r.Source || '');
const fetched = (r) => !isStatic(r);
/** Where a dropdown's or a choice group's options come from (blocks/form-container/options.js). */
const OPTION_COLUMNS = ['Source', 'Datasource', 'Reference Endpoint', 'List', 'Request Method', 'Request Params', 'Items Path', 'Label Path', 'Value Path', 'Cache Minutes', 'Options'];
const OPTION_FIELDS = [
  {
    col: 'Source', label: 'Options come from', input: 'select', options: [['static', 'This list'], ['datasource', 'A sheet'], ['endpoint', 'The API'], ['list', 'A registered list (lists tab)']],
  },
  {
    col: 'Options', label: 'Options', input: 'options', hint: 'For a sheet, the API or a list: offered only when that can\'t be loaded.',
  },
  {
    col: 'Datasource', label: 'Sheet', input: 'text', placeholder: '/forms/lists/us-states.json', when: fromSheet,
  },
  {
    col: 'Reference Endpoint', label: 'API path', input: 'text', placeholder: '/v1/profile/coach-types', when: fromApi,
  },
  {
    col: 'List', label: 'List', input: 'list-picker', when: fromList,
  },
  {
    col: 'Request Method', label: 'Method', input: 'select', options: [['', 'GET'], ['POST', 'POST']], when: fromApi,
  },
  {
    col: 'Request Params',
    label: 'Ask for (one name = value per line)',
    input: 'textarea',
    hint: 'API: sent with the request. Sheet: only the rows whose column "name" has that value. store:field = another answer (the list reloads when it changes), urlParam:x, or plain text.',
    when: fetched,
  },
  {
    col: 'Items Path', label: 'Where the list is in the response', input: 'text', placeholder: 'e.g. results.items (blank = the response)', when: fetched,
  },
  {
    col: 'Label Path', label: 'Label of each item', input: 'text', placeholder: 'e.g. name (blank = guessed)', when: fetched,
  },
  {
    col: 'Value Path', label: 'Value of each item', input: 'text', placeholder: 'e.g. code (blank = guessed)', when: fetched,
  },
  {
    col: 'Cache Minutes', label: 'Keep for (minutes)', input: 'number', min: 0, hint: 'Blank = this page only.', when: fetched,
  },
];
const on = (v) => /^(true|yes|1|on)$/i.test(String(v ?? '').trim());

const RULE = { col: 'Conditions', label: 'Show when', input: 'rule' };
const LEAVE_OUT = {
  col: 'When hidden for visitor',
  label: 'When the visitor doesn\'t match',
  input: 'select',
  options: [['', 'Hide it (it can still appear)'], ['leave out', 'Leave it out of the page']],
  hint: 'Leave out: worked out once from visitor data, then not drawn, prefilled, checked or sent. Only for rules that read visitor values only.',
  when: usesVisitor,
};
const SHOW_WHEN = [RULE, LEAVE_OUT];
const VALIDATOR = {
  col: 'Validator', label: 'Brand check', input: 'validator', hint: 'An extra check provided by the brand\'s code (runs after the checks above).',
};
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
    columns: ['ID', 'Parent', 'Title', 'Title Level', 'Description', 'Conditions', 'Logical Operator', 'When hidden for visitor', 'Get data from', 'Populate HTTP method', 'Data Pre-population Endpoint', 'Submit HTTP method', 'Data Submission Endpoint', 'Body Format', 'Request Headers', 'Requires Sign-in', 'Captcha', 'Captcha Field', 'Email To', 'Email Subject', 'Email Reply-To Field', 'Email Copy To Field', 'Attach PDF', 'Sheet', 'Webhook', 'Submit Service', 'Redirect URL', 'Refresh Page After Submit', 'Clear Form After Submit', 'Post Body Map', 'Submit Data Path', 'Submit Data Name', 'Send back', 'Next Form Page', 'Carry Answers', 'Additional Payload Mapping', 'Init Array Elements', 'Submit Pristine Form', 'Error Map', 'Default Error Message', 'Prepopulated Map', 'API Base', 'Auth Token Key', 'Sign-in Message', 'Sign-in URL', 'Preview Data', 'Aria Label', 'Brand', 'Theme', 'Open As', 'Popup Button Label', 'Popup Link', 'Open Automatically', 'Display', 'Progress', 'Step Label', 'Back Label', 'Next Label', 'Step Error Message', 'Hide Next Until Answered', 'Remember Progress', 'Step Type', 'Desktop Grid Columns', 'Tablet Grid Columns', 'Mobile Grid Columns'],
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
      {
        title: 'Display',
        formOnly: true,
        fields: [
          {
            col: 'Open As', label: 'Show the form', input: 'select', options: [['', 'In the page'], ['popup', 'As a pop-up']],
          },
          {
            col: 'Popup Button Label', label: 'Button that opens it', input: 'text', placeholder: 'blank = the form\'s title; - = no button', when: isPopup,
          },
          {
            col: 'Popup Link', label: 'Also opened by links to #', input: 'text', placeholder: 'e.g. quiz (then any link to #quiz opens it)', when: isPopup,
          },
          {
            col: 'Open Automatically', label: 'Open when the page loads', input: 'toggle', when: isPopup,
          },
        ],
      },
      {
        title: 'Steps',
        hint: 'A wizard shows the sections inside it one at a time, with Back and Next. Buttons placed in the wizard itself (not in a step) appear on the last step.',
        fields: [
          {
            col: 'Display', label: 'Show the sections inside', input: 'select', options: [['', 'All at once'], ['wizard', 'One at a time (wizard)']],
          },
          {
            col: 'Progress', label: 'Progress', input: 'select', options: [['counter', 'Counter (Step 2 of 4)'], ['dots', 'Dots'], ['bar', 'Bar'], ['counter-dots', 'Counter on top, dots at the bottom (ustacoaching.com)'], ['none', 'None']], when: isWizard,
          },
          {
            col: 'Step Label', label: 'Counter word', input: 'text', placeholder: 'Step', when: isWizard,
          },
          {
            col: 'Back Label', label: 'Back button', input: 'text', placeholder: 'Back', when: isWizard,
          },
          {
            col: 'Next Label', label: 'Next button', input: 'text', placeholder: 'Next', when: isWizard,
          },
          {
            col: 'Step Error Message', label: 'Message when a step needs attention', input: 'text', when: isWizard,
          },
          {
            col: 'Hide Next Until Answered', label: 'Show Next only once the step is answered', input: 'toggle', when: isWizard,
          },
          {
            col: 'Remember Progress', label: 'Keep the step and answers after a reload (this browser session)', input: 'toggle', when: isWizard,
          },
          {
            col: 'Step Type', label: 'This step is', input: 'select', options: [['', 'A step'], ['result', 'The closing screen (after saving)']], when: inWizard, hint: 'A closing screen isn\'t counted. A link to #wizard-start on it starts again.',
          },
        ],
      },
      { title: 'Show when', fields: SHOW_WHEN, sectionOnly: true },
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
            col: 'Get data from', label: 'Pre-fill from', input: 'select', options: [['none', 'Nothing'], ['api', 'API (signed-in visitor)'], ['previous', 'The previous form (chained forms)']],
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
            col: 'Submit HTTP method', label: 'Method', input: 'select', options: [['POST', 'POST'], ['PUT', 'PUT'], ['PATCH', 'PATCH'], ['GET', 'GET (answers in the address, no body)']],
          },
          {
            col: 'Data Submission Endpoint', label: 'Endpoint', input: 'text', placeholder: '/profile/me/account', hint: 'Blank = the form is never sent.',
          },
          {
            col: 'Body Format',
            label: 'Send as',
            input: 'select',
            options: [['', 'JSON'], ['form', 'Form fields (URL-encoded)'], ['multipart', 'Multipart (form data)']],
            hint: 'A form with a file upload is always sent as multipart.',
            when: (r) => !/^get$/i.test(r['Submit HTTP method'] || ''),
          },
          {
            col: 'Request Headers',
            label: 'Extra headers (one Name: value per line)',
            input: 'textarea',
            hint: 'Not for secrets: the page source shows them. Authorization, cookies and names with token, key, secret or auth are refused.',
          },
          { col: 'Submit Pristine Form', label: 'Allow saving without changes', input: 'toggle' },
          {
            col: 'Send back',
            label: 'What is sent',
            input: 'select',
            options: [['', 'Everything loaded, with the changes (older forms)'], ['form fields', 'Only this form\'s fields'], ['changed fields', 'Only the fields the visitor changed']],
            hint: 'New forms send only their own fields. "Everything loaded" also sends back pre-filled data the form doesn\'t show. Visitor data is never sent.',
          },
          { col: 'Submit Data Path', label: 'Send only this part of the data', input: 'text' },
          { col: 'Submit Data Name', label: 'Wrap the data in', input: 'text' },
          {
            col: 'Additional Payload Mapping', label: 'Extra values to send', input: 'textarea', hint: 'One `key = value` per line.',
          },
        ],
      },
      {
        // the submit service (services/submit-service): what it does is read from these
        // columns on the PUBLISHED form, never from the visitor's request
        title: 'Also send to',
        formOnly: true,
        open: false,
        fields: [
          {
            col: 'Email To', label: 'Email the answers to', input: 'text', placeholder: 'team@example.com', hint: 'Comma-separated. Only addresses in the domains the service allows get the email.',
          },
          {
            col: 'Email Subject', label: 'Email subject', input: 'text', placeholder: 'Contact from {name}', hint: 'May name fields in braces.', when: (r) => !!String(r['Email To'] ?? '').trim(),
          },
          {
            col: 'Email Reply-To Field', label: 'Replies go to', input: 'field-select', kinds: ['form-text', 'form-hidden'], none: 'The sender', when: (r) => !!String(r['Email To'] ?? '').trim(),
          },
          {
            col: 'Email Copy To Field', label: 'Send the visitor a copy at', input: 'field-select', kinds: ['form-text', 'form-hidden'], none: 'No copy', hint: 'Only on a form with a robot check.', when: (r) => !!String(r['Email To'] ?? '').trim(),
          },
          {
            col: 'Attach PDF', label: 'Attach a PDF of the answers', input: 'toggle', when: (r) => !!String(r['Email To'] ?? '').trim(),
          },
          {
            col: 'Sheet', label: 'Add a row to the sheet', input: 'text', placeholder: '/forms/submissions/contact', hint: 'A sheet in this site\'s content (created on the first submission).',
          },
          {
            col: 'Webhook', label: 'Forward to a webhook', input: 'text', placeholder: 'https://hooks.example.com/forms', hint: 'https only, and only hosts the service allows. Calls are signed (X-Form-Signature).',
          },
          {
            col: 'Submit Service', label: 'Submit service address', input: 'text', placeholder: 'Blank = the site setting submit-service', when: (r) => ['Email To', 'Sheet', 'Webhook'].some((c) => String(r[c] ?? '').trim()),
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
          {
            col: 'Next Form Page', label: 'Continue to the next form (page)', input: 'text', placeholder: '/forms/sign-up-step-2', hint: 'Chained forms: after saving (or straight away, when nothing is sent) the visitor goes to this page. Its form picks the answers up with Pre-fill from: The previous form.',
          },
          {
            col: 'Carry Answers', label: 'Answers to take along', input: 'text', placeholder: 'all, or e.g. firstName, email', hint: 'Kept in this browser session only, read once by the next form. Visitor values are never carried.', when: (r) => !!String(r['Next Form Page'] ?? '').trim(),
          },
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
            col: 'Requires Sign-in',
            label: 'Who can send it',
            input: 'select',
            options: [['', 'Signed-in visitors only'], ['false', 'Anyone (no sign-in needed)']],
            hint: 'Anyone: sent without a sign-in, and no "please sign in" notice. Add a robot check.',
          },
          {
            col: 'Captcha',
            label: 'Robot check',
            input: 'select',
            options: [['', 'None'], ['turnstile', 'Cloudflare Turnstile'], ['recaptcha', 'Google reCAPTCHA']],
            hint: 'Uses the site key in the site settings (turnstile-site-key / recaptcha-site-key). The server must verify the token.',
          },
          {
            col: 'Captcha Field', label: 'Send the robot check as', input: 'text', placeholder: 'captchaToken', when: (r) => !!(r.Captcha || '').trim(),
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
      name: 'Name', textarea: 'Long text', email: 'Email', tel: 'Phone', phone: 'Phone', number: 'Number', zipcodeus: 'ZIP code', url: 'Web address', password: 'Password',
    }[String(r.Constraint || '').toLowerCase()] || 'Text'),
    columns: ['ID', 'Constraint', 'Country', 'Rows', 'Label', 'Name', 'Hide Label', 'Transform Input', 'Trim input', 'Help Message', 'Input Placeholder', 'Description', 'Autocomplete', 'Constraint Message', 'Pattern', 'Pattern Message', 'Make read only', 'Lock if API not empty', 'Required', 'Required Message', 'Validator', 'Min chars', 'Max chars', 'Min chars message', 'Max chars message', 'Min Value', 'Max Value', 'Min Value Message', 'Max Value Message', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Label', label: 'Label', input: 'text' },
          {
            col: 'Constraint', label: 'Format', input: 'select', options: [['text', 'Text'], ['textarea', 'Long text (several lines)'], ['name', 'Name (letters, spaces, - and \')'], ['email', 'Email'], ['phone', 'Phone (checked for its country)'], ['tel', 'Phone (any format)'], ['number', 'Number'], ['zipCodeUS', 'US ZIP code'], ['url', 'Web address'], ['password', 'Password']],
          },
          {
            col: 'Country',
            label: 'Phone number country',
            input: 'select',
            options: [['', 'Site default (US if not set)'], ['US', 'United States (+1)'], ['CA', 'Canada (+1)'], ['GB', 'United Kingdom (+44)'], ['IN', 'India (+91)'], ['INTL', 'Other: international format (+ country code)']],
            hint: 'How the number is checked. The site default is the default-country setting.',
            when: (r) => /^phone$/i.test(r.Constraint || ''),
          },
          {
            col: 'Rows', label: 'Visible lines', input: 'number', min: 2, placeholder: '4', when: (r) => /^textarea$/i.test(r.Constraint || ''),
          },
          { col: 'Input Placeholder', label: 'Placeholder', input: 'text' },
          { col: 'Hide Label', label: 'Hide the label (screen readers still read it)', input: 'toggle' },
        ],
      },
      { title: 'Rules', fields: [...required, { col: 'Make read only', label: 'Read only', input: 'toggle' }, { col: 'Lock if API not empty', label: 'Lock once pre-filled', input: 'toggle' }, VALIDATOR] },
      {
        title: 'Validation',
        fields: [
          {
            col: 'Constraint Message', label: 'Message when the format is wrong', input: 'text', when: (r) => r.Constraint && !/^text$/i.test(r.Constraint),
          },
          {
            col: 'Pattern',
            label: 'Must match (regular expression)',
            input: 'text',
            placeholder: 'e.g. [A-Z]{2}\\d{6}',
            hint: 'The whole value must match. Checked after the format. Write /…/i to ignore upper / lower case.',
          },
          {
            col: 'Pattern Message', label: 'Message when it doesn\'t match', input: 'text', when: (r) => r.Pattern,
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
          {
            col: 'Min Value Message', label: 'Message when too low', input: 'text', when: (r) => isNumber(r) && r['Min Value'],
          },
          {
            col: 'Max Value Message', label: 'Message when too high', input: 'text', when: (r) => isNumber(r) && r['Max Value'],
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
      { title: 'Show when', fields: SHOW_WHEN },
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
    columns: ['ID', 'Title', 'Name', ...OPTION_COLUMNS, 'Add empty option', 'Automatically set the first option if the response is null', 'Readonly', 'Required', 'Required Message', 'Validator', 'Help Message', 'Description', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      { title: 'Basics', fields: [{ col: 'Title', label: 'Label', input: 'text' }] },
      {
        title: 'Options',
        fields: [
          ...OPTION_FIELDS,
          { col: 'Add empty option', label: 'Start with an empty choice', input: 'toggle' },
          { col: 'Automatically set the first option if the response is null', label: 'Pick the first option when there is no value', input: 'toggle' },
        ],
      },
      { title: 'Rules', fields: [...required, { col: 'Readonly', label: 'Read only', input: 'toggle' }, VALIDATOR] },
      { title: 'Help text', fields: [help('Help Message'), description] },
      { title: 'Show when', fields: SHOW_WHEN },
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
    columns: ['ID', 'Element name', 'API Element Name', 'Type', 'Title', 'Description', ...OPTION_COLUMNS, 'Required', 'Required Message', 'Validator', 'Collapsible on Mobile breakpoint', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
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
          ...OPTION_FIELDS,
          { col: 'Collapsible on Mobile breakpoint', label: 'Fold the list on phones', input: 'toggle' },
        ],
      },
      { title: 'Rules', fields: [...required, VALIDATOR] },
      { title: 'Show when', fields: SHOW_WHEN },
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

  'form-lookup': {
    label: 'Lookup',
    labelCol: 'Label',
    nameCol: 'Name',
    columns: ['ID', 'Label', 'Name', 'Hide Label', 'Input Placeholder', 'Autocomplete', 'Endpoint', 'Query Param', 'Request Params', 'Min Chars', 'Debounce', 'Max Results', 'Results Path', 'Label Path', 'Value Path', 'Must Pick From Results', 'Fill Map', 'Make read only', 'Lock if API not empty', 'Required', 'Required Message', 'Validator', 'Help Message', 'Description', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Label', label: 'Label', input: 'text' },
          {
            col: 'Input Placeholder', label: 'Placeholder', input: 'text', placeholder: 'e.g. Start typing a school name',
          },
          { col: 'Hide Label', label: 'Hide the label (screen readers still read it)', input: 'toggle' },
        ],
      },
      {
        title: 'Search',
        fields: [
          {
            col: 'Endpoint', label: 'API path', input: 'text', placeholder: '/v1/schools/search', hint: 'After the form\'s API base URL (or a full https:// address). Called as the visitor types.',
          },
          {
            col: 'Query Param', label: 'Send the typed text as', input: 'text', placeholder: 'q',
          },
          {
            col: 'Request Params', label: 'Also ask for (one name = value per line)', input: 'textarea', hint: 'store:field = another answer, urlParam:x, or plain text.',
          },
          {
            col: 'Min Chars', label: 'Search after (characters)', input: 'number', min: 0, placeholder: '2',
          },
          {
            col: 'Debounce', label: 'Wait after the last key (ms)', input: 'number', min: 0, placeholder: '300',
          },
          {
            col: 'Max Results', label: 'Show at most', input: 'number', min: 1, placeholder: '10',
          },
          {
            col: 'Results Path', label: 'Where the results are in the response', input: 'text', placeholder: 'e.g. results (blank = the response)',
          },
          {
            col: 'Label Path', label: 'Label of each result', input: 'text', placeholder: 'e.g. name (blank = guessed)',
          },
          {
            col: 'Value Path', label: 'Value of each result', input: 'text', placeholder: 'e.g. id (blank = guessed)',
          },
        ],
      },
      {
        title: 'Picking',
        fields: [
          { col: 'Must Pick From Results', label: 'Only a picked result counts as an answer', input: 'toggle' },
          {
            col: 'Fill Map', label: 'Picking a result also fills (one result path -> field per line)', input: 'textarea', hint: 'e.g. address.city -> city',
          },
        ],
      },
      { title: 'Rules', fields: [...required, { col: 'Make read only', label: 'Read only', input: 'toggle' }, { col: 'Lock if API not empty', label: 'Lock once pre-filled', input: 'toggle' }, VALIDATOR] },
      { title: 'Help text', fields: [help('Help Message'), description] },
      { title: 'Show when', fields: SHOW_WHEN },
      {
        title: 'Data',
        open: false,
        fields: [{
          col: 'Name', label: 'Saved as', input: 'text', hint: 'The data name sent to and read from the API.',
        }],
      },
    ],
  },

  'form-consent': {
    label: 'Consent',
    labelCol: 'Label',
    nameCol: 'Name',
    columns: ['ID', 'Label', 'Name', 'Description', 'Value', 'Required', 'Required Message', 'Validator', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Basics',
        fields: [
          {
            col: 'Label', label: 'Sentence by the box', input: 'textarea', hint: '[text](url) makes a link, **text** is bold. E.g. I agree to the [terms](/terms).',
          },
          {
            col: 'Description', label: 'Terms shown above the box', input: 'textarea', hint: 'Optional. A blank line starts a new paragraph.',
          },
        ],
      },
      { title: 'Rules', fields: [...required, VALIDATOR] },
      { title: 'Show when', fields: SHOW_WHEN },
      {
        title: 'Data',
        open: false,
        fields: [
          {
            col: 'Name', label: 'Saved as', input: 'text', hint: 'The data name sent to and read from the API.',
          },
          {
            col: 'Value', label: 'Sent when ticked', input: 'text', placeholder: 'true', hint: 'Not ticked = false.',
          },
        ],
      },
    ],
  },

  'form-file': {
    label: 'File upload',
    labelCol: 'Label',
    nameCol: 'Name',
    columns: ['ID', 'Label', 'Name', 'Hide Label', 'Accept', 'Max Size', 'Multiple', 'Max Files', 'Required', 'Required Message', 'Validator', 'Help Message', 'Description', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Label', label: 'Label', input: 'text' },
          { col: 'Hide Label', label: 'Hide the label (screen readers still read it)', input: 'toggle' },
        ],
      },
      {
        title: 'Files',
        fields: [
          {
            col: 'Accept', label: 'File types', input: 'text', placeholder: '.pdf, image/*', hint: 'Blank = any type. The server must check again.',
          },
          {
            col: 'Max Size', label: 'Largest file (MB)', input: 'number', min: 0,
          },
          { col: 'Multiple', label: 'Several files', input: 'toggle' },
          {
            col: 'Max Files', label: 'At most (files)', input: 'number', min: 1, when: (r) => on(r.Multiple),
          },
        ],
      },
      { title: 'Rules', fields: [...required, VALIDATOR] },
      { title: 'Help text', fields: [help('Help Message'), description] },
      { title: 'Show when', fields: SHOW_WHEN },
      {
        title: 'Data',
        open: false,
        fields: [{
          col: 'Name', label: 'Saved as', input: 'text', hint: 'Sent as a file part of a multipart request.',
        }],
      },
    ],
  },

  'form-hidden': {
    label: 'Hidden value',
    labelCol: 'Name',
    nameCol: 'Name',
    columns: ['ID', 'Name', 'Value', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Basics',
        fields: [
          {
            col: 'Name', label: 'Saved as', input: 'text', hint: 'The data name sent with the form.',
          },
          {
            col: 'Value', label: 'Value', input: 'text', placeholder: 'e.g. urlParam:utm_source', hint: 'Plain text, urlParam:x (the page address), date: (today) or store:field. Not for secrets: the page source shows it.',
          },
        ],
      },
      { title: 'Show when', fields: SHOW_WHEN },
    ],
  },

  'form-date': {
    label: 'Date',
    labelCol: 'Title',
    nameCol: 'Name',
    columns: ['ID', 'Title', 'Name', 'Start Year', 'End Year', 'Month Label', 'Day Label', 'Year Label', 'Autocomplete', 'Readonly', 'Lock if API not empty', 'Required', 'Required Message', 'Validator', 'Help Message', 'Description', 'Age Verification', 'Min Age', 'Max Age', 'Age Verification Message', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Basics',
        fields: [
          { col: 'Title', label: 'Label', input: 'text' },
          { col: 'Start Year', label: 'First year', input: 'number' },
          { col: 'End Year', label: 'Last year', input: 'number' },
          {
            col: 'Autocomplete', label: 'Browser autofill', input: 'select', options: [['', 'None'], ['bday', 'Date of birth']],
          },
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
        fields: [...required, { col: 'Readonly', label: 'Read only', input: 'toggle' }, { col: 'Lock if API not empty', label: 'Lock once pre-filled', input: 'toggle' }, VALIDATOR],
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
      { title: 'Show when', fields: SHOW_WHEN },
      {
        title: 'Data',
        open: false,
        fields: [{
          col: 'Name', label: 'Saved as', input: 'text', hint: 'Saved as YYYY-MM-DD.',
        }],
      },
    ],
  },

  'form-include': {
    label: 'Sub-form',
    labelCol: 'Title',
    columns: ['ID', 'Source', 'Section', 'Title', 'Without Buttons', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
    groups: [
      {
        title: 'Sub-form',
        hint: 'Shows another form (or one section of it) here. Edit it in its own sheet: changes show everywhere it is used. Its data names stay the same.',
        fields: [
          {
            col: 'Source', label: 'Form', input: 'include-source', placeholder: '/forms/shared/address',
          },
          {
            col: 'Section', label: 'Only this section (ID)', input: 'text', placeholder: 'blank = the whole form',
          },
          {
            col: 'Title', label: 'Heading', input: 'text', placeholder: 'blank = the sub-form\'s title; - = none',
          },
          { col: 'Without Buttons', label: 'Leave out its buttons', input: 'toggle' },
        ],
      },
      { title: 'Show when', fields: SHOW_WHEN },
    ],
  },

  'form-button': {
    label: 'Button',
    labelCol: 'Title',
    nameCol: 'Name',
    typeLabel: (r) => (/^reset$/i.test(r.Type) ? 'Reset button' : 'Submit button'),
    columns: ['ID', 'Title', 'Name', 'Type', 'Submit Title', 'Sticky', 'Action API', 'Action Method', 'Action Endpoint', 'Action API Base', 'Action Sends', 'Action Fields', 'Clear After Action', 'Analytics Link', 'Conditions', 'Logical Operator', 'When hidden for visitor'],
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
      {
        title: 'Action',
        hint: 'What this button does. Leave "Triggers" on the form\'s own save to use the form\'s Saving settings; pick an API to give this button its own.',
        fields: [
          {
            col: 'Action API', label: 'Triggers', input: 'api-picker', when: (r) => !/^reset$/i.test(r.Type),
          },
          {
            col: 'Action Method', label: 'Method', input: 'select', options: [['POST', 'POST'], ['PUT', 'PUT'], ['PATCH', 'PATCH'], ['DELETE', 'DELETE'], ['GET', 'GET (answers in the address)']], when: hasAction,
          },
          {
            col: 'Action Endpoint', label: 'Endpoint', input: 'text', placeholder: '/v1/feedback', when: hasAction,
          },
          {
            col: 'Action API Base', label: 'API base URL (blank = the form\'s)', input: 'text', when: hasAction,
          },
          {
            col: 'Action Sends', label: 'Sends', input: 'select', options: [['', 'The whole form'], ['section', 'Only the fields in its section'], ['fields', 'Only the fields I pick']], when: (r) => !/^reset$/i.test(r.Type), hint: 'Only the fields it sends are checked. Fields a button sends on its own are left out of the form\'s main save.',
          },
          {
            col: 'Action Fields', label: 'Fields it sends', input: 'field-picker', when: (r) => /^fields$/i.test(String(r['Action Sends'] ?? '').trim()),
          },
          {
            col: 'Clear After Action', label: 'Clear what it sent afterwards', input: 'toggle', when: (r) => String(r['Action Sends'] ?? '').trim() !== '',
          },
        ],
      },
      { title: 'Show when', fields: SHOW_WHEN },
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

/**
 * The "+ Add" menu: what authors pick, and the row it starts as, in groups (ADD_GROUPS order).
 *   group      the heading it is listed under
 *   also       more fields added right after it (e.g. Last name after First name)
 *   layout     the order row's widths for each field added (default: full width)
 *   minAge     true: Min Age comes from the site's dob-min-age setting (default 18)
 */
const YEAR = String(new Date().getFullYear());
const HALF = { 'Desktop Cols': '6', 'Tablet Cols': '6', 'Mobile Cols': 'full' };
export const ADD_GROUPS = ['Default fields', 'Fields', 'Layout'];
export const ADD_MENU = [
  /* default fields: common fields with their checks and browser autofill already set */
  {
    group: 'Default fields',
    label: 'Name (first + last)',
    kind: 'form-text',
    values: {
      Constraint: 'name', Label: 'First name', Autocomplete: 'given-name', 'Trim input': 'true',
    },
    also: [{
      kind: 'form-text',
      values: {
        Constraint: 'name', Label: 'Last name', Autocomplete: 'family-name', 'Trim input': 'true',
      },
    }],
    layout: HALF,
  },
  {
    group: 'Default fields', label: 'Email', kind: 'form-text', values: { Constraint: 'email', Label: 'Email', Autocomplete: 'email' },
  },
  {
    group: 'Default fields', label: 'Phone', kind: 'form-text', values: { Constraint: 'phone', Label: 'Phone', Autocomplete: 'tel' },
  },
  {
    group: 'Default fields',
    label: 'Date of birth',
    kind: 'form-date',
    values: {
      Title: 'Date of birth', 'Start Year': String(Number(YEAR) - 100), 'End Year': YEAR, Autocomplete: 'bday', 'Age Verification': 'true',
    },
    minAge: true,
  },
  /* other fields */
  {
    group: 'Fields', label: 'Text', kind: 'form-text', values: { Constraint: 'text', Label: 'Text' },
  },
  {
    group: 'Fields', label: 'Number', kind: 'form-text', values: { Constraint: 'number', Label: 'Number' },
  },
  {
    group: 'Fields', label: 'Dropdown', kind: 'form-dropdown', values: { Title: 'Dropdown', Source: 'static', Options: 'Option 1\nOption 2' },
  },
  {
    group: 'Fields',
    label: 'Radio buttons',
    kind: 'form-options',
    values: {
      Title: 'Choose one', Type: 'Radio Group', Source: 'static', Options: 'Yes | YES\nNo | NO',
    },
  },
  {
    group: 'Fields',
    label: 'Checkboxes',
    kind: 'form-options',
    values: {
      Title: 'Choose any', Type: 'Checkbox Group', Source: 'static', Options: 'Option 1\nOption 2',
    },
  },
  {
    group: 'Fields', label: 'Date', kind: 'form-date', values: { Title: 'Date', 'Start Year': '1930', 'End Year': YEAR },
  },
  {
    group: 'Fields',
    label: 'Lookup (type-ahead search)',
    kind: 'form-lookup',
    values: {
      Label: 'Search', 'Min Chars': '2', 'Must Pick From Results': 'true', Autocomplete: 'off',
    },
  },
  {
    group: 'Fields', label: 'Long text', kind: 'form-text', values: { Constraint: 'textarea', Label: 'Message', Rows: '4' },
  },
  {
    group: 'Fields', label: 'Consent checkbox', kind: 'form-consent', values: { Label: 'I agree to the [terms and conditions](/terms)', Required: 'true' },
  },
  {
    group: 'Fields', label: 'File upload', kind: 'form-file', values: { Label: 'Attachment', 'Max Size': '10' },
  },
  {
    group: 'Fields', label: 'Hidden value', kind: 'form-hidden', values: { Name: 'source', Value: 'urlParam:utm_source' },
  },
  {
    group: 'Fields', label: 'Button', kind: 'form-button', values: { Title: 'Submit', Type: 'submit' },
  },
  /* layout */
  {
    group: 'Layout', label: 'Section', kind: 'form-container', values: { Title: 'New section', 'Title Level': 'h3' },
  },
  {
    group: 'Layout',
    label: 'Wizard (steps)',
    kind: 'form-container',
    values: {
      Title: 'New wizard', 'Title Level': 'h3', Display: 'wizard', Progress: 'counter',
    },
    steps: ['Step 1', 'Step 2'],
  },
  {
    group: 'Layout', label: 'Step', kind: 'form-container', values: { Title: 'New step', 'Title Level': 'h3' }, needsWizard: true,
  },
  {
    group: 'Layout', label: 'Sub-form (reuse a form)', kind: 'form-include', values: { Title: '', Source: '' },
  },
];

export const isOn = on;
