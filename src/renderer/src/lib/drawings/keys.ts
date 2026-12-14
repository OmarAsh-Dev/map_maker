/** Inputs that take no typed text, so shortcuts like Ctrl+Z still work while they have focus. */
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file', 'image'])

/** True when a key press belongs to a text field, so map shortcuts must ignore it. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type)
  return ['TEXTAREA', 'SELECT'].includes(target.tagName)
}
