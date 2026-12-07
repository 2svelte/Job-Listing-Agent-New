import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const jobSchema = z.object({
  id: z.string().min(1),
  source_url: z.string().url(),
});

const appliedRowSchema = z.object({
  jobs: z.object({
    id: z.string(),
    source: z.string(),
    source_job_id: z.string(),
    source_url: z.string(),
  }),
});

const liveApplicationSchema = z.object({
  source: z.string(),
  source_job_id: z.string(),
  source_url: z.string(),
});

async function authenticatedUser(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  const { data, error } = await getSupabaseAdminClient().auth.getUser(token);
  return error ? null : data.user;
}

export async function GET(request: NextRequest) {
  const user = await authenticatedUser(request);
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const supabase = getSupabaseAdminClient();
  const jobs: z.infer<typeof appliedRowSchema>["jobs"][] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("job_interactions")
      .select("jobs!inner(id,source,source_job_id,source_url)")
      .eq("user_id", user.id)
      .eq("interaction_type", "applied")
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const parsed = z.array(appliedRowSchema).safeParse(data);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid applied jobs response" }, { status: 500 });
    }
    jobs.push(...parsed.data.map((row) => row.jobs));
    if (parsed.data.length < pageSize) break;
  }

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("live_job_applications")
      .select("source,source_job_id,source_url")
      .eq("user_id", user.id)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const parsed = z.array(liveApplicationSchema).safeParse(data);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid live applications response" }, { status: 500 });
    }
    jobs.push(...parsed.data.map((job) => ({ ...job, id: `${job.source}:${job.source_job_id}` })));
    if (parsed.data.length < pageSize) break;
  }
  return NextResponse.json({ jobs });
}

export async function POST(request: NextRequest) {
  const user = await authenticatedUser(request);
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const parsed = jobSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid job details" }, { status: 400 });
  const job = parsed.data;
  const supabase = getSupabaseAdminClient();
  const liveSourceId = job.id.startsWith("adzuna:") ? job.id.slice("adzuna:".length) : "";
  const isUuid = z.string().uuid().safeParse(job.id).success;
  if (!liveSourceId && !isUuid) return NextResponse.json({ error: "Unsupported job ID" }, { status: 400 });

  let query = supabase.from("jobs").select("id,source,source_job_id,source_url");
  query = liveSourceId ? query.eq("source", "adzuna").eq("source_job_id", liveSourceId) : query.eq("id", job.id);
  const { data: storedJob, error } = await query.maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (!storedJob && liveSourceId) {
    const { error: saveError } = await supabase.from("live_job_applications").upsert({
      user_id: user.id,
      source: "adzuna",
      source_job_id: liveSourceId,
      source_url: job.source_url,
    }, { onConflict: "user_id,source,source_job_id" });
    if (saveError) return NextResponse.json({ error: saveError.message }, { status: 500 });
    return NextResponse.json({
      job: { id: job.id, source: "adzuna", source_job_id: liveSourceId, source_url: job.source_url },
    });
  }
  if (!storedJob) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const interaction = await supabase.from("job_interactions").upsert({
    user_id: user.id,
    job_id: storedJob.id,
    interaction_type: "applied",
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,job_id,interaction_type" });
  if (interaction.error) return NextResponse.json({ error: interaction.error.message }, { status: 500 });
  return NextResponse.json({ job: storedJob });
}
