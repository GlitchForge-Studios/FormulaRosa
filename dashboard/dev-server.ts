// Lokale preview van het dashboard: npm run dashboard → http://localhost:5173
// Zet de bestanden op dezelfde plek als de GitHub Pages-workflow doet:
//   /            → dashboard/html
//   /css, /js    → dashboard/css, dashboard/js
//   /json        → json (gemaakt door de receiver)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const PORT = 5173;
const ROOT = process.cwd();

const MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
};

function resolvePath(urlPath: string): string {
    const clean = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');

    if (clean === '' || clean === '.') return join(ROOT, 'dashboard', 'html', 'index.html');
    if (clean.startsWith(`css${sep}`) || clean.startsWith(`js${sep}`)) return join(ROOT, 'dashboard', clean);
    if (clean.startsWith(`json${sep}`)) return join(ROOT, clean);
    return join(ROOT, 'dashboard', 'html', clean);
}

createServer(async (req, res) => {
    const filePath = resolvePath(new URL(req.url ?? '/', 'http://localhost').pathname);

    // Niet buiten de projectmap laten lezen
    if (!filePath.startsWith(ROOT + sep)) {
        res.writeHead(403).end();
        return;
    }

    try {
        const body = await readFile(filePath);
        res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(body);
    } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Niet gevonden');
    }
}).listen(PORT, () => {
    console.log(`Dashboard draait op http://localhost:${PORT}`);
});
