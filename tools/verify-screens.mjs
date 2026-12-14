// Automated 7-Screen Real-GPU WebGL Visual & Gameplay QA for 《码了个币》
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const distHtml = path.join(distDir, 'index.html');
const outDir = path.join(root, 'out', 'qa');
fs.mkdirSync(outDir, { recursive: true });

const htmlBytes = fs.readFileSync(distHtml);
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlBytes);
    return;
  }
  const filePath = path.join(distDir, urlPath.replace(/^\/+/, ''));
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === '.woff2'
        ? 'font/woff2'
        : ext === '.css'
          ? 'text/css'
          : ext === '.js'
            ? 'application/javascript'
            : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(fs.readFileSync(filePath));
    return;
  }
  res.writeHead(404);
  res.end('Not Found');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const url = `http://127.0.0.1:${port}/`;

const actions = [
  { waitFor: 'Boolean(window.__POCKET_SORT_QA__ && window.__POCKET_SORT_QA__.isReady())', ms: 15000 },
  { wait: 700 },
  { shot: '00_first_play' },
  { eval: 'window.__POCKET_SORT_QA__.goLobby()' },
  { wait: 350 },
  { shot: '01_title' },

  // Enter Main Campaign Board 0 (Bottom row 0..4 opened, 10 grooves clearly visible, physical 3-layer Deal button!)
  { eval: 'window.__POCKET_SORT_QA__.openCampaign("full", 0)' },
  { wait: 650 },
  { shot: '02_gameplay_initial' },

  // Hold Deal plunger pressed down to verify cap physically sinks behind golden front lip!
  { eval: 'window.__POCKET_SORT_QA__.setDealHeld(true, true)' },
  { wait: 150 },
  { shot: '02b_deal_pressed' },
  { eval: 'window.__POCKET_SORT_QA__.setDealHeld(false, true)' },
  { wait: 150 },

  // Select Slot 0 (metallic stack lifted + target Slot 1 highlighted)
  { eval: 'window.__POCKET_SORT_QA__.tapSlot(0)' },
  { wait: 350 },
  { shot: '03_selected_and_targets' },

  // Move Slot 0 -> Slot 1 (wait for 4 coins to glide cleanly into Slot 1, then capture pure 10-coin wave-ripple + burst!)
  { eval: 'window.__POCKET_SORT_QA__.tapSlot(1)' },
  { wait: 420 },
  { shot: '04a_merge_wave' },
  { wait: 290 },
  { shot: '04b_merge_burst' },
  { wait: 420 },
  { eval: 'window.__POCKET_SORT_QA__.deal()' },
  { wait: 650 },
  { shot: '04_merged_and_dealt' },

  // Stress-test horizontal 9-slice Header Group with 4 wide goals (NO "目标" text, dual 9-slice stretch!)
  { eval: 'window.__POCKET_SORT_QA__.setQaGoalsOverride([{coinTier:5,remaining:12},{coinTier:4,remaining:108},{coinTier:7,remaining:5},{coinTier:9,remaining:24}])' },
  { wait: 200 },
  { shot: '08_wide_goals_9slice' },
  { eval: 'window.__POCKET_SORT_QA__.setQaGoalsOverride(null)' },

  // Stage 152 (Full Campaign: 12 slots opened bottom-to-top, metallic coins + Curtain/Hidden/Frozen!)
  { eval: 'window.__POCKET_SORT_QA__.openCampaign("full", 151)' },
  { wait: 250 },
  { eval: 'window.__POCKET_SORT_QA__.deal()' },
  { wait: 250 },
  { eval: 'window.__POCKET_SORT_QA__.deal()' },
  { wait: 1100 },
  { shot: '05_lategame_mechanics' },

  // Official Calendar Level #10 (all 15 ribbed slots opened, metallic coins + Hidden ?)
  { eval: 'window.__POCKET_SORT_QA__.openCalendar(10)' },
  { wait: 450 },
  { shot: '06_calendar_level10' },

  // Open Casino 2-Tab Drawer
  { eval: 'window.__POCKET_SORT_QA__.openDrawer("campaign")' },
  { wait: 500 },
  { shot: '07_level_drawer' },

  { eval: 'JSON.stringify(window.__POCKET_SORT_QA__.getState().snap.mergesTotal)' },
];

const actionsFile = path.join(outDir, 'actions.json');
fs.writeFileSync(actionsFile, JSON.stringify(actions, null, 2), 'utf8');

console.log(`[QA] Capturing 7 live casino screens from ${url} -> ${outDir}`);
const exitCode = await new Promise((resolve) => {
  const child = spawn(
    process.execPath,
    [path.join(root, 'tools', 'cap.mjs'), url, outDir, actionsFile, '412x915', '2'],
    { stdio: 'inherit' },
  );
  child.on('exit', (code) => resolve(code ?? 1));
  child.on('error', () => resolve(1));
});
server.close();
if (exitCode !== 0) process.exit(exitCode);
