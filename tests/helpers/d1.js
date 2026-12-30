import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

/** D1-compatible prepared statements backed by actual SQLite, including atomic batches. */
export function createD1({ throughMigration = Infinity } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  const migrations = new URL('../../migrations/', import.meta.url);
  for (const file of readdirSync(migrations).filter(name => /^\d+_.+\.sql$/.test(name)).sort()) {
    if (Number(file.split('_')[0]) <= throughMigration) sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  function statement(sql, values = []) {
    return {
      bind(...args) { return statement(sql, args); },
      async first(column) { const row=sqlite.prepare(sql).get(...values); return row ? column ? row[column] : {...row} : null; },
      async all() { return {success:true,results:sqlite.prepare(sql).all(...values).map(row=>({...row}))}; },
      async run() {
        const prepared=sqlite.prepare(sql);
        if (prepared.columns().length) {
          const results=prepared.all(...values).map(row=>({...row}));
          const meta=sqlite.prepare('SELECT changes() AS changes,last_insert_rowid() AS last_row_id').get();
          return {success:true,results,meta:{...meta}};
        }
        const result=prepared.run(...values); return {success:true,results:[],meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};
      },
      async raw() { return sqlite.prepare(sql).all(...values).map(row=>Object.values(row)); },
    };
  }
  return {
    prepare: statement,
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try { const results=[]; for (const item of statements) results.push(await item.run()); sqlite.exec('COMMIT'); return results; }
      catch(error) { sqlite.exec('ROLLBACK'); throw error; }
    },
    async exec(sql) { sqlite.exec(sql); return {count:1,duration:0}; },
    close() { sqlite.close(); },
    sqlite,
  };
}
