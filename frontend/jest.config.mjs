import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const config = {
  testEnvironment: "jest-environment-jsdom",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^server-only$": "<rootDir>/jest.server-only.js",
  },
  testPathIgnorePatterns: ["<rootDir>/node_modules/", "<rootDir>/.next/"],
  collectCoverageFrom: [
    // test coverage for all files in the features directory, except test files
    "src/features/**/*.{ts,tsx}",
    "!src/features/**/*.test.{ts,tsx}",
  ],
  coverageThreshold: {
    // optional: fail the run if coverage drops below
    //global: { lines: 80 },
  },
};

/*
 * sanitize-html's parser (htmlparser2 and its dom* helpers, entities) ships
 * ES modules only: Jest must transform them. next/jest sets its own
 * transformIgnorePatterns, so they're replaced after it resolves.
 */
const ESM_PACKAGES = ["htmlparser2", "domhandler", "domutils", "dom-serializer", "domelementtype", "entities"];

const jestConfig = async () => {
  const resolved = await createJestConfig(config)();
  return {
    ...resolved,
    transformIgnorePatterns: [`/node_modules/(?!(${ESM_PACKAGES.join("|")})/)`, "^.+\\.module\\.(css|sass|scss)$"],
  };
};

export default jestConfig;
