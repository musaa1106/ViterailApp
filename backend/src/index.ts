import { createApp } from "./app";
import { config } from "./config";
import { prisma } from "./db";

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`Viterail API listening on http://localhost:${config.port}`);
});

// Expire stale condition reports every 10 minutes.
const sweeper = setInterval(async () => {
  try {
    await prisma.conditionReport.updateMany({
      where: { status: "ACTIVE", expiresAt: { lt: new Date() } },
      data: { status: "EXPIRED", bannerLive: false },
    });
  } catch (err) {
    console.error("Condition sweep failed", err);
  }
}, 10 * 60_000);

async function shutdown() {
  clearInterval(sweeper);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
