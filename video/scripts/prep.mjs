// Turns the raw inputs into data the compositions import:
//   - brand art and the optional voiceover -> public/, plus a manifest saying what is present
//   - the demo take (footage/) -> public/footage/ and src/generated/take.json (scripts/take.mjs)
// Everything it writes (src/generated/, public/) is disposable and gitignored.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'kit.config.json'), 'utf8'));
const gen = path.join(root, 'src', 'generated');
const pub = path.join(root, 'public');
fs.rmSync(gen, { recursive: true, force: true });
fs.rmSync(pub, { recursive: true, force: true });
fs.mkdirSync(gen, { recursive: true });
fs.mkdirSync(path.join(pub, 'brand'), { recursive: true });

// ---- run ---------------------------------------------------------------------------------
const brand = [];
const brandDir = path.join(root, cfg.brandDir ?? 'assets/brand');
if (fs.existsSync(brandDir)) {
  for (const f of fs.readdirSync(brandDir)) {
    if (!/\.(png|jpe?g|svg|webp)$/i.test(f)) continue;
    fs.copyFileSync(path.join(brandDir, f), path.join(pub, 'brand', f));
    brand.push(f);
  }
}
// The soundtrack is the cleaned audio written by scripts/voice.mjs (npm run voice), never the raw recording.
const voPath = path.join(root, 'out', 'voice-clean.wav');
const voiceover = fs.existsSync(voPath);
if (voiceover) fs.copyFileSync(voPath, path.join(pub, 'voiceover.wav'));

fs.writeFileSync(path.join(gen, 'manifest.json'), JSON.stringify({ voiceover, brand }, null, 1));
console.log(`prep: brand [${brand.join(', ')}], voiceover ${voiceover ? 'present (out/voice-clean.wav)' : 'absent (captions on)'}`);

// The demo take last: it writes into the folders cleared above.
await (await import('./take.mjs')).runTake();
