import { parse as parseScript } from '@babel/parser';
import { parse as parseDocument, parseFragment } from 'parse5';

// Stands for a value that only exists when the code runs.
export const dynamic = Symbol('dynamic');

const templateSyntax = /\{\{|\{%|<%|\$\{/;
const frameworkAttribute = /^(?:v|x|ng)-|[^\w:.-]|^[:.]/;
const hiddenStyle = /display\s*:\s*none|visibility\s*:\s*hidden/i;
const hiddenClasses = ['hidden', 'invisible', 'd-none'];
const snippetLength = 200;

// Web components and slots show content that is not known here, like any other component.
const toKnownTag = (tag) => (tag.includes('-') || tag === 'slot' ? null : tag.toLowerCase());

const hasHiddenClass = (value) =>
  typeof value === 'string' && value.split(/\s+/).some((name) => hiddenClasses.includes(name));

const toSnippet = (text) => text.replace(/\s+/g, ' ').trim().slice(0, snippetLength);

function createElement(details) {
  return {
    // null for a component whose output is not known here
    tag: null,
    attributes: new Map(),
    // true when attributes can arrive from somewhere else, such as spread props
    openEnded: false,
    children: [],
    hasText: false,
    hasDynamicContent: false,
    ignoresClick: false,
    isStyledHidden: false,
    parent: null,
    ...details,
  };
}

function parseHtml(source) {
  const isFullDocument = /<!doctype|<html[\s>]/i.test(source);
  const options = { sourceCodeLocationInfo: true };
  const root = isFullDocument ? parseDocument(source, options) : parseFragment(source, options);
  const elements = [];

  function visit(node, parent) {
    if (node.nodeName === '#text') {
      if (parent && node.value.trim()) parent.hasText = true;
      return;
    }
    let owner = parent;
    if (node.tagName) {
      // Elements the parser adds, such as a missing <tbody>, have no place in the source.
      const location = node.sourceCodeLocation?.startTag ?? node.sourceCodeLocation;
      owner = createElement({
        tag: toKnownTag(node.tagName),
        attributes: new Map(
          node.attrs.map(({ name, value }) => [
            name.toLowerCase(),
            templateSyntax.test(value) ? dynamic : value,
          ]),
        ),
        openEnded: node.attrs.some(({ name }) => frameworkAttribute.test(name)),
        parent,
        line: location?.startLine ?? 1,
        snippet: location
          ? toSnippet(source.slice(location.startOffset, location.endOffset))
          : `<${node.tagName}>`,
      });
      const style = owner.attributes.get('style');
      owner.ignoresClick = isHarmlessCode(owner.attributes.get('onclick'));
      owner.isStyledHidden =
        style === dynamic ||
        hiddenStyle.test(style ?? '') ||
        hasHiddenClass(owner.attributes.get('class'));
      parent?.children.push(owner);
      elements.push(owner);
    }
    for (const child of (node.content ?? node).childNodes ?? []) {
      visit(child, owner);
    }
  }

  visit(root, null);
  return { elements, isFullDocument };
}

const isHarmlessCode = (code) =>
  typeof code === 'string' &&
  /^\s*(?:event\.(?:stopPropagation|preventDefault)\(\)\s*;?\s*)+$/.test(code);

// Matches handlers such as (event) => event.stopPropagation(), which give the user nothing to do.
function isHarmlessHandler(node) {
  if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(node?.type)) {
    return false;
  }
  const calls =
    node.body.type === 'BlockStatement'
      ? node.body.body.map((statement) => statement.expression)
      : [node.body];
  return calls.every(
    (call) =>
      call?.type === 'CallExpression' &&
      ['stopPropagation', 'preventDefault'].includes(call.callee.property?.name),
  );
}

// Matches style={{ display: 'none' }}, and a display that is only known when the code runs.
function isHiddenStyle(attribute) {
  const properties = attribute?.value?.expression?.properties ?? [];
  return properties.some(
    ({ key, value }) =>
      ['display', 'visibility'].includes(key?.name) &&
      (value.type !== 'StringLiteral' || ['none', 'hidden'].includes(value.value)),
  );
}

function readJsxValue(value) {
  // React renders <img aria-hidden> as aria-hidden="true".
  if (value === null) return 'true';
  const node = value.type === 'JSXExpressionContainer' ? value.expression : value;
  if (node.type === 'StringLiteral' || node.type === 'NumericLiteral') {
    return String(node.value);
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return dynamic;
}

const toAttributeName = (name) =>
  (name.type === 'JSXNamespacedName' ? `${name.namespace.name}:${name.name.name}` : name.name)
    .toLowerCase()
    .replace(/^htmlfor$/, 'for');

function parseJsx(source, extension) {
  const ast = parseScript(source, {
    sourceType: 'unambiguous',
    plugins: ['jsx', extension === '.tsx' ? 'typescript' : 'flow'],
  });
  const elements = [];

  function visitElement(node, parent) {
    const { name, attributes } = node.openingElement;
    const isNative = name.type === 'JSXIdentifier' && /^[a-z]/.test(name.name);
    const named = attributes.filter((attribute) => attribute.type === 'JSXAttribute');
    const element = createElement({
      tag: isNative ? toKnownTag(name.name) : null,
      attributes: new Map(
        named.map((attribute) => [toAttributeName(attribute.name), readJsxValue(attribute.value)]),
      ),
      openEnded: named.length < attributes.length,
      parent,
      line: node.openingElement.loc.start.line,
      snippet: toSnippet(source.slice(node.openingElement.start, node.openingElement.end)),
    });
    const find = (wanted) =>
      named.find((attribute) => toAttributeName(attribute.name) === wanted);
    element.ignoresClick = isHarmlessHandler(find('onclick')?.value?.expression);
    element.isStyledHidden =
      isHiddenStyle(find('style')) || hasHiddenClass(element.attributes.get('classname'));
    element.hasDynamicContent =
      element.attributes.has('dangerouslysetinnerhtml') || element.attributes.has('children');
    elements.push(element);

    for (const attribute of attributes) {
      // The component that receives an element can add attributes and content to it.
      visit(attribute, element, (passed) => {
        passed.openEnded = true;
      });
    }
    visitChildren(node.children, element);
    return element;
  }

  function visitChildren(children, parent) {
    for (const child of children) {
      if (child.type === 'JSXText') {
        if (parent && child.value.trim()) parent.hasText = true;
      } else if (child.type === 'JSXFragment') {
        visitChildren(child.children, parent);
      } else if (child.type === 'JSXElement') {
        const element = visitElement(child, parent);
        parent?.children.push(element);
      } else if (child.expression?.type !== 'JSXEmptyExpression') {
        if (parent) parent.hasDynamicContent = true;
        visit(child, parent, (element) => parent?.children.push(element));
      }
    }
  }

  // Finds the elements inside any other code.
  function visit(node, parent, onElement = () => {}) {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, parent, onElement);
    } else if (node?.type === 'JSXElement') {
      onElement(visitElement(node, parent));
    } else if (node?.type === 'JSXFragment') {
      visitChildren(node.children, parent);
    } else if (typeof node?.type === 'string') {
      for (const [key, value] of Object.entries(node)) {
        if (value && typeof value === 'object' && !['loc', 'extra'].includes(key)) {
          visit(value, parent, onElement);
        }
      }
    }
  }

  visit(ast.program, null);
  return { elements, isFullDocument: false };
}

// Returns null when the source cannot be parsed.
export function parseMarkup(source, extension) {
  if (extension === '.html') {
    return parseHtml(source);
  }
  try {
    return parseJsx(source, extension);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}
