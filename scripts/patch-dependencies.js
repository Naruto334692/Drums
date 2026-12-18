'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const svgPackagePath = path.join(root, 'node_modules', 'react-native-svg', 'package.json');
const svgCssPath = path.join(root, 'node_modules', 'react-native-svg', 'src', 'css', 'css.tsx');

function fail(message) {
  console.error('[dependency-patch] ' + message);
  process.exitCode = 1;
}

if (!fs.existsSync(svgPackagePath) || !fs.existsSync(svgCssPath)) {
  fail('react-native-svg source files were not found; refusing to continue with an unpatched css-select adapter.');
} else {
  const svgPackage = JSON.parse(fs.readFileSync(svgPackagePath, 'utf8'));
  if (!/^15[.]16[.]/.test(svgPackage.version)) {
    fail('Unexpected react-native-svg version ' + svgPackage.version + '; review the adapter patch before continuing.');
  } else {
    let source = fs.readFileSync(svgCssPath, 'utf8');

    const oldParent = 'function getParent(node: XmlAST | string): XmlAST {\n  return ((typeof node === \'object\' && node.parent) || null) as XmlAST;\n}';
    const newParent = 'function getParent(node: XmlAST | string): XmlAST | null {\n  return (typeof node === \'object\' && node.parent) || null;\n}';

    const oldAttribute = 'function getAttributeValue(elem: XmlAST, name: string): string {\n  return (elem.props[name] || null) as string;\n}';
    const newAttribute = 'function getAttributeValue(elem: XmlAST, name: string): string | undefined {\n  return elem.props[name] as string | undefined;\n}';

    const oldAdapter = '  adapter: {\n    removeSubsets,\n    existsOne,\n    getSiblings,\n    hasAttrib,\n    findOne,\n    findAll,\n    isTag,\n    getParent,\n    getChildren,\n    getName,\n    getText,\n    getAttributeValue,\n  },';
    const newAdapter = '  adapter: {\n    isTag,\n    removeSubsets,\n    getSiblings,\n    hasAttrib,\n    getParent,\n    getChildren,\n    getName,\n    getText,\n    getAttributeValue,\n  },';

    let changed = false;
    for (const [before, after, label] of [
      [oldParent, newParent, 'parent return type'],
      [oldAttribute, newAttribute, 'attribute return type'],
      [oldAdapter, newAdapter, 'css-select adapter'],
    ]) {
      if (source.includes(before)) {
        source = source.replace(before, after);
        changed = true;
      } else if (!source.includes(after)) {
        fail('Could not apply ' + label + '; the upstream file changed. No guessed patch was applied.');
        break;
      }
    }

    if (!process.exitCode) {
      if (!source.includes(newAdapter) || !source.includes(newAttribute)) {
        fail('The final SVG adapter does not match the css-select 7 contract.');
      } else if (changed) {
        fs.writeFileSync(svgCssPath, source);
        console.log('[dependency-patch] Updated react-native-svg adapter for css-select 7.');
      } else {
        console.log('[dependency-patch] SVG adapter already matches css-select 7.');
      }
    }
  }
}

if (process.exitCode) {
  process.exit(process.exitCode);
}
