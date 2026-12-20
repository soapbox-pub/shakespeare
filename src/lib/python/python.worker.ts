import { installPythonNetwork, setPythonCorsProxy } from './network';
import { PYODIDE_INDEX_URL, PythonService, type PyodideAPI, type PythonRequest } from './runPython';

// This worker runs in a sandboxed iframe's opaque origin (see sandbox.ts), so
// Python, which can reach everything here through Pyodide, can't reach
// Shakespeare's storage. Its only line to Shakespeare is the port it's given.

installPythonNetwork(self);

const service = new PythonService(async () => {
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE_INDEX_URL}pyodide.mjs`);
  return loadPyodide({ indexURL: PYODIDE_INDEX_URL, env: { HOME: '/home/pyodide' } }) as Promise<PyodideAPI>;
});

self.onmessage = (event: MessageEvent) => {
  const [port] = event.ports;
  if (!port) return;
  self.onmessage = null;

  port.onmessage = async (event: MessageEvent<{ id: number; request: PythonRequest }>) => {
    const { id, request } = event.data;
    setPythonCorsProxy(request.corsProxy);
    try {
      const result = await service.run(request, () => port.postMessage({ id, started: true }));
      const buffers = Object.values(result.writes).map((data) => data.buffer as ArrayBuffer);
      port.postMessage({ id, result }, { transfer: buffers });
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
  port.postMessage({ ready: true });
};
