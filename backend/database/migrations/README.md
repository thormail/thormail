# Migrations

The master backend runs the new files of this folder when it starts, in order of name, each one in its own transaction. The table `_migrations` remembers the ones that are done. If one fails, nothing of it is saved and the backend stops.

- Add a file with the number after the last one and a short name, such as `083_short_name.sql`. Some numbers are missing: files of the older versions that were never released, or that the same release replaced.
- Never change a file that already exists: installations that ran it do not run it again.
- Keep the data that people already have, and test the file with rows in the tables.
