import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MinHeap, type ResumeJob } from "@/core/ds/MinHeapQueue";
import { SemanticCache } from "@/core/ds/SemanticCache";
import { PipelineOrchestrator, type JobOutcome } from "@/core/services/PipelineOrchestrator";
import type { Database, Json } from "@/integrations/supabase/types";

type AnalysisRow = Database["public"]["Tables"]["analyses"]["Row"];
type QueuedJob = ResumeJob & {
  pendingText: string;
};

const BATCH_SIZE = 5;

function pendingResumeText(profile: Json | null): string | null {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return null;
  const value = profile["_pending_resume_text"];
  return typeof value === "string" ? value : null;
}

function toJob(row: AnalysisRow): QueuedJob {
  return {
    id: row.id,
    user_id: row.user_id,
    priority_score: row.priority_score,
    created_at: row.created_at,
    status: row.status,
    resume_storage_path: row.resume_storage_path,
    job_description: row.job_description,
    attempts: row.attempts,
    next_retry_at: row.next_retry_at,
    composite_hash: row.composite_hash,
    pendingText: pendingResumeText(row.parsed_profile) ?? "",
  };
}

export const processQueuedBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: roleRow, error: roleError } = await supabase
      .from("user_roles")
      .select("role, org_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (roleError) throw new Error("Unable to verify recruiter permissions.");
    if (!roleRow || !["recruiter", "supreme_controller", "admin"].includes(roleRow.role)) {
      throw new Error("Recruiter access is required to process this pipeline.");
    }
    if (roleRow.role === "recruiter" && !roleRow.org_id) {
      throw new Error("A recruiter organization must be assigned before processing candidates.");
    }
    const recruiterOrgId = roleRow.role === "recruiter" ? roleRow.org_id : null;
    if (roleRow.role === "recruiter" && !recruiterOrgId) {
      throw new Error("A recruiter organization must be assigned before processing candidates.");
    }

    const now = new Date().toISOString();
    const queuedBase = supabase.from("analyses").select("*").eq("status", "queued");
    const retryBase = supabase.from("analyses").select("*").eq("status", "retry_scheduled")
      .or(`next_retry_at.is.null,next_retry_at.lte.${now}`);
    const queuedQuery = recruiterOrgId ? queuedBase.eq("org_id", recruiterOrgId) : queuedBase;
    const retryQuery = recruiterOrgId ? retryBase.eq("org_id", recruiterOrgId) : retryBase;
    const [queuedResult, retryResult] = await Promise.all([
      queuedQuery.order("priority_score", { ascending: true }).order("created_at", { ascending: true }).limit(BATCH_SIZE),
      retryQuery.order("priority_score", { ascending: true }).order("created_at", { ascending: true }).limit(BATCH_SIZE),
    ]);
    if (queuedResult.error || retryResult.error) throw new Error("Unable to load queued analyses.");

    const heap = new MinHeap<QueuedJob>([...(queuedResult.data ?? []), ...(retryResult.data ?? [])].map(toJob));
    const selected: QueuedJob[] = [];
    while (!heap.isEmpty() && selected.length < BATCH_SIZE) {
      const job = heap.extractMin();
      if (job) selected.push(job);
    }

    let outcomes: JobOutcome[] = [];
    if (selected.length > 0) {
      const { data: claimedRows, error: claimError } = await supabase
        .from("analyses")
        .update({ status: "processing" })
        .in("id", selected.map((job) => job.id))
        .in("status", ["queued", "retry_scheduled"])
        ...(recruiterOrgId ? { eq: undefined } : {})
        .select("*");
      if (claimError) throw new Error("Unable to claim queued analyses.");

      const claimedIds = new Set((claimedRows ?? []).map((row) => row.id));
      const claimedJobs = selected.filter((job) => claimedIds.has(job.id));
      const textByPath = new Map<string, string>();
      for (const job of claimedJobs) {
        if (job.resume_storage_path) textByPath.set(job.resume_storage_path, job.pendingText);
      }

      const parser = {
        async extractText(buffer: ArrayBuffer): Promise<string> {
          const text = new TextDecoder().decode(buffer).replace(/\s+/g, " ").trim();
          if (text.length < 30) throw new Error("No readable resume text is available for this queued PDF.");
          return text;
        },
      };
      const orchestrator = new PipelineOrchestrator({
        cache: new SemanticCache(supabase, userId),
        parser,
        async loadFile(storagePath) {
          if (!textByPath.has(storagePath)) throw new Error("Queued resume text is missing.");
          return new TextEncoder().encode(textByPath.get(storagePath) ?? "").buffer;
        },
        async persist(id, patch) {
          const successPatch = patch.status === "completed"
            ? { ...patch, last_error: null, next_retry_at: null }
            : patch;
          const { error } = await supabase.from("analyses")
            .update(successPatch as Database["public"]["Tables"]["analyses"]["Update"])
            .eq("id", id)
            .eq("user_id", userId);
          if (error) throw new Error("Unable to update an analysis job.", { cause: error });
        },
      });

      outcomes = await orchestrator.processBatch(claimedJobs);
      for (const outcome of outcomes) {
        if (outcome.status !== "completed") continue;
        const { error } = await supabase.from("analyses")
          .update({ cache_hit: outcome.source === "cache" })
          .eq("id", outcome.id)
          .eq("user_id", userId);
        if (error) throw new Error("Unable to save analysis cache status.", { cause: error });
      }
    }

    const countNow = new Date().toISOString();
    const queuedCountBase = supabase.from("analyses").select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("status", "queued");
    const retryCountBase = supabase.from("analyses").select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("status", "retry_scheduled")
      .or(`next_retry_at.is.null,next_retry_at.lte.${countNow}`);
    const nextRetryBase = supabase.from("analyses").select("next_retry_at")
      .eq("user_id", userId).eq("status", "retry_scheduled")
      .gt("next_retry_at", countNow);
    const queuedCountQuery = roleRow.role === "recruiter" ? queuedCountBase.eq("org_id", roleRow.org_id) : queuedCountBase;
    const retryCountQuery = roleRow.role === "recruiter" ? retryCountBase.eq("org_id", roleRow.org_id) : retryCountBase;
    const nextRetryQuery = roleRow.role === "recruiter" ? nextRetryBase.eq("org_id", roleRow.org_id) : nextRetryBase;
    const [{ count: queuedCount, error: queuedCountError }, { count: retryCount, error: retryCountError }, { data: nextRetry, error: nextRetryError }] = await Promise.all([
      queuedCountQuery,
      retryCountQuery,
      nextRetryQuery.order("next_retry_at", { ascending: true }).limit(1).maybeSingle(),
    ]);
    if (queuedCountError || retryCountError || nextRetryError) throw new Error("Unable to read remaining pipeline work.");

    return {
      claimed: selected.length,
      completed: outcomes.filter((outcome) => outcome.status === "completed").length,
      failed: outcomes.filter((outcome) => outcome.status === "dead_letter").length,
      remainingQueued: (queuedCount ?? 0) + (retryCount ?? 0),
      nextRetryAt: nextRetry?.next_retry_at ?? null,
    };
  });