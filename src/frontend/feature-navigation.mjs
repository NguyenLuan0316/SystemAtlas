import ts from 'typescript';

const literal = node => node && ts.isStringLiteralLike(node) ? node.text.trim() : '';
const property = (node, name) => node?.properties?.find(item => ts.isPropertyAssignment(item) && (item.name.text ?? item.name.getText()) === name)?.initializer;
const pathKey = value => value.replace(/[?#].*$/, '').split('/').filter(Boolean).join('/');
const labelKey = value => value.normalize('NFC').toLowerCase().replace(/^\d+\.\s*/, '').replace(/\s+/g, ' ');
const directory = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));

export function discoverNavigation({ sources, checker, visit, location, resolve, actions }) {
  const menus = [];
  const routeLists = new Map();
  const links = [];
  const byFile = new Map(sources.map(file => [location(file).file, file]));
  const declaration = node => checker.getSymbolAtLocation(node)?.valueDeclaration;
  function array(node) {
    if (node && ts.isIdentifier(node)) node = declaration(node)?.initializer;
    while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))) node = node.expression;
    return node && ts.isArrayLiteralExpression(node) ? node.elements : [];
  }
  function menuEntry(node) {
    let constructor = node;
    let args = node.arguments;
    if (ts.isCallExpression(node)) {
      const wrapper = declaration(node.expression)?.initializer;
      if (!wrapper?.body || !ts.isNewExpression(wrapper.body)) return undefined;
      constructor = wrapper.body;
      const parameters = new Map(wrapper.parameters.map((p, i) => [p.name.getText(), args[i] ?? p.initializer]));
      args = constructor.arguments?.map(arg => ts.isIdentifier(arg) && parameters.has(arg.text) ? parameters.get(arg.text) : arg);
    }
    if (!ts.isNewExpression(constructor) || constructor.expression.getText().split('.').at(-1) !== 'AppMenuItem') return undefined;
    const label = literal(args?.[0]);
    if (!label) return undefined;
    return { label, route: literal(args?.[3]), evidence: location(node), children: array(args?.[5]).map(menuEntry).filter(Boolean) };
  }
  function modulePath(from, specifier) {
    if (!specifier) return undefined;
    let base;
    if (specifier.startsWith('.')) {
      const parts = directory(from).split('/').filter(Boolean);
      for (const part of specifier.split('/')) {
        if (part === '..') parts.pop();
        else if (part !== '.') parts.push(part);
      }
      base = parts.join('/');
    } else {
      const workspace = from.match(/^(.*?\/)?src\//)?.[0];
      if (!workspace) return undefined;
      base = workspace + specifier.replace(/^@(?=app\/|shared\/)/, '');
    }
    return [base + '.ts', base + '/index.ts'].find(path => byFile.has(path));
  }
  for (const [path, file] of byFile) {
    if (/\.(?:spec|test)\.[jt]sx?$/.test(path) || !/AppMenu|RouterModule|\b(?:route|routerLink)\s*:/.test(file.text)) continue;
    visit(file, node => {
      if (ts.isNewExpression(node) && node.expression.getText().split('.').at(-1) === 'AppMenu') {
        const entries = array(node.arguments?.[2]).map(menuEntry).filter(Boolean);
        if (entries.length) menus.push({ entries, evidence: location(node) });
      }
      if (ts.isCallExpression(node) && /^RouterModule\.for(?:Root|Child)$/.test(node.expression.getText())) {
        const entries = array(node.arguments[0]);
        if (entries.length) routeLists.set(path, [...(routeLists.get(path) ?? []), ...entries]);
      }
      if (ts.isObjectLiteralExpression(node) && ts.isArrayLiteralExpression(node.parent)) {
        const route = literal(property(node, 'route') ?? property(node, 'routerLink'));
        const label = literal(property(node, 'label') ?? property(node, 'name'));
        if (route.startsWith('/') && label) links.push({ route, label, evidence: location(node), children: [] });
      }
    });
  }
  if (!menus.length) return undefined;
  const depth = entries => entries.length ? 1 + Math.max(...entries.map(entry => depth(entry.children))) : 0;
  menus.sort((a, b) => depth(b.entries) - depth(a.entries));
  const primary = menus[0];
  const aliases = new Map();
  function collectAliases(entries) {
    for (const entry of entries) {
      if (entry.route.startsWith('/')) {
        const key = labelKey(entry.label);
        const paths = aliases.get(key) ?? new Set();
        paths.add(entry.route);
        aliases.set(key, paths);
      }
      collectAliases(entry.children);
    }
  }
  for (const menu of menus.slice(1)) collectAliases(menu.entries);

  const routes = new Map();
  const lazyTargets = new Map();
  const referenced = new Set();
  function routeImports(module) {
    if (routeLists.has(module)) return [module];
    return byFile.get(module)?.statements.filter(ts.isImportDeclaration)
      .map(imp => modulePath(module, literal(imp.moduleSpecifier))).filter(path => routeLists.has(path)) ?? [];
  }
  for (const [file, entries] of routeLists) {
    for (const entry of entries) visit(entry, node => {
      const load = ts.isObjectLiteralExpression(node) && property(node, 'loadChildren');
      if (!load) return;
      const targets = new Set();
      visit(load, call => {
        if (ts.isCallExpression(call) && call.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const module = modulePath(file, literal(call.arguments[0]));
          for (const target of routeImports(module)) {
            targets.add(target);
            referenced.add(target);
          }
        }
      });
      lazyTargets.set(node, targets);
    });
  }
  const visited = new Set();
  function walkFile(file, prefix, ancestry) {
    const key = file + '|' + prefix;
    if (visited.has(key) || ancestry.has(file)) return;
    visited.add(key);
    walkRoutes(routeLists.get(file), prefix, new Set([...ancestry, file]));
  }
  function walkRoutes(entries, prefix, ancestry) {
    for (const node of entries) {
      if (!ts.isObjectLiteralExpression(node)) continue;
      const pathNode = property(node, 'path');
      if (!pathNode || !ts.isStringLiteralLike(pathNode) || pathNode.text === '**') continue;
      const path = pathKey(prefix + '/' + pathNode.text);
      const component = property(node, 'component');
      const target = component && resolve(component);
      if (target) {
        const candidates = routes.get(path) ?? new Set();
        candidates.add(target);
        routes.set(path, candidates);
      }
      for (const file of lazyTargets.get(node) ?? []) walkFile(file, path, ancestry);
      walkRoutes(array(property(node, 'children')), path, ancestry);
    }
  }
  for (const file of routeLists.keys()) if (!referenced.has(file)) walkFile(file, '', new Set());

  const items = new Map();
  const menuPaths = new Map();
  const actionsByScreen = new Map();
  for (const action of actions) {
    const list = actionsByScreen.get(action.screen) ?? [];
    list.push(action);
    actionsByScreen.set(action.screen, list);
  }
  function addEntry(entry, parent) {
    const candidates = aliases.get(labelKey(entry.label));
    const declaredRoute = entry.route === '#' && candidates?.size === 1 ? [...candidates][0] : entry.route;
    const path = declaredRoute.startsWith('/') ? pathKey(declaredRoute) : '';
    const id = parent + '/' + encodeURIComponent(path || labelKey(entry.label));
    if (items.has(id)) return;
    const screens = routes.get(path);
    const symbols = path && screens?.size === 1 ? [...screens] : [];
    const kind = entry.children.length ? 'Module' : 'Screen';
    const detail = path ? 'Đường dẫn: /' + path + (symbols.length ? '' : ' · Chưa xác định duy nhất màn hình từ mã nguồn.')
      : entry.children.length ? 'Nhóm điều hướng khai báo trong menu.' : 'Mục menu có đường dẫn động hoặc chưa được gán.';
    items.set(id, { id, label: entry.label, kind, parent, evidence: entry.evidence, detail, symbols });
    if (path) {
      const owners = menuPaths.get(path) ?? [];
      owners.push(id);
      menuPaths.set(path, owners);
    }
    for (const child of entry.children) addEntry(child, id);
    for (const symbol of symbols) {
      for (const action of actionsByScreen.get(symbol) ?? []) {
        const actionId = id + '/action:' + encodeURIComponent(labelKey(action.label));
        if (!items.has(actionId)) items.set(actionId, { id: actionId, label: action.label, kind: 'Feature', parent: id, evidence: action.evidence, symbols: action.symbol ? [action.symbol] : [] });
      }
    }
  }
  for (const entry of primary.entries) addEntry(entry, 'feature:root');
  for (const link of links.sort((a, b) => pathKey(a.route).split('/').length - pathKey(b.route).split('/').length)) {
    const path = pathKey(link.route);
    if (!routes.has(path) || menuPaths.has(path)) continue;
    let parent = directory(path);
    while (parent && !menuPaths.has(parent)) parent = directory(parent);
    for (const id of menuPaths.get(parent) ?? []) addEntry(link, id);
  }
  return { items: [...items.values()], evidence: primary.evidence, alternatives: menus.length };
}

