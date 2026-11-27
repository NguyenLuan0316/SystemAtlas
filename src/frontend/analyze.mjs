import ts from 'typescript';
import { HtmlParser, parseTemplate } from '@angular/compiler';
import { readFileSync } from 'node:fs';
import { discoverNavigation } from './feature-navigation.mjs';

const files = JSON.parse(readFileSync(0, 'utf8'));
const options = { allowJs: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true };
const host = ts.createCompilerHost(options);
const paths = Object.keys(files).filter(path => /\.[jt]sx?$/.test(path) && !path.endsWith('.d.ts'));
const canonical = path => path.replaceAll('\\', '/').replace(/^\.\//, '');
const findFile = path => files[canonical(path)];
host.getCurrentDirectory = () => '';
host.fileExists = path => findFile(path) !== undefined;
host.readFile = findFile;
const directories = new Set(['', '.']);
for (const path of Object.keys(files)) {
  const parts = path.split('/');
  while (parts.length > 1) {
    parts.pop();
    directories.add(parts.join('/'));
  }
}
host.directoryExists = path => directories.has(canonical(path).replace(/\/$/, ''));
host.getSourceFile = (path, version) => findFile(path) === undefined ? undefined : ts.createSourceFile(path, findFile(path), version, true);
const program = ts.createProgram(paths, options, host);
const checker = program.getTypeChecker();
const output = { nodes: [], edges: [], features: [], http: [], issues: [] };
const declarations = new Map();
const featureActions = new Set();
const words = input => {
  const value = input.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/(?: Component| Page| Screen)$/, '').trim();
  return value.charAt(0).toUpperCase() + value.slice(1);
};
const visit = (node, callback) => {
  callback(node);
  ts.forEachChild(node, child => visit(child, callback));
};
const location = node => {
  const file = node.getSourceFile();
  return { file: canonical(file.fileName), line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, endLine: file.getLineAndCharacterOfPosition(node.getEnd()).line + 1 };
};
const nodeById = new Map();
const parents = new Map();
const aliases = symbol => symbol && (symbol.flags & ts.SymbolFlags.Alias) ? checker.getAliasedSymbol(symbol) : symbol;
const resolve = node => declarations.get(aliases(checker.getSymbolAtLocation(node)));
const add = node => {
  if (!nodeById.has(node.id)) {
    nodeById.set(node.id, node);
    output.nodes.push(node);
  }
};
const getDeclaration = node => {
  if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isMethodDeclaration(node)) && node.name && ts.isIdentifier(node.name)) return node.name;
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) return node.name;
  return undefined;
};
const hasJsx = node => {
  let found = false;
  visit(node, child => { if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) found = true; });
  return found;
};
const pendingActions = [];
const visibleActions = [];
const translations = new Map();
for (const [path, content] of Object.entries(files)) {
  if (!path.toLowerCase().endsWith('-vi.xml')) continue;
  function readEntries(entries) {
    for (const entry of entries) {
      if (entry.name === 'text') {
        const key = entry.attrs?.find(attr => attr.name === 'name')?.value;
        const value = entry.attrs?.find(attr => attr.name === 'value')?.value ?? entry.children?.map(child => child.value ?? '').join('').trim();
        if (key && value) translations.set(key, translations.has(key) && translations.get(key) !== value ? null : value);
      }
      readEntries(entry.children ?? []);
    }
  }
  readEntries(new HtmlParser().parse(content, path).rootNodes);
}
function humanLabel(label) {
  label = (translations.get(label) || label).trim().replace(/\s+/g, ' ');
  return label && label.length <= 100 && !/[a-z0-9][A-Z]|^[A-Za-z]+[_.][A-Za-z]/.test(label) ? label : '';
}
const sources = program.getSourceFiles().filter(source => !source.isDeclarationFile);
if (sources.length) add({ id: 'ts:root', label: 'TypeScript / JavaScript', kind: 'Module', parent: 'code:root' });
for (const file of sources) {
  const path = canonical(file.fileName);
  const fileId = 'ts:file:' + path;
  add({ id: fileId, label: path.split('/').at(-1), kind: 'File', parent: 'ts:root', evidence: { file: path, line: 1, endLine: 1 } });
  visit(file, node => {
    const name = getDeclaration(node);
    if (!name) return;
    let owner = node.parent;
    while (owner && !parents.has(owner)) owner = owner.parent;
    const parent = parents.get(owner) ?? fileId;
    const declaration = aliases(checker.getSymbolAtLocation(name));
    if (!declaration || declarations.has(declaration)) return;
    const kind = ts.isClassDeclaration(node) ? 'Class' : ts.isInterfaceDeclaration(node) ? 'Interface' : 'Method';
    const signature = 'parameters' in node ? node.parameters.map(parameter => parameter.type?.getText() ?? '?').join(',') : '';
    const id = parent + '/' + name.text + (kind === 'Method' ? '(' + signature + ')' : '');
    parents.set(node, id);
    declarations.set(declaration, id);
    add({ id, label: kind === 'Method' ? name.text + '()' : name.text, kind, parent, evidence: location(node), detail: name.text,
      fingerprint: kind === 'Class' ? node.name.getText() : node.getText() });
    const decorator = ts.canHaveDecorators(node) ? ts.getDecorators(node)?.find(item => ts.isCallExpression(item.expression) && item.expression.expression.getText() === 'Component') : undefined;
    if (decorator || (kind === 'Method' && /^[A-Z]/.test(name.text) && hasJsx(node))) {
      const label = words(name.text);
      output.features.push({ symbol: id, group: label, label, kind: 'Screen' });
    }
    if (decorator) {
      inspectAngular(node, decorator.expression.arguments[0], file, id);
      discoverConfiguredActions(node, id);
    }
  });
}

