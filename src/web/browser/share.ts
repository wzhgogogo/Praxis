import { pilotEvent } from "./pilot-telemetry.js";
import { $, show, state } from "./runtime.js";
import { api, casePath } from "./transport.js";

type ShareResponse = { url: string; shareText: string };
type ShareMenu = { key: string; result?: ShareResponse; reported?: boolean };
let current: ShareMenu | undefined;

function shareScope() {
  const view = state.view;
  if (!view || view.case.phase !== "PRESENT_RESULTS" || !view.restaurant.presentedCandidateIds?.length
    || state.ui.view !== "CANDIDATES" || state.ui.atEnd || state.pendingCase || state.preview || state.blocked
    || state.sending || state.updating || state.researching || state.preparing || view.restaurant.progress.active) return;
  return {
    key: JSON.stringify([view.case.caseId,view.case.taskVersion]),
    caseId: view.case.caseId, version: view.case.taskVersion,
    restaurantCount: view.restaurant.presentedCandidateIds.length,
  };
}

export function renderShare() {
  const scope = shareScope();
  show("share-control", !!scope);
  if (current?.key !== scope?.key || !scope) {
    current = undefined;
    if ($("share-panel").open) $("share-panel").close();
  }
}

function destinationLink(destination: "x" | "reddit", share: ShareResponse) {
  const target = destination === "x" ? new URL("https://x.com/intent/tweet") : new URL("https://www.reddit.com/submit");
  target.searchParams.set(destination === "x" ? "text" : "title", share.shareText);
  target.searchParams.set("url", share.url);
  return target.href;
}

function resetCopy() {
  $("share-copy-label").textContent = "Copy link";
  $("share-status").textContent = "";
  show("share-manual",false);
  show("share-url",true);
}

function recordShare() {
  const scope = shareScope();
  if (!scope || !current?.result || current.key !== scope.key || current.reported) return;
  current.reported = true;
  pilotEvent("RESULT_SHARED", { restaurantCount: scope.restaurantCount }, scope.caseId);
}

async function copyLink() {
  const menu = current;
  if (!menu?.result) return;
  const url = menu.result.url;
  try {
    await navigator.clipboard.writeText(url);
    if (current !== menu) return;
    recordShare();
    $("share-copy-label").textContent = "Copied";
    $("share-status").textContent = "Link copied.";
  } catch {
    if (current !== menu || !$("share-panel").open) return;
    const input = $("share-manual");
    input.value = url;
    show("share-url",false);
    show("share-manual",true);
    input.focus();
    input.select();
    input.scrollLeft = 0;
    $("share-status").textContent = "Copy the selected link.";
  }
}

async function prepareLink() {
  const scope = shareScope();
  if (!scope) return;
  if (current?.key === scope.key) {
    if (current.result) resetCopy();
    return;
  }
  resetCopy();
  const menu: ShareMenu = {key:scope.key};
  current = menu;
  show("share-url",false);
  show("share-progress",true);
  $("share-progress").textContent = "Creating link…";
  $("share-copy").disabled = true;
  for (const link of [$("share-x"), $("share-reddit")]) link.removeAttribute("href");
  try {
    const share = await api<ShareResponse>(casePath(scope.caseId)+"/share", {
      method:"POST", body:JSON.stringify({taskVersion:scope.version}),
    });
    if (current !== menu) return;
    menu.result = share;
    const link = $("share-url");
    link.href = share.url;
    link.textContent = share.url.replace(/^https?:\/\//, "");
    link.title = share.url;
    $("share-x").href = destinationLink("x", share);
    $("share-reddit").href = destinationLink("reddit", share);
    show("share-progress",false);
    show("share-url",true);
  } catch {
    if (current !== menu) return;
    current = undefined;
    $("share-progress").textContent = "Link unavailable";
    $("share-copy-label").textContent = "Retry";
  }
  $("share-copy").disabled = false;
}

export function initializeShare() {
  const panel = $("share-panel");
  $("share").onclick = () => {
    if (!shareScope()) return;
    void prepareLink();
    panel.showModal();
    $("share").setAttribute("aria-expanded","true");
  };
  $("share-close").onclick = () => panel.close();
  panel.onclick = event => { if (event.target === panel) panel.close(); };
  panel.onclose = () => $("share").setAttribute("aria-expanded","false");
  $("share-copy").onclick = () => { void (current?.result ? copyLink() : prepareLink()); };
  $("share-manual").oncopy = recordShare;
  $("share-x").onclick = $("share-reddit").onclick = recordShare;
}
