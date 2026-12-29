"""Matplotlib backend that saves figures for the server to return.

plt.show() writes each open figure to $PLOT_DIR as 0, 1 and so on: a GIF if it
is animated, otherwise a PNG.
"""
import os
import re

from matplotlib import animation
from matplotlib.backend_bases import FigureManagerBase
from matplotlib.backends.backend_agg import FigureCanvasAgg

FigureCanvas = FigureCanvasAgg
FigureManager = FigureManagerBase
MAX_PLOTS = 4
MAX_FRAMES = 30  # rendering is slow; enough for a readable loop
_saved = 0
_animations = {}


_init = animation.FuncAnimation.__init__


# Patched in place: Physika imports the class before this backend loads.
def _short_init(self, fig, func, frames=None, interval=200, **kwargs):
    if isinstance(frames, int) and frames > MAX_FRAMES:
        step = -(-frames // MAX_FRAMES)
        frames = range(0, frames, step)
        interval *= step
    _init(self, fig, func, frames=frames, interval=interval, **kwargs)
    _animations[fig] = self


animation.FuncAnimation.__init__ = _short_init


def show(*args, **kwargs):
    global _saved
    from matplotlib import pyplot

    for number in pyplot.get_fignums():
        if _saved < MAX_PLOTS:
            figure = pyplot.figure(number)
            path = os.path.join(os.environ["PLOT_DIR"], str(_saved))
            for axes in figure.axes:  # keyboard hints do not apply here
                title = axes.get_title()
                axes.set_title(re.sub(r"\s*\[SPACE:.*\]", "", title))
            if figure in _animations:
                _animations[figure].save(path + ".gif", writer="pillow",
                                         dpi=70)
                os.rename(path + ".gif", path)
            else:
                figure.savefig(path, format="png", dpi=110,
                               bbox_inches="tight")
            _saved += 1
    _animations.clear()
    pyplot.close("all")
