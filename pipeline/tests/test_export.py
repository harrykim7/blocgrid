"""The page works out answers in JavaScript. It must agree with Python on every country."""
import json
import re
import subprocess
from datetime import date

import pytest

from pipeline.categories import load_all, state
from pipeline.export import export
from pipeline.roster import ROOT, load_roster


@pytest.fixture(scope="module")
def data_js(tmp_path_factory):
    path = tmp_path_factory.mktemp("play") / "data.js"
    export({iso: 1000 for iso in load_roster()}, path)
    return path


@pytest.mark.parametrize("day", [date(2026, 12, 23), date(2027, 1, 12), date(2027, 7, 1)])
def test_page_and_python_agree_on_every_state(data_js, day):
    script = f"""
      const Game = require({json.dumps(str(ROOT / "play/game.js"))});
      const world = Game.prepare(require({json.dumps(str(data_js))}), "{day}");
      const out = {{}};
      for (const id in world.cats) {{
        out[id] = {{}};
        for (const iso in world.countries) out[id][iso] = Game.stateOf(world.cats[id], iso);
      }}
      console.log(JSON.stringify(out));"""
    run = subprocess.run(["node", "-e", script], capture_output=True, text=True)
    assert run.returncode == 0, run.stderr
    assert json.loads(run.stdout) == {
        c.id: {iso: state(c, iso, day) for iso in load_roster()}
        for c in load_all().values() if c.playable}


def test_committed_page_data_is_up_to_date(tmp_path):
    committed = (ROOT / "play/data.js").read_text(encoding="utf-8")
    first = committed.splitlines()[0].removeprefix("var DATA=").removesuffix(";")
    views = {i: c["views"] for i, c in json.loads(first)["countries"].items()}
    path = tmp_path / "data.js"
    export(views, path)
    assert path.read_text(encoding="utf-8") == committed, "run: python -m pipeline.cli export"


def test_the_game_is_one_file_that_needs_nothing_else():
    page = (ROOT / "play/blocgrid.html").read_text(encoding="utf-8")
    assert "<script src" not in page
    assert re.findall(r"<link[^>]*href=\"(?!data:)", page) == []  # the tab icon is built in
    for name in ("data.js", "flags.js", "game.js", "page.js"):
        assert (ROOT / "play" / name).read_text(encoding="utf-8") in page, \
            "run: python -m pipeline.cli export"
    assert page.count("</script>") == 4
    assert re.findall(r"url\((?!data:)", page) == []
