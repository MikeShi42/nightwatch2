import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

const noRealTime = [
  {
    selector: "CallExpression[callee.name='setTimeout']",
    message: 'Take a Clock. Real timers make tests flaky.',
  },
  {
    selector: "CallExpression[callee.name='setInterval']",
    message: 'Take a Clock. Real timers make tests flaky.',
  },
  {
    selector:
      "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'Take a Clock. Real time makes tests flaky.',
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'Take a Clock. Real time makes tests flaky.',
  },
  {
    selector: "CallExpression[callee.property.name='waitForTimeout']",
    message: 'Wait for a fact, not a duration.',
  },
];

export default ts.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'test-results/**',
      'evals/private/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true },
      ],
      '@typescript-eslint/no-confusing-void-expression': 'off',
      '@typescript-eslint/no-invalid-void-type': 'off',
    },
  },
  {
    files: [
      'packages/{daemon,testkit}/**/*.ts',
      'packages/*/tests/**',
      'e2e/**',
    ],
    rules: { 'no-restricted-syntax': ['error', ...noRealTime] },
  },
  {
    files: ['packages/daemon/src/clock.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  { files: ['**/*.tsx'], ...hooks.configs.flat.recommended },
  {
    files: ['**/*.{js,mjs}'],
    ...ts.configs.disableTypeChecked,
    languageOptions: {
      parserOptions: { projectService: false },
      globals: { process: 'readonly', console: 'readonly' },
    },
  },
);
