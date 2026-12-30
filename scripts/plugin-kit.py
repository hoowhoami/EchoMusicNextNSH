"""Create a standalone developer kit and check it from a clean directory."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
out = root / 'build/plugins'
out.mkdir(parents=True, exist_ok=True)
kit = out / 'Noxus-Plugin-Kit.zip'
files = [
    'LICENSE',
    'scripts/plugin.py',
    'docs/plugin-system.md',
    'src/plugins/echomod.d.ts',
    'tests/plugins/now-playing/manifest.json',
    'tests/plugins/now-playing/main.js',
]
with zipfile.ZipFile(kit, 'w', zipfile.ZIP_DEFLATED) as archive:
    for name in files:
        archive.write(root / name, name)
    archive.writestr('README.md', '# Noxus 插件开发包\n\n运行 `python3 scripts/plugin.py tests/plugins/now-playing`。\n\n[开发、安装和发布指南](docs/plugin-system.md)\n')
with tempfile.TemporaryDirectory() as directory:
    with zipfile.ZipFile(kit) as archive:
        archive.extractall(directory)
    subprocess.run([sys.executable, 'scripts/plugin.py', 'tests/plugins/now-playing'],
                   cwd=directory, check=True, env=dict(os.environ, HOME=directory))
    sample = next(Path(directory, 'build/plugins').glob('*/*/*.echomod'))
    if sample.read_bytes() != (root / sample.relative_to(directory)).read_bytes():
        raise RuntimeError('Plugin in the standalone kit differs from the workspace build')
print(kit)
