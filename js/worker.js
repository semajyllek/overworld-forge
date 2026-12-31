// Background generation so large worlds never freeze the UI.
import { generateWorld } from './generate.js';
import { renderRect } from './render.js';
import { compileTheme } from './palette.js';

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.kind === 'gen') {
      const w = generateWorld(m.W, m.H, m.opts);
      self.postMessage({ id: m.id, ok: true, ground: w.ground, cover: w.cover, objects: w.objects, labels: w.labels, nextId: w.nextId, ms: w.meta.genMs }, [w.ground.buffer, w.cover.buffer]);
    } else if (m.kind === 'thumb') {
      const W = 320, H = 240;
      const w = generateWorld(W, H, m.opts);
      const buf = new Uint32Array(W * H);
      renderRect(w, compileTheme(m.theme), buf, 0, 0, W, H, { cliffs: m.cliffs, labels: false });
      self.postMessage({ id: m.id, ok: true, buf }, [buf.buffer]);
    }
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String(err && err.message || err) });
  }
};
