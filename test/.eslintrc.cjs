// tests and dev scripts run in Node (never served to sites: .hlxignore lists test/)
module.exports = {
  env: { node: true, es2022: true },
  rules: {
    'import/no-extraneous-dependencies': ['error', { devDependencies: true }],
    // test files are .mjs modules importing each other with their extension
    'import/extensions': ['error', { js: 'always', mjs: 'always' }],
    'no-console': 'off',
    // tests drive a browser one page at a time, on purpose
    'no-restricted-syntax': 'off',
    'no-await-in-loop': 'off',
  },
};
