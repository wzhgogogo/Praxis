import { LANDING_BACKGROUND_SCRIPT } from "./landing-background.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const source = fileURLToPath(new URL("./browser/", import.meta.url));
const PILOT_LOGIN_SCRIPT = `(() => {
  for (const form of document.querySelectorAll("form[novalidate]")) {
    const widget = form.querySelector(".cf-turnstile");
    const hasResponse = () => Boolean(form.querySelector('[name="cf-turnstile-response"]')?.value.trim());
    let passed = false;

    if (widget) {
      const submit = form.querySelector(".email-submit");
      const status = form.querySelector(".turnstile-status");
      const updateSecurityStatus = message => {
        passed = message === "";
        submit.disabled = !passed;
        status.hidden = passed;
        status.textContent = message;
      };
      const fail = () => updateSecurityStatus("Security check couldn't load. Refresh or continue with Google.");
      window.keenwayTurnstilePassed = token => {
        if (typeof token === "string" && token.trim()) updateSecurityStatus("");
      };
      window.keenwayTurnstileExpired = () => updateSecurityStatus("Security check expired. Complete it again.");
      window.keenwayTurnstileError = fail;
      document.getElementById("turnstile-api")?.addEventListener("error", fail, {once:true});
      if (hasResponse()) updateSecurityStatus("");
      setTimeout(() => { if (!passed && !window.turnstile) fail(); }, 10_000);
    }

    form.addEventListener("submit", event => {
      if (event.submitter?.hasAttribute("formnovalidate")) return;
      // The first, hidden submit button still handles Enter in the email field.
      if (widget && (!passed || !hasResponse())) {
        event.preventDefault();
        return;
      }
      const email = form.querySelector("#email");
      if (email instanceof HTMLInputElement) email.value = email.value.trim();
      const code = form.querySelector("#code");
      if (code instanceof HTMLInputElement) code.value = code.value.replace(/\\s+/g, "");
      if (form.checkValidity()) return;
      event.preventDefault();
      const invalid = form.querySelector(":invalid");
      if (!(invalid instanceof HTMLElement)) return;
      invalid.classList.remove("shake");
      void invalid.offsetWidth;
      invalid.classList.add("shake");
      invalid.focus();
    });
  }
})();`;

const assets = new Map<string, string>([
  ["/assets/landing.js", LANDING_BACKGROUND_SCRIPT],
  ["/assets/pilot-login.js", PILOT_LOGIN_SCRIPT],
]);
// Built servers serve emitted ES modules. tsx entry points compile the same
// modules once with the repository's existing TypeScript compiler.
const temporary = existsSync(join(source, "entry.js")) ? undefined : mkdtempSync(join(tmpdir(), "praxis-web-"));
try {
  if (temporary) {
    const config = fileURLToPath(new URL("../../tsconfig.web.json", import.meta.url));
    execFileSync(process.execPath, [join(require.resolve("typescript/package.json"), "../lib/tsc.js"), "-p", config, "--noEmit", "false", "--outDir", temporary]);
  }
  for (const file of readdirSync(temporary ?? source)) {
    if (file.endsWith(".js")) assets.set("/assets/workspace/" + file, readFileSync(join(temporary ?? source, file), "utf8"));
  }
} finally {
  if (temporary) rmSync(temporary, { recursive: true });
}
export function workspaceAsset(path: string): string | undefined {
  return assets.get(path);
}
