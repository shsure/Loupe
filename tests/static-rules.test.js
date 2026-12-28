import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, newViolations } from '../hooks/static-rules.js';

const rulesIn = (source, extension = '.jsx') =>
  check(source, extension).map((violation) => violation.rule);
const jsx = (markup) => `export const View = (props) => (<main>${markup}</main>);`;
const page = (body) => `<!doctype html><html lang="en"><title>t</title><body>${body}</body></html>`;

const samples = {
  'image-alt': {
    fail: ['<img src="a.png" />'],
    pass: [
      '<img src="a.png" alt="A cat" />',
      '<img src="a.png" role="presentation" />',
      '<img src="a.png" aria-label="A cat" />',
      '<div aria-hidden="true"><img src="a.png" /></div>',
    ],
  },
  'field-name': {
    fail: ['<input type="text" />', '<select></select>', '<label><input /></label>'],
    pass: [
      '<label>Email <input type="email" /></label>',
      '<input aria-label="Email" />',
      '<input placeholder="Email" />',
      '<input type="hidden" />',
      '<input type="submit" />',
    ],
  },
  'control-name': {
    fail: [
      '<button></button>',
      '<button><svg></svg></button>',
      '<a href="/"><img src="logo.png" alt="" /></a>',
      '<button><span aria-hidden="true">x</span></button>',
    ],
    pass: [
      '<button>Save</button>',
      '<button aria-label="Close"><svg></svg></button>',
      '<a href="/"><img src="logo.png" alt="Home" /></a>',
      '<button><svg><title>Close</title></svg></button>',
      '<a id="top"></a>',
    ],
  },
};

for (const [rule, { fail, pass }] of Object.entries(samples)) {
  test(`${rule}: failing and passing samples, in JSX and HTML`, () => {
    for (const markup of fail) {
      assert.ok(rulesIn(jsx(markup)).includes(rule), `JSX should fail: ${markup}`);
      assert.ok(rulesIn(page(markup), '.html').includes(rule), `HTML should fail: ${markup}`);
    }
    for (const markup of pass) {
      assert.ok(!rulesIn(jsx(markup)).includes(rule), `JSX should pass: ${markup}`);
      assert.ok(!rulesIn(page(markup), '.html').includes(rule), `HTML should pass: ${markup}`);
    }
  });
}

test('click-keyboard: failing and passing samples', () => {
  const fail = [
    '<div onClick={open}>Open</div>',
    '<li onClick={() => select(id)}>{name}</li>',
    '<a onClick={open}>Open</a>',
  ];
  const pass = [
    '<button onClick={open}>Open</button>',
    '<div role="button" tabIndex={0} onClick={open}>Open</div>',
    '<div onClick={open} onKeyDown={open}>Open</div>',
    '<div onClick={(event) => event.stopPropagation()}>Text</div>',
    '<li onClick={open}><a href="/x">Open</a></li>',
    '<label onClick={open}>Name</label>',
  ];
  for (const markup of fail) assert.deepEqual(rulesIn(jsx(markup)), ['click-keyboard'], markup);
  for (const markup of pass) assert.deepEqual(rulesIn(jsx(markup)), [], markup);
  assert.deepEqual(rulesIn(page('<div onclick="go()">Go</div>'), '.html'), ['click-keyboard']);
  assert.deepEqual(rulesIn(page('<button onclick="go()">Go</button>'), '.html'), []);
});

test('positive-tabindex: failing and passing samples', () => {
  assert.deepEqual(rulesIn(jsx('<button tabIndex={3}>Go</button>')), ['positive-tabindex']);
  assert.deepEqual(rulesIn(jsx('<button tabIndex="1">Go</button>')), ['positive-tabindex']);
  assert.deepEqual(rulesIn(page('<div tabindex="2">x</div>'), '.html'), ['positive-tabindex']);
  for (const value of ['{0}', '{-1}', '{order}', '"0"']) {
    assert.deepEqual(rulesIn(jsx(`<button tabIndex=${value}>Go</button>`)), [], value);
  }
});

test('spread props, custom components and expression children are never flagged', () => {
  const uncertain = [
    '<img {...props} />',
    '<input {...props} />',
    '<button {...props} />',
    '<div onClick={open} {...props}>x</div>',
    '<button tabIndex={2} {...props}>x</button>',
    '<Image src="a.png" />',
    '<Button onClick={open} tabIndex={4} />',
    '<button><Icon /></button>',
    '<button>{label}</button>',
    '<button dangerouslySetInnerHTML={{ __html: label }} />',
    '<Field label="Email"><input /></Field>',
    '<label>{text}<input /></label>',
    '<input type={type} />',
    '<img src="a.png" alt={alt} />',
    '<motion.img src="a.png" />',
    '<div onClick={open}><Link to="/x" /></div>',
  ];
  for (const markup of uncertain) assert.deepEqual(rulesIn(jsx(markup)), [], markup);
});

