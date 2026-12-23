"""Category files: who belongs, since when, and which cases are disputed."""
import re
from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path
from typing import Literal

import yaml

from pipeline.roster import ROOT, load_roster

CATEGORY_DIR = ROOT / "data/categories"
FAMILIES = {"bloc", "law", "un", "security", "regime", "diplomacy", "history",
            "economy", "geography", "society", "people", "language"}
REQUIRED = {"id", "label", "family", "rule", "source", "review_by"}
OPTIONAL = {"headline", "members", "contested", "unknown", "complement_of", "notes",
            "playable"}
State = Literal["yes", "no", "contested", "unknown"]


class CategoryError(ValueError):
    """A category file that must not be used. The message names the file."""


@dataclass(frozen=True)
class Span:
    iso: str
    start: date
    end: date  # exclusive
    note: str = ""

    def covers(self, on: date) -> bool:
        return self.start <= on < self.end


@dataclass(frozen=True)
class Category:
    id: str
    label: str
    family: str
    headline: bool
    rule: str
    source: dict
    review_by: date
    members: tuple[Span, ...]
    contested: tuple[Span, ...]
    unknown: frozenset[str]
    complement_of: str | None = None
    notes: str = ""
    playable: bool = True  # False for lists that only feed a complement


class _Loader(yaml.SafeLoader):
    """SafeLoader that reads NO as Norway: only true/false are booleans."""


_Loader.yaml_implicit_resolvers = {
    ch: [(tag, rx) for tag, rx in rules if tag != "tag:yaml.org,2002:bool"]
    for ch, rules in yaml.SafeLoader.yaml_implicit_resolvers.items()}
_Loader.add_implicit_resolver(
    "tag:yaml.org,2002:bool", re.compile(r"^(?:true|false)$"), list("tf"))


def load_category(path: Path) -> Category:
    path = Path(path)

    def fail(why: str):
        raise CategoryError(f"{path.name}: {why}")

    try:
        raw = yaml.load(path.read_text(encoding="utf-8"), Loader=_Loader)
    except (yaml.YAMLError, ValueError) as e:
        fail(f"not valid YAML: {e}")
    if not isinstance(raw, dict):
        fail("must be a mapping")
    if missing := sorted(k for k in REQUIRED if not raw.get(k)):
        fail(f"missing {', '.join(missing)}")
    if extra := sorted(set(raw) - REQUIRED - OPTIONAL):
        fail(f"unexpected {', '.join(extra)}")
    if raw["id"] != path.stem:
        fail(f"id {raw['id']!r} does not match the file name")
    if raw["family"] not in FAMILIES:
        fail(f"unknown family {raw['family']!r}")
    if type(raw["review_by"]) is not date:
        fail("review_by must be a date")
    source = raw["source"]
    if not isinstance(source, dict) or any(
            not source.get(k) for k in ("name", "url", "licence", "accessed")):
        fail("source needs name, url, licence and accessed")
    if type(source["accessed"]) is not date:
        fail("source.accessed must be a date")

    def spans(key: str, need_note: bool) -> tuple[Span, ...]:
        out = []
        for row in raw.get(key) or []:
            row = {"iso": row} if isinstance(row, str) else row
            if not isinstance(row, dict) or set(row) - {"iso", "from", "to", "note"}:
                fail(f"bad {key} entry {row!r}")
            span = Span(row.get("iso"), row.get("from", date.min),
                        row.get("to", date.max), row.get("note", ""))
            if span.iso not in load_roster():
                fail(f"unknown ISO code {span.iso!r} in {key}")
            if type(span.start) is not date or type(span.end) is not date:
                fail(f"{span.iso}: from and to must be dates")
            if span.end <= span.start:
                fail(f"{span.iso}: 'to' is not after 'from'")
            if need_note and not span.note:
                fail(f"{span.iso}: a contested case needs a note")
            out.append(span)
        return tuple(out)

    common = dict(id=raw["id"], label=raw["label"], family=raw["family"],
                  headline=raw.get("headline", False), rule=raw["rule"],
                  source=source, review_by=raw["review_by"],
                  notes=raw.get("notes", ""), playable=raw.get("playable", True))
    if base_id := raw.get("complement_of"):
        if any(k in raw for k in ("members", "contested", "unknown")):
            fail("a complement takes its countries from the base category")
        base_path = path.parent / f"{base_id}.yaml"
        if not base_path.exists():
            fail(f"complement_of {base_id!r} does not exist")
        base = load_category(base_path)
        if base.complement_of:
            fail("a complement cannot point at another complement")
        return replace(base, **common, complement_of=base_id)

    if "members" not in raw:
        fail("missing members")
    members_, contested = spans("members", False), spans("contested", True)
    unknown = raw.get("unknown") or []
    if bad := [i for i in unknown if i not in load_roster()]:
        fail(f"unknown ISO code {bad[0]!r} in unknown")
    seen: dict[str, list[Span]] = {}
    for s in [*members_, *contested, *(Span(i, date.min, date.max) for i in unknown)]:
        for t in seen.setdefault(s.iso, []):
            if s.start < t.end and t.start < s.end:
                fail(f"{s.iso} is listed twice for overlapping dates")
        seen[s.iso].append(s)
    return Category(**common, members=members_, contested=contested,
                    unknown=frozenset(unknown))


def load_all(folder: Path = CATEGORY_DIR) -> dict[str, Category]:
    return {p.stem: load_category(p) for p in sorted(folder.glob("*.yaml"))}


def state(cat: Category, iso: str, on: date) -> State:
    if iso not in load_roster():
        raise KeyError(iso)
    if iso in cat.unknown:
        return "unknown"
    if any(s.iso == iso and s.covers(on) for s in cat.contested):
        return "contested"
    inside = any(s.iso == iso and s.covers(on) for s in cat.members)
    return "yes" if inside != bool(cat.complement_of) else "no"


def note(cat: Category, iso: str, on: date) -> str:
    return next((s.note for s in cat.contested if s.iso == iso and s.covers(on)), "")


def members(cat: Category, on: date) -> set[str]:
    return {i for i in load_roster() if state(cat, i, on) == "yes"}
