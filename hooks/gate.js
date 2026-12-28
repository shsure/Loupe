import { readFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { text } from 'node:stream/consumers';

const checkedExtensions = ['.html', '.jsx', '.tsx'];

async function readCurrent(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

const describe = (violations, file) =>
  violations
    .map(
      ({ rule, line, snippet, message, wcag }) =>
        `- ${file}, line ${line}: ${rule} (WCAG ${wcag.join(', ')}). ${message}\n  ${snippet}`,
    )
    .join('\n');

async function runGate() {
  const { tool_name: toolName, tool_input: toolInput, cwd } = JSON.parse(await text(process.stdin));
  const projectDir = process.env.CLAUDE_PROJECT_DIR ?? cwd;
  const path = resolve(projectDir, toolInput.file_path);
  const extension = extname(path).toLowerCase();
  if (!checkedExtensions.includes(extension)) {
    return null;
  }

  // Loaded here so that a missing package is reported like any other error.
  const { isExcepted, loadConfig } = await import('../scanner/config.js');
  const { gate, exceptions } = await loadConfig(projectDir);
  if (gate === 'off') {
    return null;
  }
  const { applyEdit } = await import('./apply-edit.js');
  const { check, newViolations } = await import('./static-rules.js');

  const edit = applyEdit(toolName, toolInput, await readCurrent(path));
  const file = relative(projectDir, path).split(sep).join('/');
  if (!edit) {
    const systemMessage = `Loupe could not match this edit to the file, so ${file} was not checked.`;
    return { systemMessage };
  }
  const before = check(edit.before, extension);
  const after = before && check(edit.after, extension);
  if (!after) {
    return null;
  }
  const violations = newViolations(before, after).filter(
    ({ rule }) => !isExcepted(rule, file, exceptions),
  );
  if (violations.length === 0) {
    return null;
  }

  const details = describe(violations, file);
  if (gate === 'block') {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `Loupe blocked this edit because it adds accessibility failures:\n${details}`,
      },
    };
  }
  const message = `Loupe: this edit adds accessibility failures:\n${details}`;
  return {
    systemMessage: message,
    hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: message },
  };
}

try {
  const output = await runGate();
  if (output) {
    process.stdout.write(JSON.stringify(output));
  }
} catch (error) {
  // The gate must never stop work because of its own problem.
  const message = `Loupe's edit gate did not run, and the edit was not checked: ${error.message}`;
  process.stdout.write(JSON.stringify({ systemMessage: message }));
}
