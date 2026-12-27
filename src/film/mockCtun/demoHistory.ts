import type { DemoJob } from "./demoClusters";

const HISTORY_DAYS = 60;
const HOURS_PER_DAY = 24;

/** Jobs of one kind: how many a day, what they ask for and how much of it they use. */
interface Workload {
  project: string | null;
  name: string;
  jobsPerDay: number;
  gpus: number;
  /** Picked at random; a limit listed twice is twice as common. */
  limitHours: number[];
}

/** The history of a cluster: its workloads, and how long a job with each time limit typically waits. */
interface HistoryPlan {
  firstJobId: number;
  workloads: Workload[];
  medianWaitMinutes: Record<number, number>;
}

/** Waits grow with the time limit on both clusters, and from 4 h on nimbus is the faster one. */
const PLANS: Record<string, HistoryPlan> = {
  atlas: {
    firstJobId: 41000,
    workloads: [
      { project: "solubility/baseline", name: "train", jobsPerDay: 3, gpus: 1, limitHours: [4, 8, 8, 24] },
      { project: "solubility/learning-rate", name: "train", jobsPerDay: 2, gpus: 1, limitHours: [2, 4, 8] },
      { project: null, name: "debug", jobsPerDay: 2, gpus: 1, limitHours: [1, 1, 2] },
      { project: "crystals", name: "train", jobsPerDay: 0.5, gpus: 2, limitHours: [24, 48] },
    ],
    medianWaitMinutes: { 1: 4, 2: 11, 4: 35, 8: 130, 24: 560, 48: 1300 },
  },
  nimbus: {
    firstJobId: 7000,
    workloads: [
      { project: "crystals", name: "screen", jobsPerDay: 3, gpus: 1, limitHours: [1, 4, 8, 8] },
      { project: "crystals", name: "relax", jobsPerDay: 1, gpus: 1, limitHours: [8, 24, 48] },
      { project: "solubility/baseline", name: "train", jobsPerDay: 1, gpus: 1, limitHours: [8, 24] },
    ],
    medianWaitMinutes: { 1: 7, 4: 16, 8: 32, 24: 150, 48: 420 },
  },
};

/** The finished jobs of the last weeks on `cluster`, for "Cluster usage"; the same ones every time. */
export function demoHistory(cluster: string): DemoJob[] {
  const { firstJobId, workloads, medianWaitMinutes } = PLANS[cluster];
  const random = seededRandom(firstJobId);
  const jobs: DemoJob[] = [];
  for (let day = HISTORY_DAYS; day >= 2; day--) {
    for (const { project, name, jobsPerDay, gpus, limitHours } of workloads) {
      const jobCount = Math.floor(jobsPerDay * 2 * random() + 0.5);
      for (let index = 0; index < jobCount; index++) {
        const limit = limitHours[Math.floor(random() * limitHours.length)];
        const isTimeout = random() < 0.06;
        jobs.push({
          id: String(firstJobId + jobs.length),
          name,
          project,
          note: "",
          state: isTimeout ? "TIMEOUT" : random() < 0.08 ? "FAILED" : "COMPLETED",
          submittedHoursAgo: day * HOURS_PER_DAY + random() * 10,
          waitedMinutes: medianWaitMinutes[limit] * spread(random),
          ranMinutes: Math.round(limit * 60 * (isTimeout ? 1 : 0.25 + 0.6 * random())),
          limitHours: limit,
          gpus,
        });
      }
    }
  }
  return jobs;
}

/** A factor around 1, as often half as double: queue waits spread on a log scale. */
function spread(random: () => number): number {
  const bell = random() + random() + random() - 1.5;
  return 2 ** (2 * bell);
}

/** The mulberry32 generator: numbers from 0 to 1 that are the same in every run. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
