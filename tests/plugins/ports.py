"""Run the five independent packages in an isolated NSH host and DAV server."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os, shutil, subprocess, sys, tempfile, threading

store = {}
class DAV(BaseHTTPRequestHandler):
    def reply(self, code, body=b''):
        self.send_response(code)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_PROPFIND(self):
        self.rfile.read(int(self.headers['Content-Length']))
        if self.path != '/' and self.path not in store:
            return self.reply(404)
        records = ''.join(f'<d:response><d:href>{name}</d:href></d:response>'
                          for name in store if not name.endswith('/'))
        self.reply(207, f'<d:multistatus xmlns:d="DAV:">{records}</d:multistatus>'.encode())
    def do_MKCOL(self):
        store[self.path] = b''
        self.reply(201)
    def do_GET(self):
        self.reply(200, store[self.path])
    def do_PUT(self):
        store[self.path] = self.rfile.read(int(self.headers['Content-Length']))
        self.reply(201)
    def do_DELETE(self):
        del store[self.path]
        self.reply(204)

root = Path(__file__).resolve().parents[2]
repo = Path(sys.argv[1]).resolve()
assert (repo/'sdk/echomod.d.ts').read_bytes() == (root/'src/plugins/echomod.d.ts').read_bytes()
assert (repo/'scripts/plugin.py').read_bytes() == (root/'scripts/plugin.py').read_bytes()
with ThreadingHTTPServer(('127.0.0.1',0), DAV) as server, tempfile.TemporaryDirectory(
        prefix=f'open-ports-test-{server.server_port}-'+('visual-' if os.getenv('PORTS_SCREEN') else ''), dir=root/'.local') as directory:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    dest = Path(directory)/'plugins'
    dest.mkdir()
    for path in (repo/'dist').glob('*.echomod'):
        shutil.copy(path, dest/path.name)
    flags = ' --target macos --headless' if os.getenv('PORTS_SCREEN') else ''
    subprocess.run(['make','nsh','ARGS=test -j 1 PluginPorts.test.tsx'+flags], cwd=root,
                   env=dict(os.environ,NOXUS_TEST_ROOT=directory),check=True)
    assert store == {'/Noxus/': b''}
    server.shutdown()
