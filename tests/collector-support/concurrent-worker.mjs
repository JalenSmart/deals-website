import {DatabaseSync} from 'node:sqlite';
import {parentPort,workerData} from 'node:worker_threads';
import {executeCompletion} from './sqlite-runner.mjs';

const db = new DatabaseSync(workerData.path);
db.exec('PRAGMA busy_timeout=5000');
parentPort.postMessage({ready:true});
parentPort.once('message', () => {
  try { parentPort.postMessage(executeCompletion(db, workerData.batch)); }
  catch (error) { parentPort.postMessage({error:error.message}); }
  finally { db.close(); }
});
