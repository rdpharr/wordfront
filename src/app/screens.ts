/**
 * HTML for the menu screens that are mostly text: How to play, About, and the
 * confirmation before erasing the run history. Numbers come from the config, so the
 * help stays true when the game is retuned.
 */
import type { Tunables } from "../core/config";
import { REPO, TIP_JAR } from "./links";
import type { Platform } from "./platform";

const key = (k: string) => `<kbd>${k}</kbd>`;

export function helpHtml(cfg: Tunables): string {
  return `<h2>How to play</h2>
    <div class="help">
      <p><b>Type the word on an enemy to shoot it.</b> Don't let anything reach the barricade.</p>
      <p>${key("Backspace")} lets go of a word so you can switch to another.</p>
      <p>${key("Enter")} calls an airstrike when you're swamped. You start with ${cfg.emp.count}.</p>
    </div>
    <button data-act="back">Got it</button>`;
}

export function aboutHtml(version: string, platform: Platform): string {
  const offline =
    platform.kind === "browser"
      ? `<button data-act="offline" class="secondary">Get the offline version</button>`
      : "";
  return `<h2>About Wordfront</h2>
    <p class="muted">Version ${version}${platform.kind === "browser" ? " · web" : ""}</p>
    <p>A free, open-source typing game.</p>
    <button data-act="tip">Buy me a coffee ☕</button>
    <button data-act="source" class="secondary">Source code and releases</button>
    ${offline}
    <button data-act="bug" class="secondary">Report a bug</button>
    <div class="credits">
      <h3>Credits</h3>
      <p>Code under the MIT License. Art and music made with ChatGPT and dedicated to the public
         domain (CC0 1.0).</p>
      <p>The word list is built from <b>wordfreq</b> by Robyn Speer (data CC BY-SA 4.0), the
         <b>SCOWL / Hunspell en_US</b> dictionary, and the <b>List of Dirty, Naughty, Obscene, and
         Otherwise Bad Words</b> (CC BY 4.0) as a blocklist. The word list itself is shared under
         <b>CC BY-SA 4.0</b>.</p>
      <p class="muted">${REPO.replace("https://", "")} · ${TIP_JAR.replace("https://", "")}</p>
    </div>
    <button data-act="back">Back</button>`;
}

export function resetConfirmHtml(runs: number, keepsLogs: boolean): string {
  return `<h2>Erase run history?</h2>
    <p>This deletes all ${runs} run${runs === 1 ? "" : "s"} from your history and charts, and the letter pairs and words the game has learned you find tricky. It can't be undone.</p>
    ${keepsLogs ? `<p class="muted">Your gameplay logs are kept.</p>` : ""}
    <button data-act="back">Cancel</button>
    <button data-act="reset-yes" class="danger">Erase history</button>`;
}
