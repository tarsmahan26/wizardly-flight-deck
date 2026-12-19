"""Draws every key face with Qt's SVG renderer, the engine family VSD Craft uses, and fails
on any parser warning or blank picture. Writes PNGs next to the SVGs.
   python -I qt_check.py <dir with .svg files>"""
import os
import sys

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from PySide6.QtCore import QByteArray, qInstallMessageHandler
from PySide6.QtGui import QGuiApplication, QImage, QPainter, QColor
from PySide6.QtSvg import QSvgRenderer

warnings = []
qInstallMessageHandler(lambda mode, ctx, msg: warnings.append(msg))
app = QGuiApplication(sys.argv[:1])

folder = sys.argv[1]
bad = 0
files = sorted(f for f in os.listdir(folder) if f.endswith(".svg"))
for name in files:
    data = open(os.path.join(folder, name), "rb").read()
    warnings.clear()
    r = QSvgRenderer(QByteArray(data))
    img = QImage(144, 144, QImage.Format_ARGB32)
    img.fill(QColor(255, 0, 255))
    p = QPainter(img)
    r.render(p)
    p.end()
    problems = []
    if not r.isValid():
        problems.append("invalid")
    problems += [w for w in warnings if "font" not in w.lower()]
    # Count pixels that are not the background colours: a face must draw something.
    colours = set()
    for y in range(0, 144, 3):
        for x in range(0, 144, 3):
            colours.add(img.pixel(x, y))
    if img.pixel(72, 72) == QColor(255, 0, 255).rgba():
        problems.append("centre not painted")
    if len(colours) < 3:
        problems.append(f"nearly blank ({len(colours)} colours)")
    img.save(os.path.join(folder, name[:-4] + ".qt.png"))
    if problems:
        bad += 1
        print(f"{name}: {'; '.join(problems)}")
print(f"Qt drew {len(files)} faces, {bad} with problems")
sys.exit(1 if bad else 0)
