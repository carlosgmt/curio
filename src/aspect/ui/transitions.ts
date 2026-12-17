export interface AspectTransitionOptions {
  respectReducedMotion?: boolean;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => {
    finished: Promise<void>;
  };
};

/** Returns true when View Transitions are supported and motion is allowed. */
export function canUseAspectTransitions(respectReducedMotion = true): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== 'function') {
    return false;
  }
  if (
    respectReducedMotion &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return false;
  }
  return true;
}

/**
 * Wraps polarity, view, or filter state updates in `document.startViewTransition`
 * when available, falling back cleanly to running `update()` directly.
 */
export async function startAspectTransition(
  update: () => void | Promise<void>,
  options: AspectTransitionOptions = {}
): Promise<void> {
  const respectReducedMotion = options.respectReducedMotion ?? true;
  if (!canUseAspectTransitions(respectReducedMotion)) {
    await update();
    return;
  }

  const doc = document as ViewTransitionDocument;
  let ranUpdate = false;
  try {
    const transition = doc.startViewTransition!(async () => {
      ranUpdate = true;
      await update();
    });
    if (transition && transition.finished) {
      await transition.finished.catch(() => undefined);
    }
  } catch {
    if (!ranUpdate) {
      await update();
    }
  }
}
