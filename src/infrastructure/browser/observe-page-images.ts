import type { Page } from "playwright-core";
import type { BrowserSnapshot } from "./browser-runtime.js";

const pageImages = (nodes: readonly Element[]) => nodes.filter((node):node is HTMLImageElement=>node instanceof HTMLImageElement).slice(0,150).map(image=>({
    src:(image.getAttribute('src')??'').slice(0,4096),srcset:(image.getAttribute('srcset')??'').slice(0,8192),
    lazySrc:(image.getAttribute('data-src')??image.getAttribute('data-lazy-src')??image.getAttribute('data-original')??'').slice(0,4096),
    currentSrc:image.currentSrc.slice(0,4096),width:image.naturalWidth,height:image.naturalHeight,
  }));

/** Passive DOM observation. Reading image attributes never triggers a load. */
export async function observePageImages(page: Page): Promise<NonNullable<BrowserSnapshot["images"]>> {
  return page.locator("img").evaluateAll(pageImages);
}

const visibleHtml = (body: HTMLElement) => {
    // Cloning an img can trigger a second request even while detached.
    // Serialize the existing tree without constructing any DOM nodes.
    const source = {
      escape(text: string) { return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"); },
      read(node: Node): string {
        if (node.nodeType === Node.TEXT_NODE) return this.escape(node.textContent ?? "");
        if (!(node instanceof Element)) return "";
        const style = getComputedStyle(node);
        if (node.matches('script,style,template,noscript,[hidden],[aria-hidden="true"]')
          || style.display === "none" || style.visibility === "hidden") return "";
        const name = node.tagName.toLowerCase();
        const attributes = new Map([...node.attributes].map(attribute => [attribute.name, attribute.value]));
        if (node instanceof HTMLInputElement) {
          attributes.set("value", node.value);
          if (node.checked) attributes.set("checked", ""); else attributes.delete("checked");
        }
        if (node instanceof HTMLOptionElement) {
          if (node.selected) attributes.set("selected", ""); else attributes.delete("selected");
        }
        const tag = `<${name}${[...attributes].map(([key, value]) => ` ${key}="${this.escape(value)}"`).join("")}>`;
        return tag + (/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name)
          ? "" : [...node.childNodes].map(child => this.read(child)).join("") + `</${name}>`);
      },
    };
    return source.read(body);
  };

function pageBusy() {
    const busy = [...document.querySelectorAll('[aria-busy="true"],[role="progressbar"],[class]')].filter(element => {
      if (!element.matches('[aria-busy="true"],[role="progressbar"]') && !/(?:^|[\s_-])(?:spinner|loader|skeleton)(?:$|[\s_-])/i.test(element.className.toString())) return false;
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0 && style.display !== "none" && style.visibility !== "hidden";
    });
    const rules = {
      describe(element: Element) { return element.matches('[aria-busy="true"]') ? '[aria-busy="true"]' : element.matches('[role="progressbar"]') ? '[role="progressbar"]' : '.' + element.className.toString().split(/\s+/).filter(value => /spinner|loader|skeleton/i.test(value)).join('.'); },
      decoration(element: Element) {
        for (let node: Element | null = element; node; node = node.parentElement) if (getComputedStyle(node).opacity === "0") return true;
        if (element.matches('[aria-busy="true"],[role="progressbar"]')) return false;
        if ((element as HTMLElement).innerText?.trim()) return false;
        const box = element.getBoundingClientRect();
        for (let frame = element.parentElement; frame && !frame.matches('html,body,main,form,section,article'); frame = frame.parentElement) {
          // A real media surface, or a separate empty, dimensioned preview
          // surface inside an observed navigation wrapper. Neither names nor
          // private attributes/classes identify the preview.
          const navigation = frame.tagName === "A" && frame.hasAttribute("target");
          const text = (frame as HTMLElement).innerText?.replace(/\s+/g," ").trim();
          // Mixed prose cards are not media previews. A navigation preview
          // may carry its own public accessible label, but no other prose.
          if (text && (!navigation || text !== frame.getAttribute("aria-label")?.replace(/\s+/g," ").trim())) continue;
          const frameBox = frame.getBoundingClientRect();
          const geometry = {sameArea(left: DOMRect, right: DOMRect) {return [left.left-right.left,left.right-right.right,left.top-right.top,left.bottom-right.bottom].every(delta => Math.abs(delta) <= 1);}};
          const surfaces = [...frame.querySelectorAll('img,picture,video,canvas,svg,iframe,[role="img"],div')].filter(node => {
            if (node === element || element.contains(node) || node.contains(element) || busy.includes(node) || (node as HTMLElement).innerText?.trim()) return false;
            const style = getComputedStyle(node), area = node.getBoundingClientRect();
            return area.width > 0 && area.height > 0 && style.display !== "none" && style.visibility !== "hidden"
              && (node.matches('img,picture,video,canvas,svg,iframe,[role="img"]') || style.backgroundImage !== "none" || navigation && node.children.length === 0)
              // A preview mask fills its independent surface and frame;
              // a small body placeholder inside a large image does not.
              && geometry.sameArea(box,area) && geometry.sameArea(area,frameBox);
          });
          if (!surfaces.length) continue;
          const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
          let coveredText = false;
          while (walker.nextNode()) {
            const node = walker.currentNode, parent = node.parentElement;
            if (!node.textContent?.trim() || !parent || element.contains(parent)) continue;
            const style = getComputedStyle(parent);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
            const range = document.createRange(); range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
              if (rect.right <= box.left || rect.left >= box.right || rect.bottom <= box.top || rect.top >= box.bottom) continue;
              const hit = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
              if (hit && element.contains(hit)) coveredText = true;
            }
          }
          if (!coveredText) return true;
        }
        return false;
      },
    };
    // Filter the complete DOM before either diagnostic is capped. The generic
    // settlement marker list (including aria-hidden loaders) is unchanged.
    return {busySelectors: busy.slice(0, 12).map(element => rules.describe(element)),
      contentBusySelectors: busy.filter(element => !rules.decoration(element)).slice(0, 12).map(element => rules.describe(element))};

}

