// Built against the reference tree. Only its elapsed-time source is replaced.
#include "LyricClock.h"
#include "LyricLine.h"
#include "LyricSpring.h"
#include <QEasingCurve>
#include <QGuiApplication>
#include <QQmlComponent>
#include <QQmlEngine>
#include <QQuickItem>
#include <cstdio>

namespace EchoMusic {
class LyricLineTestAccess {
public:
    static void run(int hz, int interval) {
        TestTimer::now = 0;
        LyricSpring arrival, scale, out, scroll, linear;
        LyricClock clock;
        clock.observe(2350, true, 1, true);
        clock.observe(2000, true, 1);
        arrival.snap(1);
        arrival.retarget(0, interval, 0, true);
        scale.snap(97);
        scale.retargetScale(100, true);
        out.snap(100);
        out.retargetScale(97, true);
        scroll.snap(74);
        scroll.retarget(0, interval, 98, true);
        linear.snap(74);
        linear.retarget(0, interval, 0, false);

        // Hold advances constant to isolate the sweep and transforms from shaping.
        LyricLine line;
        line.m_font.setPixelSize(41);
        line.m_current = true;
        line.m_hasWordTiming = true;
        line.m_sweep = {{{0, 2, 0, 1300}, 82}, {{2, 3, 1450, 1400}, 82}};
        LyricLine::Fragment f{};
        f.word = {2, 3, 1450, 1400};
        f.emphasis = true;
        f.character = 1;
        f.characters = 3;
        f.last = true;
        QEasingCurve h(QEasingCurve::BezierSpline), b(QEasingCurve::BezierSpline);
        h.addCubicBezierSegment({0, 0}, {.58, 1}, {1, 1});
        b.addCubicBezierSegment({.25, .1}, {.25, 1}, {1, 1});
        for (int i = 0; i <= 3 * hz; ++i) {
            const auto ms = qRound(i * 1000. / hz);
            TestTimer::now = ms;
            arrival.advance();
            scale.advance();
            out.advance();
            scroll.advance();
            linear.advance();
            line.m_time = ms;
            const double highlight = h.valueForProgress(qMin(1., ms / 300.));
            line.m_highlightAmount = highlight;
            const auto pose = line.pose(f);
            printf("[%d,%d,%d", hz, interval, ms);
            for (double v : {arrival.value(), scale.value()/100, out.value()/100,
                             scroll.value(), linear.value(), highlight,
                             1 - h.valueForProgress(qMin(1., ms/450.)),
                             1.6 * (1 - b.valueForProgress(qMin(1., ms/400.))),
                             pose.edge, pose.lift, pose.scale, pose.push, pose.halo,
                             clock.sample()/1000})
                printf(",%.13g", v);
            puts("],");
        }
    }
};
}
int main(int argc, char **argv) {
    QGuiApplication app(argc, argv);
    for (int rate : {60, 120})
        for (int interval : {0, 320, 1200})
            EchoMusic::LyricLineTestAccess::run(rate, interval);
    QQmlEngine engine;
    QQmlComponent component(&engine, QUrl::fromLocalFile(QCoreApplication::applicationDirPath()+"/Dust.qml"));
    std::unique_ptr<QObject> wall(component.create());
    if (!wall) {
        qWarning() << component.errors();
        return 1;
    }
    auto *particle = qobject_cast<QQuickItem *>(wall.get())->childItems().first();
    puts("DUST");
    for (int hz : {60, 120}) {
        const int w = hz == 60 ? 1200 : 1920, h = hz == 60 ? 800 : 1080;
        wall->setProperty("width", w);
        wall->setProperty("height", h);
        for (int index : {0, 13, 99}) {
            particle->setProperty("index", index);
            for (int frame = 0; frame <= hz * 3; ++frame) {
                double seconds = double(frame) / hz;
                wall->setProperty("elapsed", seconds);
                printf("[%d,%d,%d,%.16g,%.16g,%.16g,%.16g,%.16g,%.16g],\n",
                       index, w, h, seconds, particle->x(), particle->y(),
                       particle->width(), particle->height(), particle->opacity());
            }
        }
    }
}
