// Renders the PWA icons with Playwright's Chromium so no image tooling is needed.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const mark = (scale) => `
  <g transform="translate(${256 - 256 * scale} ${256 - 256 * scale}) scale(${16 * scale})">
    <path d="M8 11.5h16M8 16.5h9M8 21.5h5" stroke="#fffaf2" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    <path d="m18 21 2.4 2.4L25 18.8" fill="none" stroke="#fffaf2" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;
const svg = (size, { maskable }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${maskable ? 0 : 112}" fill="#a65d45"/>${mark(maskable ? 0.72 : 1)}</svg>`;

mkdirSync("public/icons", { recursive: true });
const browser = await chromium.launch();
for (const [file, size, maskable] of [["icon-192.png", 192, false], ["icon-512.png", 512, false], ["maskable-512.png", 512, true]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<!doctype html><body style="margin:0;background:transparent">${svg(size, { maskable })}</body>`);
  await page.screenshot({ path: `public/icons/${file}`, omitBackground: true });
  await page.close();
}
await browser.close();
console.log("Icons written to public/icons");
