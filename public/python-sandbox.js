// Starts Shakespeare's Python worker in this page's opaque origin (see
// python-sandbox.html). Shakespeare sends the worker's code and a MessagePort;
// the worker talks to Shakespeare over the port, and this page only reports
// when the worker fails.
addEventListener('message', function (event) {
  if (event.source !== parent || !event.data || event.data.type !== 'python-sandbox:start') return;
  var port = event.ports[0];
  if (!port || typeof event.data.source !== 'string') return;

  function fail(message) {
    parent.postMessage({ type: 'python-sandbox:error', message: String(message) }, '*');
  }

  try {
    // Pyodide needs a module worker. In an opaque origin, Chrome won't start
    // one from a blob: URL, but every browser starts one from a data: URL.
    var url = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(event.data.source);
    var worker = new Worker(url, { type: 'module' });
    worker.onerror = function (error) {
      error.preventDefault();
      fail(error.message || 'python worker crashed');
    };
    worker.postMessage({ type: 'python-sandbox:port' }, [port]);
  } catch (error) {
    fail(error && error.message ? error.message : error);
  }
});
