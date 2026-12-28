import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdit } from '../hooks/apply-edit.js';

const edit = (oldString, newString, text, replaceAll = false) =>
  applyEdit(
    'Edit',
    { old_string: oldString, new_string: newString, replace_all: replaceAll },
    text,
  );

test('replacement text containing $& and $1 is inserted literally', () => {
  assert.equal(edit('b', '$& $1 $$', 'a b c').after, 'a $& $1 $$ c');
  assert.equal(edit('b', '$&', 'b b', true).after, '$& $&');
});

test('an edit matches whatever line endings the file has', () => {
  const expected = { before: 'zero\none\ntwo\n', after: 'zero\none\n2\n' };
  assert.deepEqual(edit('one\ntwo', 'one\n2', 'zero\r\none\r\ntwo\r\n'), expected);
  assert.deepEqual(edit('one\ntwo', 'one\n2', 'zero\r\none\ntwo\n'), expected);
  assert.deepEqual(edit('one\r\ntwo', 'one\r\n2', 'zero\none\ntwo\n'), expected);
});

test('replace_all changes every match', () => {
  assert.equal(edit('a', 'x', 'a b a', true).after, 'x b x');
});

test('old text not found, or found twice without replace_all, returns null', () => {
  assert.equal(edit('missing', 'x', 'a b'), null);
  assert.equal(edit('a', 'x', 'a b a'), null);
  assert.equal(edit('a', 'x', null), null);
});

test('new file has empty before', () => {
  assert.deepEqual(applyEdit('Write', { content: 'new' }, null), { before: '', after: 'new' });
  assert.deepEqual(edit('', 'new', null), { before: '', after: 'new' });
});

test('Write replaces the whole file', () => {
  assert.deepEqual(applyEdit('Write', { content: 'new' }, 'old'), { before: 'old', after: 'new' });
});

test('other tools return null', () => {
  assert.equal(applyEdit('Bash', { command: 'ls' }, 'old'), null);
});
