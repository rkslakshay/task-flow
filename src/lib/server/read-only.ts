import { isDemoEmail } from "@/lib/demo-accounts";
import { HttpError } from "./api";

/**
 * Shared demo accounts are read-only: anyone can sign in to them, so nobody may change what the
 * next visitor sees.
 *
 * The decision uses only the signed-in user's own database record (found through the hashed
 * session cookie), never anything the request says about itself. That record's email cannot
 * become, or stop being, a demo address: demo accounts cannot change their email, and no other
 * account can register at or move to the reserved demo domain.
 */
export const READ_ONLY_CODE = "read_only";
export const READ_ONLY_MESSAGE = "This is a shared demo account, so changes are not saved. Create your own account to make changes.";

export const isReadOnlyAccount = (user: { email: string }) => isDemoEmail(user.email);

/** Throws 403 `read_only` before anything is written for a shared demo account. */
export function assertWritable(user: { email: string }) {
  if (isReadOnlyAccount(user)) throw new HttpError(403, READ_ONLY_MESSAGE, READ_ONLY_CODE);
}
