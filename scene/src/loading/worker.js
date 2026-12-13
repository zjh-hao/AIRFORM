import { paint } from './painter.js';

// Keep the pen moving during synchronous model generation and shader compilation.
let painter;
self.onmessage = ({ data }) => {
  if (typeof data === 'number') painter?.progress(data);
  else painter = paint(data.surface, data.settings);
};
