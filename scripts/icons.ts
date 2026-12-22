// Regenerates the PNG icons from icons/icon.svg.
import { readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { requireBrowser } from '../tests/support/browsers.ts';

const file = (name: string) => new URL(`../icons/${name}`, import.meta.url).pathname;
const svg = await readFile(file('icon.svg'), 'utf8');
const browser = await puppeteer.launch({ executablePath: requireBrowser('chrome') });
const page = await browser.newPage();
for (const size of [16, 48, 128]) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  await page.screenshot({
    path: `${file(String(size))}.png` as `${string}.png`,
    omitBackground: true,
  });
}
await browser.close();
