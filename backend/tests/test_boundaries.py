"""Boundary checks: backend uses vulnscanner only through its public API."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
import vulnscanner

SRC = Path(__file__).resolve().parents[1] / "src" / "vulnscanner_api"
MODULES = sorted(SRC.rglob("*.py"))


def rel(p: Path) -> str:
    return p.relative_to(SRC).as_posix()


def tree(p: Path) -> ast.AST:
    return ast.parse(p.read_text(encoding="utf-8"))


def imports(t: ast.AST) -> set[str]:
    out: set[str] = set()
    for node in ast.walk(t):
        if isinstance(node, ast.Import):
            out |= {a.name for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            out.add(node.module)
    return out


def vulnscanner_names(t: ast.AST) -> set[str]:
    return {
        a.name
        for node in ast.walk(t)
        if isinstance(node, ast.ImportFrom) and node.level == 0 and node.module == "vulnscanner"
        for a in node.names
    }


@pytest.mark.parametrize("path", MODULES, ids=rel)
def test_only_public_vulnscanner_api(path: Path) -> None:
    for mod in imports(tree(path)):
        if mod.split(".")[0] == "vulnscanner":
            assert mod in {"vulnscanner", "vulnscanner.reports"}, f"{rel(path)} imports internal module {mod}"
    private = vulnscanner_names(tree(path)) - set(vulnscanner.__all__)
    assert not private, f"{rel(path)} imports {private} from vulnscanner: not in vulnscanner.__all__"
