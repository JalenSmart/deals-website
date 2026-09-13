import {publicCollectorCompletionWon} from '../../lib/public-collector-atomic.mjs';

export function executeCompletion(db, batch, afterStatement) {
  const results = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (let index = 0; index < batch.statements.length; index++) {
      const {sql, params} = batch.statements[index];
      results.push(db.prepare(sql).run(...params));
      afterStatement?.(index, db);
    }
    db.exec('COMMIT');
    return {won: publicCollectorCompletionWon(results, batch.completionIndex), results};
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