function inspectAngular(component, metadata, file, screenId) {
  if (!metadata || !ts.isObjectLiteralExpression(metadata)) return;
  const methods = new Map(component.members.filter(ts.isMethodDeclaration).map(method => [method.name.getText(), method]));
  const inline = literalProperty(metadata, 'template');
  const url = literalProperty(metadata, 'templateUrl');
  const fileParts = canonical(file.fileName).split('/').slice(0, -1);
  for (const part of (url ?? '').split('/')) {
    if (part === '..') fileParts.pop();
    else if (part && part !== '.') fileParts.push(part);
  }
  const templateFile = fileParts.join('/');
  const template = inline ?? files[templateFile];
  if (!template) return;
  const parsed = parseTemplate(template, url && !inline ? templateFile : file.fileName);
  for (const error of parsed.errors ?? []) output.issues.push('Angular template: ' + String(error));
  function visitTemplate(nodes) {
    for (const item of nodes) {
      for (const event of item.outputs ?? []) {
        const ast = event.handler.ast;
        const name = ast?.receiver?.name;
        const method = methods.get(name);
        const label = /^(?:click|submit|ngSubmit|onClick)$/.test(event.name) ? controlLabel(item) : '';
        if (!method && !label) continue;
        // Resolve after the first traversal has indexed the component's methods.
        pendingActions.push(() => {
          const target = method && resolve(method.name);
          const evidence = inline ? location(component) : { file: templateFile, line: event.sourceSpan.start.line + 1, endLine: event.sourceSpan.end.line + 1 };
          if (target) addAction(screenId, target, words(name), evidence);
          if (label) visibleActions.push({ screen: screenId, label, evidence, symbol: target });
        });
      }
      visitTemplate(item.children ?? []);
    }
  }
  visitTemplate(parsed.nodes);
}
function controlLabel(item) {
  function text(ast) {
    if (!ast) return '';
    if (typeof ast.value === 'string') return ast.value;
    if (['l', 'translate', 'instant'].includes(ast.receiver?.name)) return text(ast.args?.[0]);
    if (ast.expressions?.length === 1) return text(ast.expressions[0]);
    return '';
  }
  const ownLabel = (item.attributes ?? []).find(attribute => ['aria-label', 'title', 'label'].includes(attribute.name))?.value;
  const boundLabel = (item.inputs ?? []).filter(input => ['title', 'label', 'aria-label'].includes(input.name))
    .map(input => text(input.value.ast)).find(Boolean);
  const content = (item.children ?? []).map(child => typeof child.value === 'string' ? child.value : text(child.value?.ast)).join(' ');
  return humanLabel(ownLabel || boundLabel || content);
}
function discoverConfiguredActions(component, screen) {
  visit(component, node => {
    if (!ts.isObjectLiteralExpression(node)) return;
    const click = node.properties.find(item => ts.isPropertyAssignment(item) && ['onClick', 'command'].includes(item.name.getText()));
    let label = node.properties.find(item => ts.isPropertyAssignment(item) && item.name.getText() === 'label')?.initializer;
    if (!click || !label) return;
    if (ts.isCallExpression(label) && /(?:^|\.)(?:l|translate|instant)$/.test(label.expression.getText())) label = label.arguments[0];
    if (!label || !ts.isStringLiteralLike(label)) return;
    const text = humanLabel(label.text);
    if (!text) return;
    pendingActions.push(() => {
      let symbol = resolve(click.initializer);
      visit(click.initializer, child => { if (!symbol && ts.isCallExpression(child)) symbol = resolve(child.expression); });
      visibleActions.push({ screen, label: text, evidence: location(node), symbol });
    });
  });
}
function literalProperty(object, name) {
  const property = object.properties.find(item => ts.isPropertyAssignment(item) && item.name.getText().replace(/['"]/g, '') === name);
  return property && ts.isStringLiteralLike(property.initializer) ? property.initializer.text : undefined;
}
function addAction(screen, target, label, evidence) {
  const key = screen + '|' + target;
  if (featureActions.has(key)) return;
  featureActions.add(key);
  const group = output.features.find(feature => feature.symbol === screen)?.group;
  if (!group) return;
  const action = 'action:' + key;
  add({ id: action, label, kind: 'Action', parent: screen, evidence });
  output.edges.push({ source: action, target, kind: 'Calls', evidence });
  output.features.push({ symbol: action, parentSymbol: screen, group, label, kind: 'Feature' });
}

for (const action of pendingActions) action();
for (const file of sources) {
  let unresolved = 0;
  visit(file, node => {
    if (ts.isObjectLiteralExpression(node)) {
      const path = literalProperty(node, 'path');
      const component = node.properties.find(item => ts.isPropertyAssignment(item) && item.name.getText() === 'component');
      const target = component && resolve(component.initializer);
      if (path !== undefined && target) {
        const id = 'ts:route:' + canonical(file.fileName) + ':' + path + ':' + target;
        add({ id, label: '/' + path.replace(/^\//, ''), kind: 'Route', parent: 'ts:file:' + canonical(file.fileName), evidence: location(node) });
        output.edges.push({ source: id, target, kind: 'Routes to', evidence: location(node) });
      }
    }
    let owner = node.parent;
    while (owner && !parents.has(owner)) owner = owner.parent;
    const source = parents.get(owner);
    if (!source) return;
    if (ts.isJsxAttribute(node) && /^on[A-Z]/.test(node.name.getText()) && node.initializer && ts.isJsxExpression(node.initializer)) {
      const expression = node.initializer.expression;
      const screen = output.features.find(feature => feature.symbol === source && feature.kind === 'Screen');
      if (expression && screen) {
        let target = resolve(expression);
        if (!target) visit(expression, child => { if (!target && ts.isCallExpression(child)) target = resolve(child.expression); });
        if (target) addAction(source, target, words(nodeById.get(target).label.replace(/\(\)$/, '')), location(node));
        else {
          const opening = node.parent.parent;
          const text = ts.isJsxOpeningElement(opening) && ts.isJsxElement(opening.parent) ? opening.parent.children.filter(ts.isJsxText).map(child => child.getText().trim()).join(' ').trim() : '';
          if (text) addAction(source, source, text, location(node));
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const target = resolve(node.expression);
      if (target && target !== source) output.edges.push({ source, target, kind: 'Calls', evidence: location(node) });
      if (!target && !checker.getResolvedSignature(node)?.declaration) unresolved++;
      const name = node.expression.getText();
      const first = node.arguments[0];
      if (first && ts.isStringLiteralLike(first)) {
        const known = name === 'fetch' || /^(?:this\.http|http|axios)\.(get|post|put|patch|delete)$/i.test(name);
        if (known) {
          const path = first.text;
          const method = name === 'fetch' ? (node.arguments[1] && ts.isObjectLiteralExpression(node.arguments[1]) ? literalProperty(node.arguments[1], 'method') : undefined) ?? 'GET' : name.split('.').at(-1);
          output.http.push({ symbol: source, method: method.toUpperCase(), path, isEndpoint: false, evidence: location(node) });
        }
      }
    }
    if (ts.isIdentifier(node)) {
      const target = resolve(node);
      if (target && target !== source && getDeclaration(node.parent) !== node) output.edges.push({ source, target, kind: 'References', evidence: location(node) });
    }
  });
  if (unresolved) output.issues.push(canonical(file.fileName) + ': ' + unresolved + ' call(s) could not be resolved with local source.');
}
output.navigation = discoverNavigation({ sources, checker, visit, location, resolve, actions: visibleActions });
process.stdout.write(JSON.stringify(output, (key, value) => key === 'fingerprint' && value ? hash(value) : value));
function hash(value) { return createHash('sha256').update(value).digest('hex'); }
import { createHash } from 'node:crypto';


