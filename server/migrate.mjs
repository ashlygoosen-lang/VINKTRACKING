import {readFile} from 'node:fs/promises';
import {transaction,db} from './db.mjs';
try {
  await transaction(async c => {
    // Transaction-scoped lock prevents simultaneous release jobs from racing
    // ALTER TABLE and constraint changes. Released automatically on rollback.
    await c.query('SELECT pg_advisory_xact_lock(746532, 1)');
    for (const file of ['schema.sql','upgrade.sql']) {
      await c.query(await readFile(new URL('./'+file,import.meta.url),'utf8'));
    }
  });
  console.log('Database schema applied');
} finally {
  await db.end();
}
