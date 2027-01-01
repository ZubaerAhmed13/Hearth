import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, mkdirSync, readdirSync } from "node:fs";
/** The network that finds the person for camera backgrounds is served from our own site, and only loaded when someone uses it. */
const seg = (): Plugin => { let dir = "dist"; return { name: "seg", apply: "build", configResolved(c) { dir = c.build.outDir; }, closeBundle() { const from = "node_modules/@mediapipe/selfie_segmentation"; mkdirSync(`${dir}/seg`, { recursive: true }); for (const f of readdirSync(from)) if (/\.(js|wasm|tflite|binarypb|data)$/.test(f)) cpSync(`${from}/${f}`, `${dir}/seg/${f}`); } }; };
export default defineConfig({ plugins: [react(), seg()], build: { target: "es2022", chunkSizeWarningLimit: 900 } });
