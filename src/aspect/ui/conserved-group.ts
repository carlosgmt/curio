/**
 * Width-Conserving Connected Button Group Controller
 * - Enforces sum(p_i - p_0) === 0 across N segments
 * - Supports ArrowLeft / ArrowRight / Home / End keyboard navigation
 */

export interface ConservedGroupOptions {
  basePadPx?: number;
  expandDeltaPx?: number;
  onSelect?: (button: HTMLButtonElement, index: number) => void;
  onWidthMeasured?: (widthPx: number) => void;
}

export function applyConservedPadding(
  groupEl: HTMLElement,
  activeBtn: HTMLButtonElement,
  basePadPx = 14,
  expandDeltaPx = 6
): void {
  const btns = Array.from(groupEl.querySelectorAll<HTMLButtonElement>('.asp-connected-btn'));
  const N = btns.length;
  if (N < 2) return;

  const isTablist = groupEl.getAttribute('role') === 'tablist';
  const neighborComp = expandDeltaPx / (N - 1);

  for (const btn of btns) {
    const isActive = btn === activeBtn;
    btn.classList.toggle('active', isActive);
    if (isTablist) {
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.tabIndex = isActive ? 0 : -1;
    } else {
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
    const pad = isActive ? basePadPx + expandDeltaPx : basePadPx - neighborComp;
    btn.style.setProperty('--asp-pad-x', `${pad.toFixed(2)}px`);
  }
}

export function initConservedGroup(
  groupEl: HTMLElement,
  options: ConservedGroupOptions = {}
): () => void {
  const basePadPx = options.basePadPx ?? 14;
  const expandDeltaPx = options.expandDeltaPx ?? 6;
  const btns = Array.from(groupEl.querySelectorAll<HTMLButtonElement>('.asp-connected-btn'));
  if (btns.length === 0) return () => {};

  const initial =
    btns.find(
      (b) =>
        b.classList.contains('active') ||
        b.getAttribute('aria-selected') === 'true' ||
        b.getAttribute('aria-pressed') === 'true'
    ) ?? btns[0];

  applyConservedPadding(groupEl, initial, basePadPx, expandDeltaPx);

  let measureTimer: ReturnType<typeof setTimeout> | null = null;

  const activate = (btn: HTMLButtonElement): void => {
    const idx = btns.indexOf(btn);
    applyConservedPadding(groupEl, btn, basePadPx, expandDeltaPx);
    options.onSelect?.(btn, idx);

    if (options.onWidthMeasured) {
      if (measureTimer) clearTimeout(measureTimer);
      const rawDur = getComputedStyle(groupEl).getPropertyValue('--spring-duration');
      const delayMs = Number.isFinite(parseFloat(rawDur)) ? Math.max(50, parseFloat(rawDur) + 40) : 390;
      measureTimer = setTimeout(() => {
        options.onWidthMeasured?.(groupEl.getBoundingClientRect().width);
      }, delayMs);
    }
  };

  const handleClick = (ev: Event): void => {
    const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '.asp-connected-btn'
    );
    if (target && groupEl.contains(target)) {
      activate(target);
    }
  };

  const handleKeyDown = (ev: KeyboardEvent): void => {
    const current = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '.asp-connected-btn'
    );
    if (!current || !groupEl.contains(current)) return;
    const idx = btns.indexOf(current);
    let nextIdx = -1;

    if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % btns.length;
    else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + btns.length) % btns.length;
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = btns.length - 1;

    if (nextIdx >= 0) {
      ev.preventDefault();
      btns[nextIdx].focus();
      activate(btns[nextIdx]);
    }
  };

  groupEl.addEventListener('click', handleClick);
  groupEl.addEventListener('keydown', handleKeyDown);

  return () => {
    if (measureTimer) clearTimeout(measureTimer);
    groupEl.removeEventListener('click', handleClick);
    groupEl.removeEventListener('keydown', handleKeyDown);
  };
}
