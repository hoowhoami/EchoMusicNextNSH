"""Build fixtures with no credentials and exercise the real Noxus plugin store."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
(root / '.local').mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(prefix='open-mod-test-',dir=root / '.local') as directory:
    temp = Path(directory)
    plugin = temp / 'plugin'
    shutil.copytree(root / 'tests/plugins/now-playing', plugin, ignore=shutil.ignore_patterns('.nsh'))
    manifest = json.loads((plugin / 'manifest.json').read_text())
    source = (plugin / 'main.js').read_text()
    env = dict(os.environ, NOXUS_TEST_ROOT=directory, HOME=directory)
    for build in (1, 2, 3):
        manifest['build'] = build
        manifest['version'] = f'1.0.{build - 1}'
        (plugin / 'manifest.json').write_text(json.dumps(manifest))
        (plugin / 'main.js').write_text(source if build != 3 else 'function onEvent(){throw Error("bad build")}')
        subprocess.run([sys.executable, root / 'scripts/plugin.py', plugin, '--out', temp], env=env, check=True)
        shutil.copy(temp / manifest['id'] / str(build) / (manifest['id'] + '.echomod'), temp / f'{build}.echomod')
    subprocess.run(['make', 'nsh', 'ARGS=test -j 1 PluginInstall.test.tsx'], cwd=root,
                   env=dict(os.environ, NOXUS_TEST_ROOT=directory), check=True)
