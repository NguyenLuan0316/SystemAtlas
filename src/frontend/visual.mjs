import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url));
const sample = fileURLToPath(new URL('../../samples/E-Commerce/', import.meta.url));
const base = 'http://127.0.0.1:5173';
const round = process.argv[2] ?? 'final';
const captureCode = process.argv.includes('--both');
const transport = process.env.ATLAS_TEST_TRANSPORT === 'stdio' ? await import('./browser-transport.mjs').then(module => module.browserTransport(('visual-browser-' + round))) : undefined;
const browser = await chromium.launch({ executablePath: process.env.ATLAS_BROWSER || undefined, args: ['--no-sandbox'] });
try {
  mkdirSync(folder, { recursive: true });
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    await transport?.route(context);
    const send = (method, url, options) => transport ? transport.request(method, url, options) : context.request[method.toLowerCase()](url, options);
    const page = await context.newPage();
    page.on('pageerror', error => console.error('Browser:', error));
    const project = await (await send('POST', base + '/api/projects', { data: { root: sample, name: 'E-Commerce' } })).json();
    const endpoint = base + '/api/projects/' + project.id;
    if (width === 1920 || (await send('GET', endpoint + '/snapshot')).status() === 204) {
      await send('POST', endpoint + '/scan');
      for (let i = 0; i < 100; i++) {
        const status = await (await send('GET', endpoint + '/scan')).json();
        if (!status.current) {
          if (status.history[0]?.status !== 'Completed') throw new Error(JSON.stringify(status));
          break;
        }
        await page.waitForTimeout(140);
      }
    }
    await page.goto(base);
    await page.getByRole('button', { name: 'Expand Giỏ hàng in explorer', exact: true }).click();
    const graphNode = page.locator('.react-flow__node').filter({ hasText: 'Xóa sản phẩm' }).first();
    await graphNode.waitFor();
    await page.getByRole('button', { name: 'Fit view' }).click();
    await page.waitForTimeout(220);
    await graphNode.click();
    await page.getByRole('region', { name: 'Node inspector' }).waitFor();
    await page.getByRole('button', { name: 'Fit view' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: folder + round + '-feature-' + width + 'x' + height + '.png' });
    console.log('Captured', round, width, height);
    if (captureCode) {
      await page.getByRole('button', { name: 'View in Code Mode' }).click();
      const selected = page.locator('.react-flow__node .is-selected');
      await selected.waitFor();
      await page.getByRole('button', { name: 'Fit view' }).click();
      await page.getByRole('tab', { name: 'References' }).click();
      await page.waitForTimeout(280);
      await page.screenshot({ path: folder + round + '-code-' + width + 'x' + height + '.png' });
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('button', { name: 'Light theme' }).click();
      await page.waitForTimeout(120);
      await page.screenshot({ path: folder + round + '-light-' + width + 'x' + height + '.png' });
    }
    await context.close();
  }
} finally {
  await browser.close();
  transport?.close();
}