const interactiveState = () => [...document.querySelectorAll("input,select,textarea,button,[role=combobox],[role=option],[role=checkbox],[role=radio],[role=slider]")]
    .filter(element => {
      const style = getComputedStyle(element);
      return (element as HTMLElement).getClientRects().length > 0 && style.display !== "none" && style.visibility !== "hidden";
    })
    .map((element, index) => {
    const field = element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    return JSON.stringify({
      index,
      tag: element.tagName,
      role: element.getAttribute("role"),
      name: element.getAttribute("name"),
      id: element.id,
      value: "value" in field ? field.value : element.getAttribute("data-value"),
      checked: field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio") ? field.checked : (element.getAttribute("role") === "checkbox" || element.getAttribute("role") === "radio") ? element.getAttribute("aria-checked") : undefined,
      selected: element.getAttribute("aria-selected"),
      disabled: (element as HTMLButtonElement).disabled || element.getAttribute("aria-disabled") === "true" || element.getAttribute("data-state") === "disabled",
      expanded: element.getAttribute("aria-expanded"),
    });
  }).join("\n");

export function observeVisibleHtml(page: Page, timeout = 5_000): Promise<string> {
  return page.locator("body").evaluate(visibleHtml, undefined, { timeout });
}

export function pageBusyDiagnostics(page: Page): Promise<ReturnType<typeof pageBusy>> {
  return page.evaluate(pageBusy);
}

export function observeInteractiveState(page: Page): Promise<string> {
  return page.evaluate(interactiveState);
}

function capturePage(body: HTMLElement) {
  const textBefore = body.innerText;
  const busy = pageBusy();
  const state = interactiveState();
  const doctype = document.doctype ? new XMLSerializer().serializeToString(document.doctype) : "";
  const html = doctype + document.documentElement.outerHTML;
  const images = pageImages([...document.querySelectorAll("img")]);
  const visible = visibleHtml(body);
  const text = body.innerText;
  return { url: document.URL, title: document.title, text, html, images,
    visibleHtml: visible, interactiveState: state, busy, visibleTextChanging: text !== textBefore };
}

export type PlaywrightPageSample = ReturnType<typeof capturePage>;

// Playwright and the isolated form world both serialize functions. Bundle
// only code-owned functions, with no host-page text interpolated as code.
export const capturePageSource = 'function(body) { const __name = value => value; const pageImages = (' + pageImages.toString()
  + '); const visibleHtml = (' + visibleHtml.toString() + '); const pageBusy = (' + pageBusy.toString()
  + '); const interactiveState = (' + interactiveState.toString() + '); return (' + capturePage.toString() + ')(body); }';
const captureInUtilityWorld = new Function("return (" + capturePageSource + ")")() as typeof capturePage;

export function observePlaywrightPage(page: Page, timeout = 5_000): Promise<PlaywrightPageSample> {
  return page.locator("body").evaluate(captureInUtilityWorld, undefined, { timeout });
}
