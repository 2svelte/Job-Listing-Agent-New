type VisaJob = {
  job: { visa_requirement?: string | null };
};

export function filterVisaRestricted<T extends VisaJob>(jobs: T[], exclude: boolean): T[] {
  return exclude ? jobs.filter((item) => item.job.visa_requirement !== "restricted") : jobs;
}

export type AppliedJob = {
  id: string;
  source: string;
  source_job_id: string;
  source_url: string;
};

type IdentifiedJob = {
  id: string;
  source_url: string;
  source?: string;
  source_job_id?: string;
};

export function isAppliedJob(job: IdentifiedJob, appliedJobs: AppliedJob[]): boolean {
  return appliedJobs.some((applied) =>
    applied.id === job.id ||
    `${applied.source}:${applied.source_job_id}` === job.id ||
    (applied.source === job.source && applied.source_job_id === job.source_job_id) ||
    applied.source_url === job.source_url,
  );
}

export function filterAppliedJobs<T extends { job: IdentifiedJob }>(
  jobs: T[],
  appliedJobs: AppliedJob[],
  exclude: boolean,
): T[] {
  return exclude ? jobs.filter((item) => !isAppliedJob(item.job, appliedJobs)) : jobs;
}
