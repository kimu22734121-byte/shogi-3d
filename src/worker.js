// CPU 思考用 Web Worker
import { handleRequest } from './ai.js';
self.onmessage = (e) => {
  self.postMessage(handleRequest(e.data));
};
