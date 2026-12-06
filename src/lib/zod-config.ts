import { z } from "zod";

/**
 * Zod 4 checks whether `new Function` is allowed so it can compile faster validators. Under the
 * app's Content-Security-Policy (no 'unsafe-eval', src/proxy.ts) the check fails harmlessly but
 * is still reported as a CSP violation in every browser. `jitless` skips the check and uses the
 * plain validators Zod falls back to anyway. Imported by every module that defines schemas.
 */
z.config({ jitless: true });
