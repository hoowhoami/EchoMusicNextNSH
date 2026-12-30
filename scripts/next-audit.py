"""Check the upstream inventory, independently of the vendored Rust revision."""
import re
import subprocess
import sys
from pathlib import Path

root = Path(sys.argv[1])
plan = Path("docs/next-parity.md").read_text()
baseline = re.search(r"界面基准 `([a-f0-9]{40})`", plan)
if not baseline:
    sys.exit("请在对照清单中记录界面基准的完整提交号")
modules = root / "modules/EchoMusic"
if not modules.is_dir():
    sys.exit("请用 NEXT=/path/to/EchoMusicNext 指定仓库")
files = set(re.findall(r"`([\w/-]+/[\w-]+\.(?:qml|cpp))`", plan))
pages = {p.relative_to(modules).as_posix() for p in modules.rglob("*Page.qml")}
stale = {name for name in files if not (modules / name).is_file()}
unknown = {p.name for p in modules.iterdir() if p.is_dir()} - {p.split("/")[0] for p in files}
registry = Path("docs/controls-parity.md").read_text()
control_dir = modules / "Controls"
controls = {p.stem for p in control_dir.glob("*.qml")}
native = {p.name for p in control_dir.glob("*.cpp")}
native.update(p.name for p in control_dir.glob("*.h") if not p.with_suffix(".cpp").exists())
native_refs = set(re.findall(r"`(\w+\.(?:cpp|h))`", registry))
control_refs = set(re.findall(r"`(Echo\w+)`", registry))
card_refs = set(re.findall(r"`([\w/-]+/[\w-]+Card\.qml)`", registry))
cards = {p.relative_to(modules).as_posix() for p in modules.rglob("*Card.qml")}
invalid = False
for name, actual, recorded in (
    ("页面", pages, {path for path in files if path.endswith("Page.qml")}),
    ("基础组件", controls, control_refs),
    ("底层支持", native, native_refs),
    ("业务卡片", cards, card_refs),
):
    print(f"Next {name}清单覆盖 {len(actual & recorded)}/{len(actual)}，仅检查文件映射", flush=True)
    for path in sorted(actual - recorded):
        print(f"待归类{name}", path, flush=True)
        invalid = True
    for path in sorted(recorded - actual):
        print(f"{name}引用已失效", path, flush=True)
        invalid = True
for label, paths in (("待归类模块", unknown), ("引用已失效", stale)):
    for path in sorted(paths):
        print(label, path, flush=True)
        invalid = True
subprocess.run(
    ["git", "-C", root, "diff", "--stat", baseline.group(1), "--",
     "modules/EchoMusic", "services", "crates", "CHANGELOG.md"],
    check=True,
)
sys.exit(invalid)
