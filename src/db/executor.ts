import { sql } from 'drizzle-orm';
import { db } from '@/db';

/** Explicitly pass the current transaction through billing helpers. */
export type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

export async function lockBillingUser(executor: DbExecutor, userId: string): Promise<void> {
  // Take this lock before any budget or resource lock, including before the
  // account has a plans_billing row. No process-local mutex can replace it.
  await executor.execute(sql`select id from users where id = ${userId} for update`);
}
