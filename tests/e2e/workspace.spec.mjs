import { test, expect } from '../../src/frontend/node_modules/@playwright/test/index.mjs';
import { cp, mkdir, mkdtemp, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const e2e = join(repo, '.data', 'e2e');

test('local scan, both modes, evidence, notes and refresh', async ({ page, request: liveRequest }) => {
  const transport = process.env.ATLAS_TEST_TRANSPORT === 'stdio' ? await import('../../src/frontend/browser-transport.mjs').then(module => module.browserTransport('e2e-browser')) : undefined;
  await transport?.route(page.context());
  const request = transport ? { get: path => transport.request('GET', path), delete: path => transport.request('DELETE', path) } : liveRequest;
  await mkdir(e2e, { recursive: true });
  const work = await mkdtemp(join(e2e, 'source-'));
  await cp(join(repo, 'samples', 'E-Commerce'), work, { recursive: true, filter: source => !/[\\/](bin|obj)([\\/]|$)/.test(source) });
  let project;
  try {
    await page.goto('/');
    if (await page.getByRole('button', { name: 'Open source folder', exact: true }).count()) {
      await page.getByRole('button', { name: 'Open source folder', exact: true }).click();
    } else {
      await page.locator('.project-selector').click();
      await page.getByRole('button', { name: 'Open source folder', exact: true }).click();
    }
    await page.getByRole('textbox', { name: 'Source folder' }).fill(work);
    await page.getByLabel('Project name').fill('E-Commerce Acceptance');
    await page.getByRole('button', { name: 'Open and scan' }).click();
    await expect(page.getByRole('button', { name: 'Expand Giỏ hàng in explorer', exact: true })).toBeVisible({ timeout: 35_000 });
    project = (await (await request.get('/api/projects')).json()).find(item => item.root === work);
    expect(project).toBeDefined();
    const endpoint = '/api/projects/' + project.id;
    const snapshot = await (await request.get(endpoint + '/snapshot')).json();
    expect(snapshot.feature.nodes.map(node => node.label)).toEqual(expect.arrayContaining(['Sản phẩm', 'Giỏ hàng', 'Đơn hàng', 'Tài khoản', 'Inventory Sync']));
    expect(snapshot.code.edges.some(edge => edge.kind === 'Injects' && edge.target.includes('CartService'))).toBe(true);
    expect(snapshot.code.nodes.some(node => node.kind === 'Endpoint' && node.label === 'DELETE /api/cart/products/{id:int}')).toBe(true);
    expect(snapshot.code.edges.some(edge => edge.kind === 'HTTP calls' && edge.target.includes('CartController.RemoveProduct'))).toBe(true);
    expect(snapshot.code.nodes.some(node => node.evidence?.file.endsWith('.component.html') && node.kind === 'Action')).toBe(true);
    expect(snapshot.code.edges.some(edge => edge.kind === 'Calls' && edge.source.includes('CartPage') && edge.target.includes('removeProduct'))).toBe(true);

    await page.getByRole('button', { name: 'Expand Giỏ hàng in explorer', exact: true }).click();
    await page.getByRole('complementary', { name: 'Project explorer' }).getByRole('button', { name: 'Xóa sản phẩm', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'Node inspector' });
    await expect(inspector).toContainText('Xóa sản phẩm đã chọn');
    await page.getByRole('tab', { name: 'Source Evidence' }).click();
    await expect(page.locator('.source-code')).toContainText('service.RemoveProduct(id)');
    await page.getByRole('tab', { name: 'Notes' }).click();
    await page.getByRole('textbox', { name: 'Selection notes' }).fill('Keep existing cart behavior');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(inspector.getByRole('status')).toHaveText('Saved');
    await page.getByRole('button', { name: 'View in Code Mode' }).click();
    await page.getByRole('tab', { name: 'References' }).click();
    await expect(inspector).toContainText('Outgoing · Calls');
    await expect(inspector).toContainText('Incoming · HTTP calls');
    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('button', { name: 'Trace dependencies from selection' }).click();
    await inspector.getByRole('button').filter({ hasText: 'Outgoing · Calls' }).first().click();
    await expect(page.getByText('2 symbols in dependency path')).toBeVisible();
    await page.getByRole('button', { name: 'Exit path' }).click();
    await page.getByRole('button', { name: 'Fullscreen canvas' }).click();
    await expect(inspector).toHaveCount(0);
    await page.getByRole('button', { name: 'Exit fullscreen canvas' }).click();
    await expect(inspector).toBeVisible();
    await page.getByRole('separator', { name: 'Resize explorer' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('complementary', { name: 'Project explorer' })).toHaveCSS('width', '262px');

    const file = join(work, 'Backend', 'CartController.cs');
    const previous = await readFile(file, 'utf8');
    await writeFile(file, previous.trimEnd().slice(0, -1) + '\n    [HttpGet("audit")]\n    public int ViewCartAudit() => 0;\n}\n');
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect.poll(async () => (await (await request.get(endpoint + '/snapshot')).json()).feature.nodes.find(node => node.label === 'View Cart Audit')?.change).toBe('Added');
    await page.getByRole('button', { name: 'Feature Mode', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Project explorer' }).getByRole('button', { name: 'Xóa sản phẩm', exact: true })).toBeVisible();
    await page.getByRole('complementary', { name: 'Project explorer' }).getByRole('button', { name: 'Xóa sản phẩm', exact: true }).click();
    await page.getByRole('tab', { name: 'Notes' }).click();
    await expect(page.getByRole('textbox', { name: 'Selection notes' })).toHaveValue('Keep existing cart behavior');

    await writeFile(file, previous);
    await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect.poll(async () => (await (await request.get(endpoint + '/snapshot')).json()).feature.nodes.find(node => node.label === 'View Cart Audit')?.change).toBe('Removed');

    await page.reload();
    await expect(page.getByRole('complementary', { name: 'Project explorer' }).getByRole('button', { name: 'Xóa sản phẩm', exact: true })).toBeVisible();
    await page.getByRole('complementary', { name: 'Project explorer' }).getByRole('button', { name: 'Xóa sản phẩm', exact: true }).click();
    await page.getByRole('tab', { name: 'Notes' }).click();
    await expect(page.getByRole('textbox', { name: 'Selection notes' })).toHaveValue('Keep existing cart behavior');
    const unavailable = work + '-unavailable';
    await rename(work, unavailable);
    try {
      await page.getByRole('button', { name: 'Refresh' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Scan failed' })).toBeVisible();
      expect((await request.get(endpoint + '/snapshot')).status()).toBe(200);
    } finally {
      await rename(unavailable, work);
    }
  } finally {
    if (project) await request.delete('/api/projects/' + project.id);
    await rm(work, { recursive: true, force: true });
    transport?.close();
  }
});



test('Feature Mode follows the menu, then reveals labeled actions on expansion', async ({ page, request: liveRequest }) => {
  const transport = process.env.ATLAS_TEST_TRANSPORT === 'stdio'
    ? await import('../../src/frontend/browser-transport.mjs').then(module => module.browserTransport('e2e-navigation'))
    : undefined;
  await transport?.route(page.context());
  const request = (method, path, options) => transport ? transport.request(method, path, options) : liveRequest[method.toLowerCase()](path, options);
  await mkdir(e2e, { recursive: true });
  const work = await mkdtemp(join(e2e, 'navigation-'));
  let project;
  try {
    await writeFile(join(work, 'navigation.ts'), [
      'class AppMenu { constructor(name: string, label: string, entries: AppMenuItem[]) {} }',
      'class AppMenuItem { constructor(label: string, permission: string, icon: string, route: string, templates?: string[], items?: AppMenuItem[]) {} }',
      'export function defaultMenu() { return new AppMenu("main", "main", [new AppMenuItem("Legacy menu", "", "", "/legacy")]); }',
      'export function departmentMenu() {',
      '  const group = (name: string, children: AppMenuItem[]) => new AppMenuItem(name, "", "", "", [], children);',
      '  const leaf = (name: string, route: string) => new AppMenuItem(name, "", "", route);',
      '  return new AppMenu("main", "main", [',
      '    group("1. Tiếp nhận & Hồ sơ", [leaf("Quản lý danh mục dữ liệu", "/catalog")]),',
      '    group("2. Quá trình chấp hành án", [leaf("Theo dõi", "/follow")]),',
      '    group("3. Báo cáo & Thống kê", [leaf("Báo cáo tháng", "/reports")])',
      '  ]);',
      '}',
      'const catalogLinks = [{ name: "Bệnh tật", route: "/catalog/illness" }];',
      'import { RouterModule } from "@angular/router";',
      'const router = RouterModule.forRoot([{ path: "catalog", loadChildren: () => import("./catalog.module").then(m => m.Catalog) }]);',
    ].join('\n'));
    await writeFile(join(work, 'catalog.module.ts'), 'import { CatalogRouting } from "./catalog-routing.module"; export class Catalog {}');
    await writeFile(join(work, 'catalog-routing.module.ts'), [
      'import { Component } from "@angular/core"; import { RouterModule } from "@angular/router";',
      '@Component({template: ""}) class CatalogPage {}',
      '@Component({template: ""}) class CreateOrEditDMModal {}',
      '@Component({templateUrl: "./illness.html"}) class IllnessPage {',
      '  actions = [{ label: this.l("CreateNew"), onClick: () => this.createOrEditDM() }];',
      '  createOrEditDM() {} update() {}',
      '}',
      'const routes = [{ path: "", component: CatalogPage }, { path: "illness", component: IllnessPage }];',
      'export const CatalogRouting = RouterModule.forChild(routes);',
    ].join('\n'));
    await writeFile(join(work, 'illness.html'), '<button (click)="update()">Sửa thông tin</button>');
    await writeFile(join(work, 'Application-vi.xml'), '<localizationDictionary><texts><text name="CreateNew">Thêm mới</text></texts></localizationDictionary>');
    const response = await request('POST', '/api/projects', { data: { root: work, name: 'Menu nghiệp vụ' } });
    project = await response.json();
    const endpoint = '/api/projects/' + project.id;
    expect((await request('POST', endpoint + '/scan')).status()).toBe(202);
    await expect.poll(async () => (await request('GET', endpoint + '/snapshot')).status()).toBe(200);
    const { feature, code } = await (await request('GET', endpoint + '/snapshot')).json();
    expect(feature.nodes.filter(node => node.parent === 'feature:root').map(node => node.label)).toEqual([
      '1. Tiếp nhận & Hồ sơ', '2. Quá trình chấp hành án', '3. Báo cáo & Thống kê',
    ]);
    const catalog = feature.nodes.find(node => node.label === 'Quản lý danh mục dữ liệu');
    const illness = feature.nodes.find(node => node.label === 'Bệnh tật');
    expect(illness?.parent).toBe(catalog.id);
    expect(feature.nodes.find(node => node.label === 'Thêm mới')).toMatchObject({ parent: illness.id, symbols: [expect.stringContaining('createOrEditDM')] });
    expect(feature.nodes.some(node => /Create\s*Or\s*Edit/i.test(node.label))).toBe(false);
    expect(code.nodes.some(node => node.label === 'CreateOrEditDMModal')).toBe(true);

    await page.addInitScript(id => localStorage.setItem('systematlas:active-project', JSON.stringify(id)), project.id);
    await page.goto('/');
    const explorer = page.getByRole('complementary', { name: 'Project explorer' });
    await expect(explorer.getByRole('button', { name: '1. Tiếp nhận & Hồ sơ', exact: true })).toBeVisible();
    await expect(explorer.getByText('Quản lý danh mục dữ liệu', { exact: true })).toHaveCount(0);
    await explorer.getByRole('button', { name: 'Expand 1. Tiếp nhận & Hồ sơ in explorer' }).click();
    await expect(explorer.getByText('Bệnh tật', { exact: true })).toHaveCount(0);
    await explorer.getByRole('button', { name: 'Expand Quản lý danh mục dữ liệu in explorer' }).click();
    await expect(explorer.getByText('Thêm mới', { exact: true })).toHaveCount(0);
    await explorer.getByRole('button', { name: 'Expand Bệnh tật in explorer' }).click();
    await expect(explorer.getByText('Thêm mới', { exact: true })).toBeVisible();
    await expect(explorer.getByText('Sửa thông tin', { exact: true })).toBeVisible();
    if (process.env.ATLAS_NAVIGATION_SCREENSHOTS === '1') {
      const shots = join(repo, 'docs', 'screenshots');
      for (const theme of ['dark', 'light']) {
        if (theme === 'light') {
          await page.getByRole('button', { name: 'Settings' }).click();
          await page.getByRole('button', { name: 'Light theme' }).click();
        }
        for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768]]) {
          await page.setViewportSize({ width, height });
          await page.getByRole('button', { name: 'Fit view' }).click();
          await page.waitForTimeout(200);
          await page.screenshot({ path: join(shots, 'menu-' + theme + '-' + width + 'x' + height + '.png') });
        }
      }
    }
  } finally {
    if (project?.id) await request('DELETE', '/api/projects/' + project.id);
    await rm(work, { recursive: true, force: true });
    transport?.close();
  }
});

