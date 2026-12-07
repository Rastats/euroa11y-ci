import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

export interface BrowserResolution {
  executablePath: string;
  source: "option" | "env" | "system";
}

const LINUX_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
  "/usr/bin/microsoft-edge",
  "/usr/bin/microsoft-edge-stable",
];

const MACOS_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

const WINDOWS_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

function findOnPath(binaries: readonly string[]): string | undefined {
  const pathEnv = process.env.PATH ?? "";
  if (!pathEnv) return undefined;
  for (const dir of pathEnv.split(delimiter)) {
    const trimmed = dir.trim().replace(/^"|"$/g, "");
    if (!trimmed) continue;
    for (const bin of binaries) {
      const candidate = join(trimmed, bin);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

/**
 * Resolves an installed Chromium-based browser (Chrome, Chromium, or Edge) without downloading binaries.
 * Works out of the box on GitHub Actions `ubuntu-latest`, macOS, and Windows runners.
 */
export function resolveBrowserExecutable(explicitPath?: string): BrowserResolution {
  if (explicitPath) {
    if (!existsSync(explicitPath)) {
      throw new Error(`Browser executable not found at --browser path: ${explicitPath}`);
    }
    return { executablePath: explicitPath, source: "option" };
  }

  for (const envVar of ["EUROA11Y_BROWSER", "CHROME_PATH", "PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH"]) {
    const value = process.env[envVar]?.trim();
    if (value) {
      if (!existsSync(value)) {
        throw new Error(`Browser executable not found at ${envVar}=${value}`);
      }
      return { executablePath: value, source: "env" };
    }
  }

  const candidates =
    process.platform === "win32"
      ? WINDOWS_CANDIDATES
      : process.platform === "darwin"
        ? MACOS_CANDIDATES
        : LINUX_CANDIDATES;

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { executablePath: candidate, source: "system" };
    }
  }

  const fromPath = findOnPath(
    process.platform === "win32"
      ? ["chrome.exe", "msedge.exe", "chromium.exe"]
      : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"],
  );
  if (fromPath) {
    return { executablePath: fromPath, source: "system" };
  }

  throw new Error(
    "No Chromium-based browser found (Chrome, Chromium, or Edge). " +
      "Install Chrome/Chromium or pass --browser <path> / set EUROA11Y_BROWSER.",
  );
}
