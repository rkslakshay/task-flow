import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  {
    rules: {
      // Sign-in and sign-out deliberately do a full page load, to discard all in-memory user state.
      "@next/next/no-location-assign-relative-destination": "off",
    },
  },
  { ignores: [".next/**", ".next-*/**", "node_modules/**", "public/sw.js", "drizzle/**", "test-results/**", "playwright-report/**", "next-env.d.ts"] },
];
export default config;
