import { type ReactNode, Suspense, useRef } from "react";

/** Mounts a code-split dialog the first time it opens, and keeps it mounted after that: a dialog has to
 *  close itself, not vanish, for the focus to return to where it was. */
export function OnceOpened({ open, children }: { open: boolean; children: ReactNode }) {
  const opened = useRef(false);
  if (open) opened.current = true;
  return opened.current ? <Suspense fallback={null}>{children}</Suspense> : null;
}
