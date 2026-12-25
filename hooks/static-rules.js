import { dynamic, parseMarkup } from './parse-markup.js';

// Every rule reports only what is certain from this file. Anything that could be
// completed elsewhere, such as spread props or a custom component, is left alone.

const inputsWithoutLabel = ['hidden', 'submit', 'button', 'reset', 'image'];
const interactiveTags = [
  'a', 'area', 'audio', 'button', 'details', 'dialog', 'embed', 'iframe', 'input', 'label', 'object',
  'option', 'select', 'summary', 'textarea', 'video',
];

// Containers that can't sit inside a <label>, unlike a <div> that another file may wrap in one.
const outsideLabelTags = [
  'article', 'aside', 'body', 'dialog', 'fieldset', 'footer', 'form', 'header', 'main', 'nav',
  'ol', 'section', 'table', 'ul',
];

const isDynamic = (value) => value === dynamic;
const isFilled = (value) => isDynamic(value) || (typeof value === 'string' && value.trim() !== '');
const hasFilled = (element, ...names) =>
  names.some((name) => isFilled(element.attributes.get(name)));

function hasAncestor(element, matches) {
  for (let current = element.parent; current; current = current.parent) {
    if (matches(current)) return true;
  }
  return false;
}

const hidesItself = ({ attributes, isStyledHidden }) =>
  isStyledHidden ||
  attributes.has('hidden') ||
  ['true', dynamic].includes(attributes.get('aria-hidden'));
const isHidden = (element) => hidesItself(element) || hasAncestor(element, hidesItself);
const isInComponent = (element) => hasAncestor(element, ({ tag }) => tag === null);

// True when the content has, or could have, text for assistive technology.
function mayHaveName(element) {
  if (element.tag === null || element.openEnded || element.hasDynamicContent) return true;
  if (hidesItself(element)) return false;
  if (hasFilled(element, 'aria-label', 'aria-labelledby', 'title')) return true;
  if (element.tag === 'img') return hasFilled(element, 'alt');
  return element.hasText || element.children.some(mayHaveName);
}

function isLabelled(element, { isFullDocument, labelTargets }) {
  const wrapper = hasAncestor(element, (ancestor) => ancestor.tag === 'label' && mayHaveName(ancestor));
  if (wrapper) return true;
  if (!element.attributes.has('id')) return false;
  const id = element.attributes.get('id');
  return !isFullDocument || isDynamic(id) || labelTargets.has(id) || labelTargets.has(dynamic);
}

function imageHasNoAlt(element) {
  return (
    element.tag === 'img' &&
    !element.attributes.has('alt') &&
    !element.attributes.has('role') &&
    !hasFilled(element, 'aria-label', 'aria-labelledby', 'title') &&
    !isHidden(element)
  );
}

// A file input is often hidden by its class, or opened from a button through a ref.
const isStyledFilePicker = ({ attributes }) =>
  attributes.get('type') === 'file' &&
  ['class', 'classname', 'ref', 'style'].some((name) => attributes.has(name));

function fieldHasNoName(element, context) {
  const type = element.attributes.get('type');
  const isField =
    ['select', 'textarea'].includes(element.tag) ||
    (element.tag === 'input' &&
      !isDynamic(type) &&
      !inputsWithoutLabel.includes(type?.toLowerCase()));
  return (
    isField &&
    !isStyledFilePicker(element) &&
    hasAncestor(element, ({ tag }) => outsideLabelTags.includes(tag)) &&
    !isInComponent(element) &&
    !hasFilled(element, 'aria-label', 'aria-labelledby', 'title', 'placeholder') &&
    !isLabelled(element, context) &&
    !isHidden(element)
  );
}

function controlHasNoName(element, context) {
  const isLink = element.tag === 'a' && element.attributes.has('href');
  return (
    (isLink || element.tag === 'button') &&
    !mayHaveName(element) &&
    (isLink || !isLabelled(element, context)) &&
    !isHidden(element)
  );
}

const containsControl = (element) =>
  element.children.some(
    (child) =>
      child.tag === null || interactiveTags.includes(child.tag) || containsControl(child),
  );

function clickNeedsMouse(element) {
  const { tag, attributes, parent } = element;
  const isPlainAnchor = tag === 'a' && !attributes.has('href');
  return (
    attributes.has('onclick') &&
    !element.ignoresClick &&
    // A component can pass a role and key handling to the element directly inside it.
    parent?.tag !== null &&
    (isPlainAnchor || !interactiveTags.includes(tag)) &&
    !['role', 'onkeydown', 'onkeyup', 'onkeypress', 'contenteditable'].some((name) =>
      attributes.has(name),
    ) &&
    !containsControl(element) &&
    !isHidden(element)
  );
}

const hasPositiveTabindex = ({ attributes }) => {
  const value = attributes.get('tabindex');
  return typeof value === 'string' && Number(value) > 0;
};

const rules = [
  {
    rule: 'image-alt',
    wcag: ['1.1.1'],
    message: 'Image has no text alternative. Add alt="…", or alt="" if it is decoration.',
    fails: imageHasNoAlt,
  },
  {
    rule: 'field-name',
    wcag: ['4.1.2'],
    message: 'Form field has no name. Add a <label> tied to it, or aria-label.',
    fails: fieldHasNoName,
  },
  {
    rule: 'control-name',
    wcag: ['4.1.2'],
    message: 'Button or link has no name. Add text inside it, or aria-label.',
    fails: controlHasNoName,
  },
  {
    rule: 'click-keyboard',
    wcag: ['2.1.1'],
    message: 'Click handler works only with a mouse. Use a <button>, or add a role, tabindex="0" and key handling.',
    fails: clickNeedsMouse,
  },
  {
    rule: 'positive-tabindex',
    wcag: ['2.4.3'],
    message: 'Positive tabindex breaks the focus order. Use 0, or remove it.',
    fails: hasPositiveTabindex,
  },
];

export function check(source, extension) {
  const markup = parseMarkup(source, extension);
  if (markup === null) {
    return null;
  }
  const { elements, isFullDocument } = markup;
  const labels = elements.filter(({ tag }) => tag === 'label');
  const context = {
    isFullDocument,
    labelTargets: new Set(labels.map(({ attributes }) => attributes.get('for'))),
  };
  return elements
    .filter(({ tag, openEnded }) => tag !== null && !openEnded)
    .flatMap((element) =>
      rules
        .filter(({ fails }) => fails(element, context))
        .map(({ rule, message, wcag }) => ({
          rule,
          line: element.line,
          snippet: element.snippet,
          message,
          wcag,
        })),
    );
}

export function newViolations(before, after) {
  return rules.flatMap(({ rule }) => {
    const known = before.filter((violation) => violation.rule === rule);
    const current = after.filter((violation) => violation.rule === rule);
    if (current.length <= known.length) {
      return [];
    }
    const snippets = known.map((violation) => violation.snippet);
    return current.filter(({ snippet }) => {
      const index = snippets.indexOf(snippet);
      if (index === -1) return true;
      snippets.splice(index, 1);
      return false;
    });
  });
}
