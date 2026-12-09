import { generateWorld } from './worldgen.js';

self.onmessage = (e) => {
  const opts = e.data;
  const w = generateWorld({ ...opts, onProgress: (p) => self.postMessage({ type: 'progress', p }) });
  self.postMessage({ type: 'done', world: w }, [w.H.buffer, w.NRM.buffer, w.biome.buffer, w.heightTex.buffer, w.trees.buffer, w.course.buffer]);
};
