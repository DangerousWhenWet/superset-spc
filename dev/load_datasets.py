'''
Load the development datasets into the dev Postgres and register them in Superset (idempotent).

Run with the dev environment up:  python3 dev/load_datasets.py

For another Superset (e.g. the example deployment in deploy/), point it at that Postgres; SUPERSET_URL and friends
(see superset_api.py) select the Superset instance:
    SPC_PSQL    command running psql on the database to load (default: psql in the dev db-light container)
    SPC_DATA_URI  SQLAlchemy URI Superset connects to it with (default: the dev database, as seen from Superset)
'''
import datetime as dt
import os
import pathlib as pl
import random
import shlex
import subprocess
import sys
from typing import Callable, NamedTuple, Optional, Tuple, Union

sys.path.insert(0, str(pl.Path(__file__).parent))
from superset_api import SupersetClient  # noqa: E402  pylint: disable=wrong-import-position

DEV = pl.Path(__file__).parent
DATABASE_NAME = 'SPC dev data'
SQLALCHEMY_URI = os.environ.get('SPC_DATA_URI', 'postgresql+psycopg2://superset:superset@db-light:5432/superset_light')
PSQL = shlex.split(os.environ.get('SPC_PSQL', f'{DEV / "compose.sh"} exec -T db-light psql -U superset -d superset_light'))
SCHEMA = 'spc'


class Table(NamedTuple):
    '''A dev table: its column definitions (SQL) and the CSV it is loaded from, or a function that makes the CSV.'''
    columns: str
    csv: Union[pl.Path, Callable[[], str]]


KINDS = {  # measurement kind: mean, standard deviation, spec limits in standard deviations from the mean
    'thickness': (2.50, 0.010, (-4.5, 4.5)),
    'width': (10.00, 0.020, (-4.0, 4.0)),
    'diameter': (74.00, 0.005, (-5.0, 5.0)),
    'flatness': (0.050, 0.004, (None, 5.0)),
    'gap': (1.20, 0.030, None),
}
SHIFTED, OUTLIER, TREND = {3, 17, 29}, 8, 41
#: a spec revision: from this unit on, the width spec limits are at +/- 3.5 sd (before: 4.0)
REVISION_UNIT, REVISED_WIDTH_SPEC = 300, (-3.5, 3.5)


def _limit(mean: float, sd: float, multiple: Optional[float]) -> str:
    return '' if multiple is None else f'{mean + multiple * sd:.4f}'


def _spec_limits(kind: str, unit: int) -> Tuple[str, str]:
    '''(LSL, USL) of a unit, as CSV text (empty: no limit): the spec of its kind, revised for width from REVISION_UNIT.'''
    mean, sd, spec = KINDS[kind]
    if kind == 'width' and unit >= REVISION_UNIT:
        spec = REVISED_WIDTH_SPEC
    low, high = spec or (None, None)
    return _limit(mean, sd, low), _limit(mean, sd, high)


def measurements_csv(units: int = 500) -> str:
    '''
    50 measurements (5 kinds at 10 reference points) of the same units, one row per measured value, as a test stand
    writes them. Measurements 3, 17 and 29 (by position) shift by 2 sd for the last 15 units, 8 has one outlier near
    the end, and 41 drifts over the last 20. The first 100 units are the trial. Flatness has only an upper spec limit,
    gap has none. The width spec is tightened from unit 300 on (a spec revision).
    '''
    rng = random.Random(42)
    start = dt.datetime(2026, 1, 1)
    lines = ['measurement,serial,measured_at,value,lsl,usl,trial']
    names = [(kind, refpoint) for kind in KINDS for refpoint in 'ABCDEFGHIJ']
    for index, (kind, refpoint) in enumerate(names):
        mean, sd, _ = KINDS[kind]
        for unit in range(units):
            lsl, usl = _spec_limits(kind, unit)
            value = rng.gauss(mean, sd)
            if index in SHIFTED and unit >= units - 15:
                value += 2 * sd
            if index == OUTLIER and unit == units - 10:
                value += 4.5 * sd
            if index == TREND and unit >= units - 20:
                value += 0.15 * sd * (unit - units + 21)
            lines.append(f'{kind}_{refpoint},SN{unit + 1:05d},{start + dt.timedelta(hours=unit):%Y-%m-%d %H:%M:%S},'
                         f'{value:.5f},{lsl},{usl},{"true" if unit < 100 else "false"}')
    return '\n'.join(lines)


TABLES = {
    'viscosity': Table('batch integer PRIMARY KEY, viscosity double precision NOT NULL, trial boolean NOT NULL',
                       DEV / 'datasets' / 'viscosity.csv'),
    'pistonrings': Table('sample integer NOT NULL, measured_at timestamp NOT NULL, diameter double precision NOT NULL, '
                         'trial boolean NOT NULL', DEV / 'datasets' / 'pistonrings.csv'),
    'orangejuice': Table('sample integer PRIMARY KEY, defective integer NOT NULL, size integer NOT NULL, '
                         'trial boolean NOT NULL', DEV / 'datasets' / 'orangejuice.csv'),
    'measurements': Table('measurement text NOT NULL, serial text NOT NULL, measured_at timestamp NOT NULL, '
                          'value double precision NOT NULL, lsl double precision, usl double precision, '
                          'trial boolean NOT NULL', measurements_csv),
}


def load_tables() -> None:
    '''(Re)create each table in the dev Postgres and copy its CSV in, via psql in the database container.'''
    for table, spec in TABLES.items():
        if callable(spec.csv):
            csv, source = spec.csv(), f'{spec.csv.__name__}()'
        else:
            csv, source = spec.csv.read_text(), spec.csv.name
        sql = (f'CREATE SCHEMA IF NOT EXISTS {SCHEMA};\n'
               f'DROP TABLE IF EXISTS {SCHEMA}.{table};\n'
               f'CREATE TABLE {SCHEMA}.{table} ({spec.columns});\n'
               f'COPY {SCHEMA}.{table} FROM STDIN WITH (FORMAT csv, HEADER true);\n'
               f'{csv.strip()}\n\\.\n')
        subprocess.run([*PSQL, '-q', '-v', 'ON_ERROR_STOP=1'], input=sql, text=True, check=True)
        print(f'loaded {SCHEMA}.{table} from {source}')


def register(client: SupersetClient) -> None:
    '''Ensure the database connection and one dataset per table exist in Superset.'''
    database = client.find('database', database_name=DATABASE_NAME)
    if database is None:
        database = client.request('POST', '/api/v1/database/', {
            'database_name': DATABASE_NAME, 'sqlalchemy_uri': SQLALCHEMY_URI, 'expose_in_sqllab': True})
        database = {'id': database['id']}
    print(f'database {DATABASE_NAME!r}: id {database["id"]}')

    for table in TABLES:
        dataset = client.find('dataset', table_name=table)
        if dataset is None:
            dataset = client.request('POST', '/api/v1/dataset/',
                                     {'database': database['id'], 'schema': SCHEMA, 'table_name': table})
        print(f'dataset {SCHEMA}.{table}: id {dataset["id"]}')


if __name__ == '__main__':
    load_tables()
    register(SupersetClient())
