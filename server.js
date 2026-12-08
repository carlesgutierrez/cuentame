const http = require('http');
const fs = require('fs');
const path = require('path');
const { updateAllAssets } = require('./update_assets');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.pdf': 'application/pdf'
};

// Run once on server startup
updateAllAssets(ROOT);

const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/api/update-assets') {
        try {
            const folders = updateAllAssets(ROOT);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true, folders }));
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
        }
        return;
    }

    if (pathname === '/api/save-story' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => {
            body += chunk;
            if (body.length > 1e6) req.destroy();
        });
        req.on('end', () => {
            try {
                const payload = JSON.parse(body || '{}');
                const folder = String(payload.folder || '');
                if (folder !== 'assets' && !folder.startsWith('assets_')) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ ok: false, error: 'Invalid folder name' }));
                    return;
                }

                const targetDir = folder === 'assets' ? ROOT : path.resolve(ROOT, folder);
                if (!targetDir.startsWith(ROOT) || !fs.existsSync(targetDir)) {
                    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ ok: false, error: 'Folder not found' }));
                    return;
                }

                const cfg = (payload.config && typeof payload.config === 'object') ? payload.config : {};
                const assetsArr = Array.isArray(payload.assetsOrder) ? payload.assetsOrder : [];
                const defaultTitle = folder === 'assets'
                    ? 'El caracol y la ballena'
                    : folder.replace(/^assets_/, '').replace(/_/g, ' ');

                const output = {
                    appTitle: cfg.appTitle !== undefined ? cfg.appTitle : defaultTitle,
                    appSubtitle: cfg.appSubtitle !== undefined ? cfg.appSubtitle : 'Un cuentacuentos digital',
                    appTitleColor: cfg.appTitleColor || '#ffffff',
                    appSubtitleColor: cfg.appSubtitleColor || '#ffffff',
                    assets: assetsArr
                };

                fs.writeFileSync(
                    path.join(targetDir, 'assets.json'),
                    JSON.stringify(output, null, 2)
                );

                if (payload.drawings && typeof payload.drawings === 'object') {
                    fs.writeFileSync(
                        path.join(targetDir, 'drawings.json'),
                        JSON.stringify(payload.drawings, null, 2)
                    );
                }

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ ok: true }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ ok: false, error: err.message }));
            }
        });
        return;
    }

    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(ROOT, relativePath);

    // Prevent directory traversal outside project root
    if (!filePath.startsWith(ROOT)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }

    fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
            res.writeHead(404);
            res.end('Not Found');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const range = req.headers.range;

        if (range) {
            const parts = range.replace(/bytes=/, '').split('-');
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : stats.size - 1;

            if (isNaN(start) || start >= stats.size || end >= stats.size) {
                res.writeHead(416, { 'Content-Range': `bytes */${stats.size}` });
                res.end();
                return;
            }

            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${stats.size}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': end - start + 1,
                'Content-Type': contentType
            });
            fs.createReadStream(filePath, { start, end }).pipe(res);
        } else {
            res.writeHead(200, {
                'Content-Length': stats.size,
                'Content-Type': contentType,
                'Accept-Ranges': 'bytes'
            });
            fs.createReadStream(filePath).pipe(res);
        }
    });
});

server.listen(PORT, () => {
    console.log(`TeatroAnimado server running at http://localhost:${PORT}`);
});
