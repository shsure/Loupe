// Claude sends plain newlines, whatever the file uses. The checks don't depend on line endings.
const toPlainNewlines = (text) => text.replace(/\r\n/g, '\n');

// Works out the text before and after the edit, without touching the file.
// Returns null if the edit can't be matched to the file.
export function applyEdit(toolName, toolInput, currentText) {
  const before = toPlainNewlines(currentText ?? '');
  if (toolName === 'Write') {
    return { before, after: toPlainNewlines(toolInput.content) };
  }
  if (toolName !== 'Edit') {
    return null;
  }

  const oldText = toPlainNewlines(toolInput.old_string);
  const newText = toPlainNewlines(toolInput.new_string);
  if (oldText === '') {
    return before === '' ? { before, after: newText } : null;
  }

  const pieces = before.split(oldText);
  const matches = pieces.length - 1;
  if (matches === 0 || (matches > 1 && !toolInput.replace_all)) {
    return null;
  }
  return { before, after: pieces.join(newText) };
}
