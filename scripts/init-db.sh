#!/bin/bash

# Este script cria múltiplos bancos de dados no PostgreSQL/Bitnami
# Baseado na variável de ambiente POSTGRESQL_MULTIPLE_DATABASES

set -e
set -u

function create_user_and_database() {
	local database=$1
	echo "  Creating database '$database'..."
	export PGPASSWORD="$POSTGRESQL_PASSWORD"
	psql -v ON_ERROR_STOP=1 --username "$POSTGRESQL_USERNAME" --dbname "$POSTGRESQL_DATABASE" <<-EOSQL
	    CREATE DATABASE $database;
	    GRANT ALL PRIVILEGES ON DATABASE $database TO $POSTGRESQL_USERNAME;
EOSQL
}

if [ -n "$POSTGRESQL_MULTIPLE_DATABASES" ]; then
	echo "Multiple database creation requested: $POSTGRESQL_MULTIPLE_DATABASES"
	for db in $(echo $POSTGRESQL_MULTIPLE_DATABASES | tr ',' ' '); do
		create_user_and_database $db
	done
	echo "Multiple databases created"
fi

# The Collector's postgresql receiver reads the top queries of every database
# from pg_stat_statements in the postgres database. Only a superuser creates
# it, and POSTGRESQL_USERNAME is not one unless it is postgres
echo "Creating extension pg_stat_statements in database 'postgres'..."
PGPASSWORD="${POSTGRESQL_POSTGRES_PASSWORD:-$POSTGRESQL_PASSWORD}" psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres \
	-c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"

# The superuser password was only needed for the line above: without it,
# postgres cannot log in over TCP with the dev password. Skipped when
# postgres is also the app user
if [ "$POSTGRESQL_USERNAME" != "postgres" ]; then
	PGPASSWORD="${POSTGRESQL_POSTGRES_PASSWORD:-$POSTGRESQL_PASSWORD}" psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres \
		-c "ALTER ROLE postgres PASSWORD NULL;"
fi
