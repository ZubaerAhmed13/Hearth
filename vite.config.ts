import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
/** The network that finds the person for camera backgrounds is served from our own site, and only loaded when someone uses it. */
const seg = (): Plugin => { let dir = "dist"; return { name: "seg", apply: "build", configResolved(c) { dir = c.build.outDir; }, closeBundle() { const from = "node_modules/@mediapipe/selfie_segmentation"; mkdirSync(`${dir}/seg`, { recursive: true }); for (const f of readdirSync(from)) if (/\.(js|wasm|tflite|binarypb|data)$/.test(f)) cpSync(`${from}/${f}`, `${dir}/seg/${f}`); } }; };
/** Each icon comes in six weights and we draw three, so the others are left out. */
const icons = (): Plugin => ({ name: "icons", apply: "build", transform(code, id) { if (!/phosphor-icons.*defs/.test(id)) return; return { code: code.replace(/ {2}\[\n {4}"(duotone|light|thin)",[\s\S]*?\n {2}\](,?)/g, '  ["$1", null]$2'), map: null }; } });
export default defineConfig({ plugins: [react(), seg(), icons()], build: { target: "es2022", chunkSizeWarningLimit: 900 } });
