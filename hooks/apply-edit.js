// Works out the file as it will be saved, without touching it.
export function applyEdit(toolName, toolInput, currentText) {
  const before = currentText ?? '';
  if (toolName === 'Write') {
    return { before, after: toolInput.content };
  }
  if (toolName !== 'Edit') {
    return null;
  }

  // Claude sends plain newlines. The file keeps its own line endings when it is saved.
  const toFileEndings = (text) =>
    before.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
  const oldText = toFileEndings(toolInput.old_string);
  const newText = toFileEndings(toolInput.new_string);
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
