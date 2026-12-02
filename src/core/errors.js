/** Error types shared across the CLI. */

export class LmError extends Error {
  /**
   * @param {string} message human readable
   * @param {string} [code] machine readable, mirrors Moodle's `errorcode` when known
   * @param {object} [extra] structured detail (method, args, raw response)
   */
  constructor(message, code = "error", extra = undefined) {
    super(message);
    this.name = "LmError";
    this.code = code;
    this.extra = extra;
  }
}

/** Thrown whenever the stored cookie can no longer talk to Moodle. */
export class AuthRequiredError extends LmError {
  constructor(message) {
    super(
      message ||
        "Not logged in (or the cookie expired). Run `lm login` and paste a fresh MoodleSession cookie.",
      "authrequired"
    );
    this.name = "AuthRequiredError";
    this.auth = true;
  }
}

/** Map a Moodle `errorcode` onto something an agent can act on. */
export function normalizeMoodleErrorCode(code) {
  const c = String(code || "").toLowerCase();
  if (!c) return "ajaxerror";
  if (c.includes("sesskey")) return "authrequired";
  if (c.includes("servicerequireslogin") || c.includes("requirelogin")) return "authrequired";
  if (c.includes("access")) return "unavailable";
  return c;
}
