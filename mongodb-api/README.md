# Digital Insight MongoDB API

Isolated API service for MongoDB Atlas integration. Runtime secrets are provided only through deployment environment variables.

## Migration

`MIGRATE_ON_START=true` copies `MONGODB_URI` into `TARGET_MONGODB_URI` once. It never deletes target data, and the service refuses to start when:

- a target collection already holds data;
- the source is empty; or
- an earlier attempt stopped part-way. Review the target, then clear its partial copy and the `_migrations` record by hand before retrying.

After a completed migration, later restarts skip it.

## Analytics limits

`POST /api/analytics/events` accepts at most 2 KB of `metadata` per event and `ANALYTICS_MAX_PER_MINUTE` events per minute for the whole process (default 300). Extra events get HTTP 429. Stored events do not expire.
