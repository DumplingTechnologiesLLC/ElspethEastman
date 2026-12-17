// The position distinguishes duplicate entries and the excerpt identifies the content.
export function editorLabel(kind: string, index: number, text: string) {
  const excerpt = text.slice(0, 72).replace(/\s+/g, ' ').trim();
  return `${kind} ${index + 1} “${excerpt}${text.length > 72 ? '…' : ''}”`;
}
