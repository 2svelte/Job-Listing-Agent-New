type VisaJob = {
  job: { visa_requirement?: string | null };
};

export function filterVisaRestricted<T extends VisaJob>(jobs: T[], exclude: boolean): T[] {
  return exclude ? jobs.filter((item) => item.job.visa_requirement !== "restricted") : jobs;
}
