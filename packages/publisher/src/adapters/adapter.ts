import type { JOB, PublishJob } from "@vs/contracts";
import type { Fetch } from "../http.js";

export type JobStatus = keyof typeof JOB;

/** What one step leaves written down. Without `after`, the next step can start at once. */
export type Step = {
  status: JobStatus;
  /** When to go on or, if it is `published`, since when it can be seen. */
  after?: Date;
  /** Container, upload session or `publish_id`. */
  ref?: string | null;
  post?: { id: string; url: string | null };
};

export type Media = { size: number; read: (from: number, to: number) => Promise<Uint8Array<ArrayBuffer>> };

export type StepContext<Job extends PublishJob = PublishJob> = {
  job: Job;
  status: JobStatus;
  ref: string | null;
  scheduledAt: Date;
  /** The account as the platform knows it. */
  account: { id: string; externalId: string };
  now: Date;
  token: string;
  fetch: Fetch;
  /** Writes down, before sending it, that an order that cannot be repeated is about to leave. */
  mark: (ref: string) => Promise<void>;
  /** Public address of the video. `null` if the platform has to receive the file. */
  mediaUrl: () => Promise<string | null>;
  /** The file itself. Only on the PC. */
  media: () => Promise<Media>;
};

export type Adapter<Job extends PublishJob = PublishJob> = {
  /** One step of a job that is `preparing`, `processing` or `publishing`. */
  step: (context: StepContext<Job>) => Promise<Step>;
  /** Asks the platform what happened with an order whose answer was lost. `null` if it cannot tell. */
  check: (context: StepContext<Job>) => Promise<Step | null>;
};

export const later = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000);
