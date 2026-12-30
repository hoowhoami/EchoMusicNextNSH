"""Compile the local Next lyric renderer against a deterministic time source."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
source = Path(sys.argv[1]).resolve() / "modules/EchoMusic/Playback"

def menu_frames(work):
    # Compile only Next's geometry calculations. Never start its status host.
    path = Path(sys.argv[1]).resolve() / "services/platform/MacMenuBarLyric.mm"
    text = path.read_text()
    try:
        start = text.index("struct Span\n{")
        end = text.index("} // namespace", text.index("CGFloat wordCursor(", start))
        leg = text.index("const auto leg = overflow / 28.", end)
        finish = text.index(";", text.index("shift = phase", leg)) + 1
    except ValueError:
        sys.exit("请重新核对 Next 菜单栏歌词的逐字与滚动算法")
    motion = text[leg:finish].replace("lineAge.elapsed()", "elapsed")
    (work / "MenuReference.h").write_text(text[start:end] + """
double referenceShift(double overflow, int elapsed) {
    double shift = 0;
""" + motion + """
    return shift;
}
""")
    subprocess.run(["clang++", "-std=c++20", "-fobjc-arc", "-fblocks", "-I", work,
                    root / "tests/qt/MenuBarFrames.mm", "-framework", "AppKit",
                    "-framework", "CoreText", "-framework", "CoreGraphics",
                    "-framework", "QuartzCore", "-o", work / "menu-frames"], check=True)
    subprocess.run([work / "menu-frames"], cwd=work, check=True)


with tempfile.TemporaryDirectory(prefix="noxus-frames-") as tmp:
    work = Path(tmp)
    if sys.platform == "darwin":
        menu_frames(work)
    # Keep the original QML bindings, replacing only the Repeater's input.
    wallpaper = (source.parent / "Shell/LyricWallpaper.qml").read_text()
    try:
        dust = wallpaper.index("delegate: Rectangle {", wallpaper.index("wall.prefs.dust : 0"))
        end = wallpaper.index("\n            }", dust)
    except ValueError:
        sys.exit("请重新核对 Next 壁纸浮尘组件")
    (work / "Dust.qml").write_text("""import QtQuick
Item {
    id: wall
    property real elapsed: 0
    property color ink: "white"
    Rectangle {
        index: 0
""" + wallpaper[wallpaper.index("\n", dust):end] + """
    }
}
""")
    (work / "ClockFixture.h").write_text("""#pragma once
#include <QtGlobal>
struct TestTimer {
    static inline qint64 now = 0;
    void start() {}
    qint64 elapsed() const { return now; }
    qint64 nsecsElapsed() const { return now * 1000000; }
};
""")
    for name in ["LyricSpring", "LyricClock", "LyricLine", "LyricMaterial"]:
        for suffix in [".h", ".cpp"]:
            filename = name + suffix
            text = (source / filename).read_text()
            if name in ("LyricClock", "LyricSpring") and suffix == ".h":
                if "QElapsedTimer m_clock" not in text:
                    sys.exit(f"请重新核对 {name} 的时钟接口")
                text = text.replace("#include <QElapsedTimer>", '#include "ClockFixture.h"')
                text = text.replace("QElapsedTimer m_clock", "TestTimer m_clock")
            (work / filename).write_text(text)
    (work / "LyricFrames.cpp").write_bytes((root / "tests/qt/LyricFrames.cpp").read_bytes())
    (work / "frames.pro").write_text("""QT += quick gui core qml
CONFIG += console c++20
CONFIG -= app_bundle
TARGET = qt-frames
SOURCES = LyricFrames.cpp LyricSpring.cpp LyricClock.cpp LyricLine.cpp LyricMaterial.cpp
HEADERS = LyricSpring.h LyricClock.h LyricLine.h
""")
    subprocess.run(["qmake", "frames.pro"], cwd=work, check=True)
    subprocess.run(["make", "-s", "-j4"], cwd=work, check=True)
    frames = subprocess.check_output([work / "qt-frames"], cwd=work,
                                     env={**os.environ, "QT_QPA_PLATFORM": "offscreen"}, text=True)
    frames, particles = frames.split("DUST\n")
    with tempfile.NamedTemporaryFile("w", dir=root, prefix="QtFrames", suffix=".test.tsx") as test:
        test.write("import {compare, compareDust} from './tests/qt/compareFrames'\ncompare([\n")
        test.write(frames)
        test.write("])\ncompareDust([\n")
        test.write(particles)
        test.write("])\n")
        test.flush()
        subprocess.run(["make", "nsh", f"ARGS=test {Path(test.name).name}"], cwd=root,
                       env={**os.environ, "NOXUS_TEST_ROOT": tmp}, check=True)
