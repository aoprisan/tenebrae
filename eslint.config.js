import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// CLAUDE.md hard rule: src/sim is headless and deterministic.
const nondeterministicGlobals = [
  { name: 'Date', message: 'sim/gen must be deterministic: no Date.' },
  { name: 'performance', message: 'sim/gen must be deterministic: no performance.now.' },
];
const domGlobals = ['window', 'document', 'navigator', 'requestAnimationFrame', 'setTimeout', 'setInterval'].map(
  (name) => ({ name, message: 'src/sim is headless: no DOM or timers.' }),
);
const noMathRandom = {
  object: 'Math',
  property: 'random',
  message: 'Use the seeded PRNG from src/sim/prng.ts, passed explicitly.',
};

export default tseslint.config(
  { ignores: ['dist/', 'dev-dist/', 'node_modules/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...nondeterministicGlobals, ...domGlobals],
      'no-restricted-properties': ['error', noMathRandom],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'src/sim must not import three.js.' },
            {
              group: ['**/render/**', '**/audio/**', '**/ui/**', '**/input/**', '**/app/**'],
              message: 'src/sim must not depend on presentation layers.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/gen/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...nondeterministicGlobals],
      'no-restricted-properties': ['error', noMathRandom],
    },
  },
);
