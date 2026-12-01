type ColumnDefinition = readonly [name: string, definition: string];

export function additiveColumns(table: string, columns: readonly ColumnDefinition[]) {
  const ready = new WeakMap<D1Database, Promise<void>>();
  return (db: D1Database) => {
    const previous = ready.get(db);
    if (previous) return previous;
    const read = () => db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
    const ensure = async () => {
      const existing = new Set((await read()).results.map(({ name }) => name));
      for (const [name, definition] of columns) {
        if (existing.has(name)) continue;
        try {
          await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`).run();
        } catch (error) {
          // Another worker can add the same column after our schema read.
          if (!(await read()).results.some(column => column.name === name)) throw error;
        }
      }
    };
    const promise = ensure().catch(error => {
      ready.delete(db);
      throw error;
    });
    ready.set(db, promise);
    return promise;
  };
}
