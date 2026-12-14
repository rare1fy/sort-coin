// WeChat Mini-Game Builder (dist-wx) for 《码了个币》
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-wx');

// Keep the imported project's AppID and local DevTools preferences on rebuild.
const projectPath = path.join(outDir, 'project.config.json');
const project = fs.existsSync(projectPath) ? JSON.parse(fs.readFileSync(projectPath, 'utf8')) : {};
fs.mkdirSync(outDir, { recursive: true });

const wxPlugin = {
  name: 'wx-alias',
  setup(build) {
    build.onResolve({ filter: /^pxui\// }, (args) => {
      const sub = args.path.replace(/^pxui\//, '');
      return { path: path.join(rootDir, 'src/vendor/pxui', sub) };
    });
  },
};

await esbuild.build({
  entryPoints: [path.join(rootDir, 'src/main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2015'],
  define: {
    __GM_ENABLED__: JSON.stringify(process.env.GAME_GM !== '0'),
    __DEV__: 'false',
    __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16)),
    __REWARDED_AD_UNITS__: JSON.stringify({
      wx: process.env.WX_REWARDED_AD_UNIT_ID,
      tt: process.env.TT_REWARDED_AD_UNIT_ID,
    }),
  },
  outfile: path.join(outDir, 'game.bundle.js'),
  plugins: [wxPlugin],
});

// WeChat needs a TrueType subset. WOFF2 remains exclusive to the browser.
const fontOutDir = path.join(outDir, 'fonts');
fs.mkdirSync(fontOutDir, { recursive: true });
const fontDst = path.join(fontOutDir, 'MintRounded-WX.ttf');
fs.copyFileSync(path.join(rootDir, 'src/assets/MintRounded-WX.ttf'), fontDst);
fs.copyFileSync(path.join(rootDir, 'public/fonts/OFL.txt'), path.join(fontOutDir, 'OFL.txt'));
fs.rmSync(path.join(fontOutDir, 'BrimBreezeRounded-Bold.woff2'), { force: true });
const fontBytes = fs.statSync(fontDst).size;

const adapter = fs.readFileSync(path.join(rootDir,'src/vendor/pxui/platform/minigame-adapter.js'),'utf8');
const gameJs = `// WeChat Mini-Game Entry for 《码了个币》
${adapter}
if (typeof GameGlobal !== 'undefined' && typeof wx !== 'undefined') {
  if (!GameGlobal.canvas) GameGlobal.canvas = wx.createCanvas();
  if (typeof GameGlobal.Image === 'undefined' && typeof wx.createImage === 'function') {
    GameGlobal.Image = function () { return wx.createImage(); };
    globalThis.Image = GameGlobal.Image;
  }
  if (typeof wx.loadFont === 'function') {
    try {
      var fontFamily = wx.loadFont('fonts/MintRounded-WX.ttf');
      if (fontFamily) {
        GameGlobal.__MINT_FONT__ = fontFamily;
        if (typeof globalThis !== 'undefined') globalThis.__MINT_FONT__ = fontFamily;
      }
    } catch (e) {}
  }
}
require('./game.bundle.js');
`;

fs.writeFileSync(path.join(outDir, 'game.js'), gameJs, 'utf8');
fs.writeFileSync(
  path.join(outDir, 'game.json'),
  JSON.stringify(
    {
      deviceOrientation: 'portrait',
      showStatusBar: false,
      networkTimeout: { request: 10000, downloadFile: 10000 },
    },
    null,
    2,
  ),
  'utf8',
);
fs.writeFileSync(
  projectPath,
  JSON.stringify(
    {
      ...project,
      description: '码了个币 3D 微信小游戏包',
      compileType: 'game',
      libVersion: project.libVersion || '3.4.0',
      appid: process.env.WX_APPID || project.appid || 'touristappid',
      projectname: '码了个币',
      setting: {
        urlCheck: false,
        ...project.setting,
        es6: false,
        enhance: false,
        minified: true,
      },
    },
    null,
    2,
  ),
  'utf8',
);

const stat = fs.statSync(path.join(outDir, 'game.bundle.js'));
function packageSize(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
    const file = path.join(dir, entry.name);
    return total + (entry.isDirectory() ? packageSize(file) : fs.statSync(file).size);
  }, 0);
}
const totalBytes = packageSize(outDir);
const kb = (stat.size / 1024).toFixed(1);
const totalKb = (totalBytes / 1024).toFixed(1);
console.log(`[wx] Built dist-wx/game.bundle.js (${kb} KiB), font (${(fontBytes / 1024).toFixed(1)} KiB), total ${totalKb} / 4096 KiB`);
if (totalBytes >= 4 * 1024 * 1024) {
  throw new Error(`WeChat main package reached 4 MiB limit (${totalKb} KiB)`);
}
