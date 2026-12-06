'''Packaging details the build does not check by itself.'''
# pylint: disable=missing-function-docstring  # test names are the documentation
import pathlib as pl

import pytest

BACKEND = pl.Path(__file__).parents[1]


def test_license_copy_matches_the_repo_root():
    # backend/ is the Python project, and setuptools only packages license files inside it, hence the copy
    root_license = BACKEND.parent / 'LICENSE'
    if not root_license.is_file():
        pytest.skip('not in a repo checkout (e.g. testing an unpacked sdist)')
    assert (BACKEND / 'LICENSE').read_bytes() == root_license.read_bytes()
