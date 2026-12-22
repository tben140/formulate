import { createHash } from "node:crypto";

// Identify the basket displayed in this tab without putting the cart key in a URL.
// The server still checks ownership against the current session.
export const checkoutReference = (id: string) =>
  createHash("sha256").update(id).digest("hex");
