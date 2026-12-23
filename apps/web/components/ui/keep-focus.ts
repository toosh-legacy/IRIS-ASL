const TARGETS = 'button:enabled, a[href], [tabindex="0"]';

/** What the focused control was inside of, nearest first, and where, noted while it is still on the page. */
interface Trail {
  element: HTMLElement | SVGElement;
  parents: { element: Element; index: number; next: Element | null; previous: Element | null }[];
}
function follow(element: HTMLElement | SVGElement): Trail {
  const parents: Trail["parents"] = [];
  let child: Element = element;
  for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
    const index = Array.prototype.indexOf.call(at.children, child);
    parents.push({ element: at, index, next: at.nextElementSibling, previous: at.previousElementSibling });
    child = at;
  }
  return { element, parents };
}

function nearest({ parents }: Trail): HTMLElement | null {
  for (const { element, index, next, previous } of parents) {
    if (!element.isConnected) continue;
    // First what took its place: the button that opened a form, or the next row of a list.
    for (const place of [element.children[index], element.children[index - 1], element, next, previous]) {
      if (!place?.isConnected) continue;
      const found = place.matches(TARGETS) ? (place as HTMLElement) : place.querySelector<HTMLElement>(TARGETS);
      if (found?.checkVisibility()) return found;
      // Nothing left to press on this page or panel, so say where the person is.
      const title = place.querySelector<HTMLElement>("h1");
      if (title) return title;
    }
  }
  return document.querySelector<HTMLElement>("h1");
}

/**
 * A button often removes itself by working: Confirm, Save, Start captions. The browser then drops
 * focus to the top of the page. This moves it to the nearest control that is still there.
 */
export function keepFocus() {
  let last: Trail | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    timer = undefined;
    if (!last || (document.activeElement && document.activeElement !== document.body)) return;
    if (last.element.isConnected) {
      // Disabled while it worked, and now enabled again. While still disabled, focus() does nothing.
      last.element.focus({ preventScroll: true });
      return;
    }
    const target = nearest(last);
    if (!target) return;
    if (target.tagName === "H1") {
      target.tabIndex = -1;
      target.style.outline = "none";
    }
    target.focus({ preventScroll: true });
  };
  const onFocus = ({ target }: FocusEvent) => {
    if (target instanceof HTMLElement || target instanceof SVGElement) last = follow(target);
  };
  // Pressing an empty part of the page is a real choice to have nothing focused.
  const onPointer = () => {
    last = null;
  };
  const observer = new MutationObserver(() => {
    // After dialogs have handed focus back themselves. Streaming captions must not postpone it for ever.
    if (last) timer ??= setTimeout(check, 80);
  });
  document.addEventListener("focusin", onFocus);
  document.addEventListener("pointerdown", onPointer, true);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  return () => {
    clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("pointerdown", onPointer, true);
  };
}
