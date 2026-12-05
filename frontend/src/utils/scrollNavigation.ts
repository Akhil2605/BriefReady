/**
 * Scroll smoothly to a target section and shift keyboard focus cleanly once scrolling finishes,
 * following the modern-web-guidance `scroll-completion-effects` pattern with fallback for browsers
 * where `scrollIntoView()` returns `undefined`.
 */
let activeScrollToken = 0;

function waitForScrollCompletion(
  result: unknown,
  reducedMotion: boolean
): Promise<void> {
  if (reducedMotion) return Promise.resolve();
  if (result instanceof Promise) {
    return result.then(() => undefined);
  }
  return new Promise((resolve) => {
    let timeoutId: number | undefined;
    const finish = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      window.removeEventListener("scrollend", finish);
      window.removeEventListener("scroll", onScroll);
      resolve();
    };
    const onScroll = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(finish, 90);
    };
    window.addEventListener("scrollend", finish, { once: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    timeoutId = window.setTimeout(finish, 110);
  });
}

export async function scrollToElementAndFocus(
  targetId: string,
  focusSelector?: string
): Promise<void> {
  const token = ++activeScrollToken;
  const target = document.getElementById(targetId);
  if (!target) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const result = (target.scrollIntoView as (opts?: ScrollIntoViewOptions) => unknown)({
    behavior: reducedMotion ? "auto" : "smooth",
    block: "start",
  });

  await waitForScrollCompletion(result, reducedMotion);
  if (token !== activeScrollToken) return;

  const focusEl =
    (focusSelector ? target.querySelector<HTMLElement>(focusSelector) : null) ??
    target.querySelector<HTMLElement>("h2, h3, textarea, input, button") ??
    target;

  if (!focusEl.hasAttribute("tabindex") && !focusEl.matches("a,button,input,textarea,select")) {
    focusEl.setAttribute("tabindex", "-1");
  }
  focusEl.focus({ preventScroll: true });
}
