/*
 * Tests only: an asynchronous check and a cross-field check (blocks/form-container/
 * validators.js). A theme of the Default brand in test/fixtures/configs/form-builder-org.json.
 */
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

// how many times each check ran (the browser test reads it to prove the debounce)
window.fcTestCalls = window.fcTestCalls || { username: 0 };

export default {
  validators: {
    /** Asynchronous: "asks a server" whether the username is free. */
    'free-username': async (value) => {
      window.fcTestCalls.username += 1;
      await wait(300);
      return String(value).toLowerCase() === 'taken' ? 'That username is already taken' : '';
    },
    /** Cross-field: must equal the answer saved as `email`. */
    'same-email': (value, ctx) => (value === ctx.values?.email ? '' : 'The email addresses don\'t match'),
  },
};
