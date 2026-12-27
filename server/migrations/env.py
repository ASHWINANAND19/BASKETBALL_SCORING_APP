from alembic import context

import app.models  # noqa: F401
from app.db import Base, UtcDateTime, engine


def render_item(kind, obj, _):
    # Migrations must not depend on application code.
    if kind == "type" and isinstance(obj, UtcDateTime):
        return "mysql.DATETIME(fsp=3)"
    return False


def run(connection) -> None:
    context.configure(
        connection=connection, target_metadata=Base.metadata, compare_type=True, render_item=render_item
    )
    with context.begin_transaction():
        context.run_migrations()


given = context.config.attributes.get("connection")
if given is not None:
    run(given)
else:
    with engine.connect() as connection:
        run(connection)
