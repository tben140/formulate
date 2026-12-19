/**
 * Component and hook tests (SHO-224), on Expo's Jest preset with React Native
 * Testing Library. Playwright (e2e/) runs the app's web build, where the cart
 * can't work (secure storage is native only); these run the native code paths
 * with secure storage mocked.
 *
 * @type {import("jest").Config}
 */
module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/{lib,components,app}/**/*.test.{ts,tsx}"],
  setupFilesAfterEnv: ["<rootDir>/test/setup.ts"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/$1" },
  // The workspace packages ship TypeScript source, so they go through Babel too.
  // `.pnpm` because pnpm keeps each package under node_modules/.pnpm/…/node_modules.
  transformIgnorePatterns: [
    "node_modules/(?!(\\.pnpm|(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|react-native-svg|@formulate/.*|@shopify/.*|nativewind|react-native-css-interop|@tanstack/.*|css-what|htmlparser2|entities|domhandler|domutils|dom-serializer|domelementtype))",
  ],
  clearMocks: true,
  // The first render in a file loads React Native's modules cold, which took
  // over Jest's 5 s default on a CI runner, and then over 20 s once turbo ran
  // web's larger Vitest suite beside it (#295). A hang still fails, just later.
  testTimeout: 60_000,
};
