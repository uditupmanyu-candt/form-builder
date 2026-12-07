/*
 * Brand: Default (was Net Generation) — sample hooks (see ../brands.js for the contract).
 * Validators are referenced from a field's `Validator` cell, e.g. `usta-number`.
 */
export default {
  validators: {
    /** A USTA membership number: 10 digits (spaces allowed while typing). */
    'usta-number': (value) => (!value || /^\d{10}$/.test(String(value).replace(/\s+/g, ''))
      ? '' : 'A USTA number has 10 digits.'),
    /** A date (yyyy-mm-dd) that is today or later. */
    'not-in-past': (value) => {
      if (!value) return '';
      const today = new Date().toISOString().slice(0, 10);
      return String(value) >= today ? '' : 'Pick today or a later date.';
    },
  },
};
