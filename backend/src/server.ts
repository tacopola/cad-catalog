import { env } from "./config/env";
import { createApp } from "./app";
import { startWorkers } from "./jobs/worker";
import { logger } from "./lib/logger";

const app = createApp();

app.listen(env.PORT, () => {
  logger.info(`Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

// The job worker runs in the same process in the MVP
startWorkers(env.APP_TIMEZONE).catch((err) => {
  logger.fatal({ err }, "job worker failed to start");
  process.exit(1);
});