test('a field returned on its own is not flagged, because a label can wrap the component', () => {
  assert.deepEqual(rulesIn('export const Field = () => <input type="text" />;'), []);
});

test('template syntax in HTML attributes is not flagged', () => {
  for (const markup of [
    '<img {{attributes}}>',
    '<img [alt]="name" src="a.png">',
    '<img :alt="name" src="a.png">',
    '<button>{{ label }}</button>',
  ]) {
    assert.deepEqual(rulesIn(page(markup), '.html'), [], markup);
  }
});

test('empty alt is valid', () => {
  assert.deepEqual(rulesIn(jsx('<img src="a.png" alt="" />')), []);
  assert.deepEqual(rulesIn(page('<img src="a.png" alt>'), '.html'), []);
});

test('a JSX field with an id is not flagged, because its label can be in another file', () => {
  assert.deepEqual(rulesIn(jsx('<input id="email" />')), []);
});

test('a field with an id and no label is flagged only in a full HTML document', () => {
  const field = '<form><input id="email"></form>';
  assert.deepEqual(rulesIn(page(field), '.html'), ['field-name']);
  assert.deepEqual(rulesIn(field, '.html'), []);
  assert.deepEqual(rulesIn(page(`<label for="email">Email</label>${field}`), '.html'), []);
});

test('TypeScript components are checked', () => {
  const source = 'export const V = ({ a }: { a: string }) => <p>{a as string}<img src="x" /></p>;';
  assert.deepEqual(rulesIn(source, '.tsx'), ['image-alt']);
});

test('broken syntax returns null', () => {
  assert.equal(check('const View = () => <div><img', '.jsx'), null);
});

test('a violation names the line, the element, the fix and the WCAG criteria', () => {
  const [violation] = check('const V = () => (\n  <p>\n    <img\n      src="a.png" />\n  </p>\n);', '.jsx');
  assert.equal(violation.line, 3);
  assert.equal(violation.snippet, '<img src="a.png" />');
  assert.deepEqual(violation.wcag, ['1.1.1']);
  assert.match(violation.message, /alt/);
});

test('newViolations reports a rule only when its count rises', () => {
  const violation = (snippet, rule = 'image-alt') => ({ rule, snippet });
  const [a, b] = [violation('<img a>'), violation('<img b>')];
  assert.deepEqual(newViolations([a], [a]), []);
  assert.deepEqual(newViolations([a], [b]), []);
  assert.deepEqual(newViolations([a], [a, b]), [b]);
  assert.deepEqual(newViolations([a], [a, a]), [a]);
  assert.deepEqual(newViolations([a], [a, violation('<input>', 'field-name')]).length, 1);
});

test('correct code that only looks wrong is not flagged', () => {
  const correct = [
    '<div><input type="file" className="hidden" ref={file} /><button>Upload</button></div>',
    '<div><input type="file" ref={file} /><button>Upload</button></div>',
    '<div><input name="x" style={{ display: "none" }} /></div>',
    '<Trans components={{ a: <a href="/terms" /> }} />',
    '<Button render={<a href="/x" />}>Go</Button>',
    '<sl-button onClick={save}>Save</sl-button>',
    '<button><my-icon label="Close"></my-icon></button>',
    '<button><slot></slot></button>',
    '<img aria-hidden src="a.png" />',
    '<dialog onClick={closeOnBackdrop}>Text</dialog>',
    '<Trigger asChild><div onClick={open}>Open</div></Trigger>',
  ];
  for (const markup of correct) assert.deepEqual(rulesIn(jsx(markup)), [], markup);

  const correctHtml = [
    '<form><mat-form-field><mat-label>Email</mat-label><input matInput></mat-form-field></form>',
    '<my-button onclick="save()">Save</my-button>',
    '<button><ng-content></ng-content></button>',
    '<form><input name="x" style="display: none"></form>',
  ];
  for (const markup of correctHtml) assert.deepEqual(rulesIn(page(markup), '.html'), [], markup);
});

test('a field in a component whose outer element could sit in a label is not flagged', () => {
  const field = (outer) => `const F = () => <${outer} className="wrap"><input name="email" /></${outer}>;`;
  assert.deepEqual(rulesIn(field('div')), []);
  assert.deepEqual(rulesIn(field('form')), ['field-name']);
});
