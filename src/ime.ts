// While an input method is composing (Japanese, Chinese, Korean, dead keys), Enter, Escape and Tab
// belong to the candidate window, not to the app. Every editor here treats them as commit / cancel, so
// they are kept from the app's handlers in one place rather than checked in each.

/** Whether a keydown is part of an IME composition. Safari ends the composition before the Enter that
 *  confirmed it, so there only the legacy keyCode 229 tells. */
const isComposing = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

/** Hide composition keydowns from every handler in the app. The browser still gets them. */
export function ignoreComposingKeys(target: Window = window): void {
  target.addEventListener(
    "keydown",
    (e) => {
      if (isComposing(e)) e.stopImmediatePropagation();
    },
    true,
  );
}
