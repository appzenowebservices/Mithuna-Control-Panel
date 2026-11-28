import { cpSync, existsSync, mkdirSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const sourceDir = resolve(__dirname, "../src/onboarding-assets");
const targetDir = resolve(__dirname, "../dist/onboarding-assets");

if (existsSync(sourceDir)) {
  mkdirSync(targetDir, { recursive: true });
  cpSync(sourceDir, targetDir, { recursive: true });
  console.log("  -> Copied onboarding-assets to dist/");
}
