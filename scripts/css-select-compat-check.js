'use strict';

const assert = require('node:assert/strict');

async function main() {
  const module = await import('css-select');
  const cssSelect = module.default;
  assert.equal(typeof cssSelect, 'function', 'css-select default export must be callable');

  const document = { tag: 'svg', props: {}, children: [], parent: null };
  const style = { tag: 'style', props: { id: 'lesson-style' }, children: [], parent: document };
  const rect = { tag: 'rect', props: { fill: 'lime', stroke: 'black' }, children: [], parent: document };
  document.children.push(style, rect);

  const adapter = {
    isTag: (node) => typeof node === 'object' && node !== null,
    getAttributeValue: (element, name) => element.props[name],
    getChildren: (node) => (typeof node === 'object' && node !== null ? node.children : []),
    getName: (element) => element.tag,
    getParent: (node) => (typeof node === 'object' && node !== null ? node.parent : null),
    getSiblings: (node) => (node.parent ? node.parent.children : []),
    getText: () => '',
    hasAttrib: (element, name) => Object.prototype.hasOwnProperty.call(element.props, name),
    removeSubsets: (nodes) => [...new Set(nodes)],
  };

  const options = { xmlMode: true, adapter };
  assert.deepEqual(cssSelect('style', document, options), [style]);
  assert.deepEqual(cssSelect('[fill="lime"]', document, options), [rect]);
  assert.deepEqual(cssSelect('*[stroke]', document, options), [rect]);

  console.log('css-select 7 compatibility checks passed (XML adapter, tag, and attribute selectors).');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
