/**
 * Загрузка выгрузки sber_api.py в bank_operations.
 *   node --env-file=.env --import tsx scripts/import-bank-operations.ts ops.json [--suggest]
 * Только вставка и обновление журнала. Счета не меняются, сеть не используется, суммы в вывод не печатаются.
 */
import { readFile } from 'node:fs/promises';
import { importBankOperations, suggestMatches } from '../server/services/bankImport';

const [file, ...flags] = process.argv.slice(2);
if (!file) { console.error('Укажите файл JSON с операциями'); process.exit(2); }
const { db, pool } = await import('../server/db');
try {
  const result = await importBankOperations(db, JSON.parse(await readFile(file, 'utf8')));
  console.log(JSON.stringify(result));
  if (flags.includes('--suggest')) console.log(JSON.stringify(await suggestMatches(db)));
} finally {
  await pool.end();
}
