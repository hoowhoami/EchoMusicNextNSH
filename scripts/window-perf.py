"""Summarize one or more NSH macOS window benchmark logs."""
import json
import re
import sys
from pathlib import Path
from statistics import median


def summarize(log):
    covers = re.findall(r"BENCH covers (\d+) (\d+) (\d+)", log)
    feeds = dict(re.findall(r"BENCH feed (\S+) (\d+)", log))
    if feeds or (covers and int(covers[0][0])):
        if not all(int(feeds.get(key, 0)) for key in ("daily", "style")) or len(covers) != 2:
            raise ValueError("在线推荐或封面记录不完整，请检查网络和测试日志")
        unique, loaded, errors = covers[-1]
        print(f"每日推荐 {feeds['daily']} 首，风格推荐 {feeds['style']} 首，"
              f"封面 {unique} 个地址，加载回调 {covers[0][1]} → {loaded} 次，失败 {errors} 次")
    stalls = re.search(r"BENCH stalls (\[.*\])", log)
    if stalls:
        events = json.loads(stalls[1])
        near = sum(abs(event[3] - 732) <= 8 for event in events)
        print(f"缩放动画回调间隔超过 35 ms 共 {len(events)} 次，其中内容区 732 ± 8 pt 内 {near} 次")
        if events:
            at, gap, window, content, *_ = max(events, key=lambda event: event[1])
            print(f"最长间隔 {gap} ms，出现在第 {at} ms，窗口宽 {window} pt，内容区宽 {content} pt")
    parts = re.split(r"BENCH (?:begin sidebar|begin resize|end resize)", log)
    if len(parts) != 4:
        raise ValueError("缺少测试阶段记录")
    _, sidebar, resize, end = parts
    if not re.match(r" \d+ \{.*?\} [1-9]\d*", end):
        raise ValueError("窗口大小没有变化")
    result = {}
    for direction, label in (("close", "折叠"), ("open", "展开")):
        groups = [json.loads(s) for s in re.findall(r"BENCH sidebar " + direction + r" \d+ (\[.*\])", sidebar)]
        gaps = [b[0] - a[0] for group in groups for a, b in zip(group, group[1:])]
        if len(groups) != 6 or not gaps:
            raise ValueError(label + "没有足够的宽度变化记录")
        result[label] = [median(map(len, groups)), median(gaps), max(gaps)]

    for phase, label in ((sidebar, "侧栏"), (resize, "缩放")):
        # The first one-second report straddles the previous phase.
        lines = [line for line in phase.splitlines() if "nsh::fps fps " in line][1:]
        if len(lines) < 2:
            raise ValueError("缺少 nsh::fps 记录")
        rows = []
        for line in lines:
            def field(key, index=0):
                value = line.split(" " + key + " ", 1)[1].split()[0]
                return float(value.rstrip("%").split("/")[index])

            rows.append([field("fps"), field("fps", 1), field("frame", 2),
                         field("over"), field("drain", 2), field("items")])
        result[label] = [median(col) for col in zip(*rows)] + [min(row[0] for row in rows)]
    return result


runs = [summarize(Path(path).read_text()) for path in sys.argv[1:]]
print(f"{len(runs)} 轮实测，按轮取中位数，极值保留全部样本")
for label in ("折叠", "展开", "侧栏", "缩放"):
    values = list(zip(*(run[label] for run in runs)))
    if label in ("折叠", "展开"):
        print(f"{label}  每次宽度更新 {median(values[0]):g} 次，间隔 {median(values[1]):g} ms，"
              f"最长 {max(values[2])} ms")
    else:
        fps, hz, frame, over, drain, items = map(median, values[:-1])
        print(f"{label}  {fps:g} FPS @ {hz:g} Hz，最低 {min(values[-1]):g} FPS，"
              f"帧耗时 P95 {frame:.2f} ms，超预算 {over:g}%，"
              f"主线程应用更新 P95 {drain:.2f} ms，每次提交 {items:g} 项")
