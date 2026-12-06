'''
Load the development datasets into the dev Postgres and register them in Superset (idempotent).

Run with the dev environment up:  python3 dev/load_datasets.py
'''
import pathlib as pl
import subprocess
import sys
from typing import NamedTuple

sys.path.insert(0, str(pl.Path(__file__).parent))
from superset_api import SupersetClient  # noqa: E402  pylint: disable=wrong-import-position

DEV = pl.Path(__file__).parent
DATABASE_NAME = 'SPC dev data'
SQLALCHEMY_URI = 'postgresql+psycopg2://superset:superset@db-light:5432/superset_light'
SCHEMA = 'spc'


class Table(NamedTuple):
    '''A dev table: its column definitions (SQL) and the CSV it is loaded from.'''
    columns: str
    csv: pl.Path


TABLES = {
    'viscosity': Table('batch integer PRIMARY KEY, viscosity double precision NOT NULL, trial boolean NOT NULL',
                       DEV / 'datasets' / 'viscosity.csv'),
    'pistonrings': Table('sample integer NOT NULL, measured_at timestamp NOT NULL, diameter double precision NOT NULL, '
                         'trial boolean NOT NULL', DEV / 'datasets' / 'pistonrings.csv'),
    'orangejuice': Table('sample integer PRIMARY KEY, defective integer NOT NULL, size integer NOT NULL, '
                         'trial boolean NOT NULL', DEV / 'datasets' / 'orangejuice.csv'),
}


def load_tables() -> None:
    '''(Re)create each table in the dev Postgres and copy its CSV in, via psql in the db container.'''
    for table, spec in TABLES.items():
        sql = (f'CREATE SCHEMA IF NOT EXISTS {SCHEMA};\n'
               f'DROP TABLE IF EXISTS {SCHEMA}.{table};\n'
               f'CREATE TABLE {SCHEMA}.{table} ({spec.columns});\n'
               f'COPY {SCHEMA}.{table} FROM STDIN WITH (FORMAT csv, HEADER true);\n'
               f'{spec.csv.read_text().strip()}\n\\.\n')
        subprocess.run([str(DEV / 'compose.sh'), 'exec', '-T', 'db-light', 'psql', '-q', '-v', 'ON_ERROR_STOP=1',
                        '-U', 'superset', '-d', 'superset_light'], input=sql, text=True, check=True)
        print(f'loaded {SCHEMA}.{table} from {spec.csv.name}')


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
