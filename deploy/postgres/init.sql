-- mirriFeed — one-time PostgreSQL initialisation (run as a superuser / admin role).
--   psql "host=db.internal user=postgres dbname=postgres sslmode=require" \
--        -v app_password="'a-strong-password'" -f deploy/postgres/init.sql
-- The schema itself is created by the backend migrations (`npm run migrate:up`).

CREATE ROLE mirrifeed WITH LOGIN PASSWORD :app_password;
CREATE DATABASE mirrifeed OWNER mirrifeed ENCODING 'UTF8' TEMPLATE template0;
REVOKE ALL ON DATABASE mirrifeed FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE mirrifeed TO mirrifeed;

\connect mirrifeed
-- PostgreSQL 15+ no longer grants CREATE on public to everyone; make the app role own it.
ALTER SCHEMA public OWNER TO mirrifeed;
