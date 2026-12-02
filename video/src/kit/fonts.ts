// Fonts are bundled from npm (no network at render time) so Windows and macOS render the same glyphs.
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import { continueRender, delayRender } from 'remotion';

if (typeof document !== 'undefined') {
  const handle = delayRender('loading fonts');
  const faces = ['500 30px "Space Grotesk"', '700 30px "Space Grotesk"', '400 30px "IBM Plex Sans"', '500 30px "IBM Plex Sans"', '600 30px "IBM Plex Sans"', '400 30px "IBM Plex Mono"', '600 30px "IBM Plex Mono"'];
  Promise.all(faces.map((f) => document.fonts.load(f)))
    .then(() => document.fonts.ready)
    .then(() => continueRender(handle))
    .catch(() => continueRender(handle));
}
