// the submit service runs in Node (Adobe I/O Runtime), never in a browser or on a site
module.exports = {
  env: { node: true, es2022: true, browser: false },
  rules: {
    'import/extensions': ['error', { js: 'always', mjs: 'always' }],
    'no-console': 'off',
    // the platform's own request parameters (Adobe I/O Runtime web actions)
    'no-underscore-dangle': ['error', { allow: ['__ow_body', '__ow_headers', '__ow_method', '__ow_isBase64', '__ow_path', '__ow_query'] }],
    'import/prefer-default-export': 'off',
    // the service shares the form block's pure checks (blocks/form-container/checks.js …) by
    // relative path on purpose: one set of rules for the browser and the server
    'import/no-relative-packages': 'off',
    // SMTP's nodemailer is optional (only that email adapter loads it)
    'import/no-extraneous-dependencies': ['error', { optionalDependencies: true }],
  },
};
