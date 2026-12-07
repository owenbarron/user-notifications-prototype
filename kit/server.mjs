// Static server for a prototype folder. Usage: node kit/server.mjs [port]  (run from the prototype folder)
// Serves video with Range support so <video> can seek.
import http from "node:http";
import { stat, readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";

const root = process.cwd();
const port = Number(process.argv[2] || process.env.PORT || 4330);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ttf": "font/ttf", ".mp4": "video/mp4" };

http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const file = path.resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    const info = await stat(file);
    const type = types[path.extname(file)] || "application/octet-stream";
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = Number(range[1] || 0), end = range[2] ? Number(range[2]) : info.size - 1;
      res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": end - start + 1,
        "Content-Range": `bytes ${start}-${end}/${info.size}` });
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "Accept-Ranges": "bytes" });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end("Not found"); }
}).listen(port, "127.0.0.1", () => console.log(`Prototype: http://localhost:${port}`));
