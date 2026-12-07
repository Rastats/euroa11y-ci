import { createServer, type Server } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

const IGNORED_DIRS = new Set(["node_modules", ".git", ".next", ".nuxt", ".cache"]);

export interface StaticSiteServer {
  origin: string;
  routes: string[];
  close(): Promise<void>;
}

/**
 * Discovers HTML routes inside a built static directory (e.g. `dist/`, `_site/`, `out/`).
 * Returns sorted canonical routes starting with `/` (e.g. `/`, `/about/`, `/pricing.html`).
 */
export function discoverHtmlRoutes(rootDir: string, options: { maxRoutes?: number; include404?: boolean } = {}): string[] {
  const maxRoutes = options.maxRoutes ?? 100;
  const include404 = options.include404 ?? false;
  const absRoot = resolve(rootDir);
  if (!existsSync(absRoot) || !statSync(absRoot).isDirectory()) {
    throw new Error(`Directory not found: ${rootDir}`);
  }

  const routes: string[] = [];

  function walk(dir: string): void {
    if (routes.length >= maxRoutes) return;
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (routes.length >= maxRoutes) return;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith(".html") && !lower.endsWith(".htm")) continue;
      if (!include404 && (lower === "404.html" || lower === "404.htm")) continue;

      const rel = relative(absRoot, join(dir, entry.name)).split(sep).join("/");
      if (rel === "index.html" || rel === "index.htm") {
        routes.push("/");
      } else if (rel.endsWith("/index.html")) {
        routes.push(`/${rel.slice(0, -"/index.html".length)}/`);
      } else if (rel.endsWith("/index.htm")) {
        routes.push(`/${rel.slice(0, -"/index.htm".length)}/`);
      } else {
        routes.push(`/${rel}`);
      }
    }
  }

  walk(absRoot);
  return [...new Set(routes)].sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b)));
}

function resolveSafeFile(absRoot: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }
  const normalized = decoded.replace(/^\/+/, "");
  const candidate = resolve(absRoot, normalized);
  if (candidate !== absRoot && !candidate.startsWith(`${absRoot}${sep}`)) {
    return null;
  }
  if (existsSync(candidate)) {
    const stat = statSync(candidate);
    if (stat.isFile()) return candidate;
    if (stat.isDirectory()) {
      for (const indexName of ["index.html", "index.htm"]) {
        const indexPath = join(candidate, indexName);
        if (existsSync(indexPath) && statSync(indexPath).isFile()) return indexPath;
      }
    }
  }
  return null;
}

/**
 * Starts a local loopback-only HTTP server on an ephemeral port (`127.0.0.1:0`) to scan a static build folder.
 */
export async function startStaticServer(
  rootDir: string,
  options: { maxRoutes?: number; include404?: boolean } = {},
): Promise<StaticSiteServer> {
  const absRoot = resolve(rootDir);
  const routes = discoverHtmlRoutes(absRoot, options);

  const server: Server = createServer((req, res) => {
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    const filePath = resolveSafeFile(absRoot, req.url ?? "/");
    if (!filePath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    const body = readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "no-store",
    });
    if (method === "HEAD") {
      res.end();
      return;
    }
    res.end(body);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Could not determine local static server port.");
  }

  return {
    origin: `http://127.0.0.1:${addr.port}`,
    routes,
    async close() {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}
