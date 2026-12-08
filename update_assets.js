const fs = require('fs');
const path = require('path');

const VALID_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'webm', 'mov', 'mkv', 'pdf'];

function updateAllAssets(projectRoot = __dirname) {
    const folders = fs.readdirSync(projectRoot).filter(f =>
        fs.statSync(path.join(projectRoot, f)).isDirectory() && f.startsWith('assets_')
    );

    fs.writeFileSync(path.join(projectRoot, 'folders.json'), JSON.stringify(folders, null, 2));

    folders.forEach(folder => {
        const folderPath = path.join(projectRoot, folder);
        const diskFiles = fs.readdirSync(folderPath).filter(f => {
            if (f.startsWith('.')) return false;
            const ext = f.split('.').pop().toLowerCase();
            return VALID_EXTENSIONS.includes(ext);
        });

        const jsonPath = path.join(folderPath, 'assets.json');
        let existing = null;
        if (fs.existsSync(jsonPath)) {
            try {
                existing = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            } catch (e) {
                existing = null;
            }
        }

        const prevList = Array.isArray(existing)
            ? existing
            : (existing && Array.isArray(existing.assets) ? existing.assets : []);

        // Preserve saved order (including #page= entries) for files still on disk, then append new files
        const diskSet = new Set(diskFiles);
        const seenBaseFiles = new Set();
        const mergedAssets = [];

        for (const entry of prevList) {
            const baseFile = String(entry).split('#page=')[0];
            if (diskSet.has(baseFile)) {
                mergedAssets.push(entry);
                seenBaseFiles.add(baseFile);
            }
        }
        for (const file of diskFiles) {
            if (!seenBaseFiles.has(file)) {
                mergedAssets.push(file);
            }
        }

        const defaultTitle = folder.replace(/^assets_/, '').replace(/_/g, ' ');
        const objData = (!Array.isArray(existing) && existing && typeof existing === 'object') ? existing : {};

        const output = {
            appTitle: objData.appTitle !== undefined ? objData.appTitle : defaultTitle,
            appSubtitle: objData.appSubtitle !== undefined ? objData.appSubtitle : 'Un cuentacuentos digital',
            appTitleColor: objData.appTitleColor || '#ffffff',
            appSubtitleColor: objData.appSubtitleColor || '#ffffff',
            assets: mergedAssets
        };

        fs.writeFileSync(jsonPath, JSON.stringify(output, null, 2));
    });

    console.log("Updated folders.json and assets.json for all assets_* folders.");
    return folders;
}

if (require.main === module) {
    updateAllAssets();
}

module.exports = { updateAllAssets };
