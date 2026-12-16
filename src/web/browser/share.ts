import { $, show, state } from "./runtime.js";
import { api, casePath } from "./transport.js";

type ShareResponse = { token: string; url: string; shareText: string };
type Destination = "copy" | "x" | "reddit";
let opened: {key: string; pending?: Promise<ShareResponse>} | undefined;

function shareScope() {
  const view = state.view;
  if (!view || view.case.phase !== "PRESENT_RESULTS" || !view.restaurant.presentedCandidateIds?.length
    || state.ui.view !== "CANDIDATES" || state.ui.atEnd || state.pendingCase || state.preview || state.blocked
    || state.sending || state.updating || state.researching || state.preparing || view.restaurant.progress.active) return;
  return {key: JSON.stringify([view.case.caseId,view.case.taskVersion]), caseId: view.case.caseId, version: view.case.taskVersion};
}

function closeShare(focus = false) {
  if (!opened) return;
  opened = undefined;
  show("share-panel", false);
  $("share").setAttribute("aria-expanded", "false");
  if (focus) $("share").focus({preventScroll:true});
}

export function renderShare() {
  const scope = shareScope();
  show("share-control", !!scope);
  if (opened?.key !== scope?.key) closeShare();
}

function destinationLink(destination: "x" | "reddit", share: ShareResponse) {
  const target = destination === "x" ? new URL("https://x.com/intent/tweet") : new URL("https://www.reddit.com/submit");
  target.searchParams.set(destination === "x" ? "text" : "title", share.shareText);
  target.searchParams.set("url", share.url);
  return target.href;
}

async function shareOn(destination: Destination) {
  const scope = shareScope(), menu = opened;
  if (!scope || !menu || menu.key !== scope.key) return;
  const buttons = [$("share-copy"),$("share-x"),$("share-reddit")];
  if (buttons.some(button => button.disabled)) return;
  const popup = destination !== "copy" ? window.open("about:blank", "_blank") : null;
  if (popup) popup.opener = null;
  buttons.forEach(button=>{button.disabled=true;});
  $("share-status").textContent = "";
  try {
    menu.pending ??= api<ShareResponse>(casePath(scope.caseId)+"/share", {method:"POST",
      body:JSON.stringify({taskVersion:scope.version})});
    const share = await menu.pending;
    if (shareScope()?.key !== scope.key) {popup?.close();return;}
    if (destination === "copy") {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(share.url);
          if (opened === menu) {
            $("share-copy").textContent = "Copied";
            $("share-status").textContent = "Link copied.";
          }
          return;
        } catch { /* A manual copy field also covers browsers that deny clipboard access. */ }
      }
      if (opened !== menu) return;
      const input = $("share-manual");
      input.value = share.url;
      show("share-manual",true);
      input.focus();
      input.select();
      $("share-status").textContent = "Copy the selected link.";
    } else {
      const href = destinationLink(destination,share);
      if (popup && !popup.closed) {
        const link = popup.document.createElement("a");
        link.href = href;
        link.rel = "noopener noreferrer";
        popup.document.body.append(link);
        link.click();
      } else if (opened === menu) {
        const link = $("share-external");
        link.href = href;
        link.textContent = destination === "x" ? "Open X" : "Open Reddit";
        show("share-external",true);
        link.focus();
      }
    }
  } catch {
    popup?.close();
    menu.pending = undefined;
    if (opened === menu) $("share-status").textContent = "Could not share these results. Try again.";
  } finally {
    buttons.forEach(button=>{button.disabled=false;});
  }
}

export function initializeShare() {
  $("share").onclick = () => {
    if (opened) {closeShare(true);return;}
    const scope = shareScope();
    if (!scope) return;
    opened = {key:scope.key};
    $("share-copy").textContent = "Copy link";
    $("share-status").textContent = "";
    show("share-manual",false);
    show("share-external",false);
    show("share-panel",true);
    $("share").setAttribute("aria-expanded","true");
    $("share-copy").focus({preventScroll:true});
  };
  $("share-copy").onclick=()=>{void shareOn("copy");};
  $("share-x").onclick=()=>{void shareOn("x");};
  $("share-reddit").onclick=()=>{void shareOn("reddit");};
  document.addEventListener("pointerdown", event => {
    if (opened && event.target instanceof Node && !$("share-control").contains(event.target)) closeShare();
  });
  document.addEventListener("keydown", event => {
    if (!opened || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeShare(true);
  }, true);
}
