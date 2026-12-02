/**
 * Turn on Row Level Security for every table in the `public` schema.
 *
 * Why: Supabase exposes `public` tables through its auto-generated Data API using the
 * public "anon" key. With RLS on and no policies, that API can't read or write anything.
 * The backend is unaffected: it connects as the table owner (postgres), which bypasses RLS.
 *
 * Run after any `prisma db push` that adds tables:  npm run db:secure
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const tables = await prisma.$queryRawUnsafe<{ tablename: string; rowsecurity: boolean }[]>(
    "select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename",
  );
  let changed = 0;
  for (const t of tables) {
    if (t.rowsecurity) continue;
    // Table names come from pg_tables; quote them so mixed-case names like "User" work.
    await prisma.$executeRawUnsafe(`alter table public."${t.tablename.replace(/"/g, '""')}" enable row level security`);
    changed++;
  }
  const after = await prisma.$queryRawUnsafe<{ tablename: string; rowsecurity: boolean }[]>(
    "select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename",
  );
  const off = after.filter((t) => !t.rowsecurity).map((t) => t.tablename);
  console.log(`RLS enabled on ${changed} table(s). ${after.length - off.length}/${after.length} public tables now protected.`);
  if (off.length) {
    console.error(`Still without RLS: ${off.join(", ")}`);
    process.exitCode = 1;
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
