import { chromium } from "playwright"; import { readFileSync } from "node:fs";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" }); const svg = readFileSync("public/icon.svg", "utf8");
for (const [n, s, mask] of [["icon-180", 180, 1], ["icon-192", 192, 0], ["icon-512", 512, 0], ["icon-mask", 512, 1]]) { const p = await b.newPage({ viewport: { width: s, height: s } }); await p.setContent(`<style>*{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${mask ? svg.replace('rx="116"', "").replace('<path d="M256', '<g transform="translate(56 56) scale(.78)"><path d="M256').replace("</svg>", "</g></svg>") : svg}`); await p.screenshot({ path: `public/${n}.png`, omitBackground: true }); }
await b.close();
