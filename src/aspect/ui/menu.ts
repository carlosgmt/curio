/**
 * Accessible keyboard-navigable Menu controller (ArrowUp / ArrowDown / Home / End / Escape).
 */
export function initMenuKeyboard(
  menuEl: HTMLElement,
  onClose?: () => void
): () => void {
  const items = (): HTMLButtonElement[] =>
    Array.from(menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));

  const handleKeyDown = (ev: KeyboardEvent): void => {
    const list = items();
    if (list.length === 0) return;
    const idx = list.indexOf(document.activeElement as HTMLButtonElement);

    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      list[(idx + 1) % list.length].focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      const prev = idx <= 0 ? list.length - 1 : idx - 1;
      list[prev].focus();
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      list[0].focus();
    } else if (ev.key === 'End') {
      ev.preventDefault();
      list[list.length - 1].focus();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      onClose?.();
    }
  };

  menuEl.addEventListener('keydown', handleKeyDown);
  return () => menuEl.removeEventListener('keydown', handleKeyDown);
}
