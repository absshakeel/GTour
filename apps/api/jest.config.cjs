module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/tests'],
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  // The Vercel AI SDK packages are ESM-only ("type": "module" with no `require`
  // export condition), so Jest's CommonJS runtime needs them down-levelled the
  // same way our own sources are. ts-jest transpiles them on the way in.
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {}],
    '^.+\\.jsx?$': [
      'ts-jest',
      {
        diagnostics: false,
        tsconfig: {
          allowJs: true,
          declaration: false,
          isolatedModules: true,
          module: 'commonjs',
          target: 'es2022',
        },
      },
    ],
  },
  // The AI SDK and its transitive dependencies ship as ESM-only, but pnpm also
  // nests a second "node_modules" segment inside ".pnpm/", so the allow-list
  // has to be anchored at the start of the path to hit the right segment.
  transformIgnorePatterns: ['^(?!.*/node_modules/.pnpm/).*/node_modules/', '\\.pnp\\.[^\\/]+$'],
  // Integration suites boot an in-memory MongoDB, which can take tens of
  // seconds on a cold binary cache.
  testTimeout: 60000,
  moduleNameMapper: {
    '^@gtour/shared-types$': '<rootDir>/../../packages/shared-types/src/index.ts',
    '^@gtour/validation$': '<rootDir>/../../packages/validation/src/index.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts'],
  coverageThreshold: {
    global: {
      branches: 50,
      functions: 60,
      lines: 60,
      statements: 60,
    },
  },
};
