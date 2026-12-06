import { Queue, Worker, QueueScheduler } from "bullmq";
import { redis } from "../config/redis.js";
import { processScheduledEmails, processFollowUps } from "../services/campaign.service.js";

/**
 * Campaign Worker
 * 
 * Background job processor for:
 * - Scheduled email sending
 * - Follow-up processing
 * - Campaign status updates
 */

const CAMPAIGN_QUEUE_NAME = "applemail:campaigns";

// Create queue
export const campaignQueue = new Queue(CAMPAIGN_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    removeOnComplete: 100,
    removeOnFail: 500,
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
  },
});

// Create scheduler for delayed jobs
const campaignScheduler = new QueueScheduler(CAMPAIGN_QUEUE_NAME, {
  connection: redis,
});

// Create worker
const campaignWorker = new Worker(
  CAMPAIGN_QUEUE_NAME,
  async (job) => {
    console.log(`Processing campaign job: ${job.name}`, job.data);

    switch (job.name) {
      case "process-scheduled-emails":
        await processScheduledEmails();
        break;

      case "process-follow-ups":
        await processFollowUps();
        break;

      default:
        console.warn(`Unknown job type: ${job.name}`);
    }
  },
  {
    connection: redis,
    concurrency: 3,
  }
);

// Event handlers
campaignWorker.on("completed", (job) => {
  console.log(`Campaign job ${job.id} completed`);
});

campaignWorker.on("failed", (job, err) => {
  console.error(`Campaign job ${job?.id} failed:`, err);
});

campaignWorker.on("error", (err) => {
  console.error("Campaign worker error:", err);
});

/**
 * Schedule recurring campaign processing
 */
export async function startCampaignWorker() {
  console.log("Starting campaign worker...");

  // Process scheduled emails every 2 minutes
  await campaignQueue.add(
    "process-scheduled-emails",
    {},
    {
      repeat: {
        every: 120000, // 2 minutes
      },
      jobId: "process-scheduled-emails-recurring",
    }
  );

  // Process follow-ups every 10 minutes
  await campaignQueue.add(
    "process-follow-ups",
    {},
    {
      repeat: {
        every: 600000, // 10 minutes
      },
      jobId: "process-follow-ups-recurring",
    }
  );

  console.log("Campaign worker started successfully");
}

/**
 * Stop campaign worker gracefully
 */
export async function stopCampaignWorker() {
  console.log("Stopping campaign worker...");
  
  await campaignWorker.close();
  await campaignScheduler.close();
  await campaignQueue.close();
  
  console.log("Campaign worker stopped");
}

/**
 * Manually trigger email processing (for testing)
 */
export async function triggerEmailProcessing() {
  await campaignQueue.add("process-scheduled-emails", {});
}

/**
 * Manually trigger follow-up processing (for testing)
 */
export async function triggerFollowUpProcessing() {
  await campaignQueue.add("process-follow-ups", {});
}
