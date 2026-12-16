"""Database defaults that must work independently of the application."""

from django.db.models import Func, UUIDField


class RandomPublicID(Func):
    """Generate an RFC UUIDv4 in the database when an insert omits the ID."""

    function = "GEN_RANDOM_UUID"
    arity = 0
    output_field = UUIDField()

    def as_sqlite(self, compiler, connection, **extra_context):
        # SQLite stores UUIDs as 32 hex characters. Set the version and variant bits.
        return super().as_sql(
            compiler,
            connection,
            template=(
                "LOWER(HEX(RANDOMBLOB(6)) || '4' || SUBSTR(HEX(RANDOMBLOB(2)), 2) || "
                "SUBSTR('89AB', (RANDOM() & 3) + 1, 1) || SUBSTR(HEX(RANDOMBLOB(8)), 2))"
            ),
            **extra_context,
        )
