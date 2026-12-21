import os
import time

import psycopg
from psycopg.rows import dict_row


def connect() -> psycopg.Connection:
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, autocommit=True)


def init(schema: str, attempts: int = 30) -> None:
    """Create the schema, waiting for Postgres to accept connections."""
    for i in range(1, attempts + 1):
        try:
            with connect() as conn:
                conn.execute(schema)
            return
        except psycopg.OperationalError:
            if i == attempts:
                raise
            time.sleep(2)
