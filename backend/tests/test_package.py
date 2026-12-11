'''Packaging details the build does not check by itself.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import importlib.util
import json
import pathlib as pl
import re

import pytest

import superset_spc
from superset_spc import mcp

BACKEND = pl.Path(__file__).parents[1]


def test_license_copy_matches_the_repo_root():
    # backend/ is the Python project, and setuptools only packages license files inside it, hence the copy
    root_license = BACKEND.parent / 'LICENSE'
    if not root_license.is_file():
        pytest.skip('not in a repo checkout (e.g. testing an unpacked sdist)')
    assert (BACKEND / 'LICENSE').read_bytes() == root_license.read_bytes()


# the patterns of superset_core.extensions.constants (Superset 7.0), which Superset checks the manifest against
PUBLISHER_OR_NAME = r'^[a-z]([a-z0-9]*(-[a-z0-9]+)*)?$'
VERSION = r'^\d+\.\d+\.\d+$'


def test_the_extension_bundle_is_valid():
    dist = pl.Path(mcp.EXTENSION_DIR) / 'dist'
    manifest = json.loads((dist / 'manifest.json').read_text())
    assert re.match(PUBLISHER_OR_NAME, manifest['publisher']) and re.match(PUBLISHER_OR_NAME, manifest['name'])
    assert re.match(VERSION, manifest['version'])
    # the manifest takes no pre-release suffix: 0.5.0.dev0 is 0.5.0
    assert manifest['version'] == re.match(r'\d+\.\d+\.\d+', superset_spc.__version__).group()
    entrypoint = dist / 'backend' / 'src' / f"{manifest['backend']['entrypoint']}.py"
    assert entrypoint.is_file()
    # Superset makes the entrypoint's parent packages empty modules: a dotted name would hide superset_spc
    assert '.' not in manifest['backend']['entrypoint']
    assert 'register()' in entrypoint.read_text()


def test_register_does_nothing_without_fastmcp(monkeypatch):
    real = importlib.util.find_spec
    monkeypatch.setattr(importlib.util, 'find_spec', lambda name, *a: None if name == 'fastmcp' else real(name, *a))
    assert not mcp.register()
