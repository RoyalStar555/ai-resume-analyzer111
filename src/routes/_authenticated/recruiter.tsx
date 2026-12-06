import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { extractTextFromPdf } from "@/lib/pdf-parser";
import { processQueuedBatch } from "@/lib/pipeline.functions";
import { getPriorityScore, type PriorityTier } from "@/lib/recruiter-batch";
import { PipelineErrorBoundary } from "@/components/canvas/PipelineErrorBoundary";
import { DataBusVisualizer } from "@/components/canvas/DataBusVisualizer";
import { ScoreRadar, candidateMatchScore } from "@/components/canvas/ScoreRadar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { AlertCircle, Check, FileText, Loader2, Upload, X } from "lucide-react";

type AnalysisRow = Database["public"]["Tables"]["analyses"]["Row"];
const STORAGE_BUCKET = "enterprise_ingestion_vault";
const MIN_JOB_DESCRIPTION_LENGTH = 20;

function readProfileSkills(value: Json | null): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const skills = value["skills"];
  return Array.isArray(skills) ? skills.filter((skill): skill is string => typeof skill === "string") : [];
}

function getFilename(row: AnalysisRow): string {
  const pathName = row.resume_storage_path?.split("/").at(-1) ?? "Resume PDF";
  return pathName.replace(/^[0-9a-f-]{36}-/i, "") || "Resume PDF";
}

function getStatusLabel(status: string): string {
  if (status === "retry_scheduled") return "Queued";
  if (status === "dead_letter") return "Failed";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function statusClass(status: string): string {
  if (status === "completed") return "border-success/30 bg-success/10 text-success";
  if (status === "processing") return "border-primary/30 bg-primary/10 text-primary";
  if (status === "dead_letter" || status === "failed") return "border-destructive/30 bg-destructive/10 text-destructive";
  return "border-warning/30 bg-warning/10 text-warning";
}

export const Route = createFileRoute("/_authenticated/recruiter")({
  beforeLoad: ({ context }) => {
    if (context.role !== "recruiter" && context.role !== "supreme_controller" && context.role !== "admin") {
      throw redirect({ to: "/dashboard", hash: "recruiter-role-required" });
    }
  },
  head: () => ({
    meta: [
      { title: "Recruiter Pipeline — ATS Lens" },
      { name: "description", content: "Review and prioritize resume batches in the ATS Lens recruiter pipeline." },
      { property: "og:title", content: "Recruiter Pipeline — ATS Lens" },
      { property: "og:description", content: "Review and prioritize resume batches in the ATS Lens recruiter pipeline." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RecruiterPage,
});

function RecruiterPage() {
  const { user, role, orgId } = Route.useRouteContext();
  const router = useRouter();
  const processBatchFn = useServerFn(processQueuedBatch);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runnerActiveRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [jobDescription, setJobDescription] = useState("");
  const [priorityTier, setPriorityTier] = useState<PriorityTier>("standard");
  const [rows, setRows] = useState<AnalysisRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [realtimeState, setRealtimeState] = useState<"connecting" | "connected" | "offline">("connecting");
  const [loadError, setLoadError] = useState<string | null>(null);

  const canUsePipeline = role === "recruiter" || role === "supreme_controller" || role === "admin";
  const isGlobalRole = role === "supreme_controller" || role === "admin";
  const jobDescriptionValid = jobDescription.trim().length >= MIN_JOB_DESCRIPTION_LENGTH;
  const selectedAnalysis = rows.find((row) => row.id === selectedId) ?? null;
  const queueCounts = useMemo(() => rows.reduce(
    (counts, row) => {
      if (row.status === "processing") counts.processing += 1;
      else if (row.status === "completed") counts.completed += 1;
      else if (row.status === "dead_letter" || row.status === "failed") counts.failed += 1;
      else counts.queued += 1;
      return counts;
    },
    { queued: 0, processing: 0, completed: 0, failed: 0 },
  ), [rows]);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    return () => {
      controller.abort();
      abortRef.current = null;
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    };
  }, []);

  const loadRows = useCallback(async () => {
    let query = supabase.from("analyses").select("*").order("created_at", { ascending: false }).limit(100);
    if (orgId) query = query.eq("org_id", orgId);
    else if (!isGlobalRole) query = query.eq("user_id", user.id);
    const { data, error } = await query;
    if (error) throw error;
    const nextRows = data ?? [];
    setRows(nextRows);
    setLoadError(null);
    return nextRows;
  }, [isGlobalRole, orgId, user.id]);

  useEffect(() => {
    let active = true;
    void loadRows().catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : "Unable to load candidate analyses.");
    });
    return () => {
      active = false;
    };
  }, [loadRows]);

  useEffect(() => {
    let refreshTimer: number | null = null;
    const filter = orgId ? `org_id=eq.${orgId}` : undefined;
    const refresh = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void loadRows().catch(() => undefined);
      }, 200);
    };
    const channel = supabase
      .channel(`analysis-pipeline-${user.id}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "analyses", ...(filter ? { filter } : {}) }, refresh)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "analyses", ...(filter ? { filter } : {}) }, refresh)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setRealtimeState("connected");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setRealtimeState("offline");
        else setRealtimeState("connecting");
      });

    return () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadRows, orgId, user.id]);

  useEffect(() => {
    if (realtimeState === "connected") return;
    const pollTimer = window.setInterval(() => { void loadRows().catch(() => undefined); }, 10_000);
    return () => window.clearInterval(pollTimer);
  }, [loadRows, realtimeState]);

  const runBatch = useCallback(async () => {
    const controller = abortRef.current;
    if (!controller || controller.signal.aborted || runnerActiveRef.current) return;
    runnerActiveRef.current = true;
    setIsProcessing(true);
    try {
      while (!controller.signal.aborted) {
        const result = await processBatchFn();
        if (controller.signal.aborted) break;
        await loadRows();
        if (result.remainingQueued > 0) continue;
        if (!result.nextRetryAt) break;

        const waitMs = Math.max(1000, Date.parse(result.nextRetryAt) - Date.now());
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
            controller.signal.removeEventListener("abort", onAbort);
            resolve();
          };
          const onAbort = () => finish();
          retryTimerRef.current = window.setTimeout(finish, waitMs);
          controller.signal.addEventListener("abort", onAbort, { once: true });
        });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        toast.error(error instanceof Error ? error.message : "Could not process the recruiter queue.");
      }
    } finally {
      runnerActiveRef.current = false;
      if (!controller.signal.aborted) setIsProcessing(false);
    }
  }, [loadRows, processBatchFn]);

  useEffect(() => {
    const controller = abortRef.current;
    if (!controller || !canUsePipeline) return;
    let active = true;
    void loadRows().then((loadedRows) => {
      if (active && loadedRows.some((row) => row.status === "queued" || row.status === "retry_scheduled")) {
        void runBatch();
      }
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [canUsePipeline, loadRows, runBatch]);

  const addFiles = (selectedFiles: FileList | File[]) => {
    const incoming = Array.from(selectedFiles);
    const pdfs = incoming.filter((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length !== incoming.length) toast.error("Only PDF resumes are supported.");
    setFiles((current) => {
      const seen = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      return [...current, ...pdfs.filter((file) => {
        const key = `${file.name}:${file.size}:${file.lastModified}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })];
    });
  };

  const submitBatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || !canUsePipeline) return;
    if (files.length === 0) {
      toast.error("Select at least one PDF resume.");
      return;
    }
    if (!jobDescriptionValid) {
      toast.error("Please paste a complete job description (at least 20 characters).");
      return;
    }
    if (role === "recruiter" && !orgId) {
      toast.error("Your recruiter account is not assigned to an organization.");
      return;
    }
    const controller = abortRef.current;
    if (!controller || controller.signal.aborted) return;
    setIsSubmitting(true);
    const uploadedPaths: string[] = [];
    try {
      const queuedRows: Database["public"]["Tables"]["analyses"]["Insert"][] = [];
      for (const file of files) {
        if (controller.signal.aborted) throw new DOMException("Canceled", "AbortError");
        const resumeText = await extractTextFromPdf(file);
        const safeName = file.name.replace(/[^\w.-]+/g, "_");
        const path = `${user.id}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, {
          contentType: "application/pdf",
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        queuedRows.push({
          user_id: user.id,
          org_id: orgId,
          status: "queued",
          resume_storage_path: path,
          job_description: jobDescription.trim(),
          parsed_profile: { _pending_resume_text: resumeText, filename: file.name },
          priority_score: getPriorityScore(priorityTier),
          attempts: 0,
          cache_hit: false,
        });
      }

      if (controller.signal.aborted) throw new DOMException("Canceled", "AbortError");
      const { error: insertError } = await supabase.from("analyses").insert(queuedRows);
      if (insertError) throw insertError;
      toast.success(`${queuedRows.length} resume${queuedRows.length === 1 ? "" : "s"} added to the pipeline.`);
      setFiles([]);
      setJobDescription("");
      await loadRows();
      void runBatch();
    } catch (error) {
      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage.from(STORAGE_BUCKET).remove(uploadedPaths);
        if (cleanupError) console.error("Recruiter upload cleanup failed.", cleanupError.message);
      }
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        toast.error(error instanceof Error ? error.message : "Could not submit the resume batch.");
      }
    } finally {
      if (!controller.signal.aborted) setIsSubmitting(false);
    }
  };

  const selectedSkills = selectedAnalysis ? readProfileSkills(selectedAnalysis.parsed_profile) : [];

  return (
    <section className="mx-auto max-w-7xl space-y-8 py-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Enterprise workspace</p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-foreground">Recruiter Pipeline</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Bulk resume review with priority-aware processing and live candidate scores.</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={`size-2 rounded-full ${realtimeState === "connected" ? "bg-success" : "bg-warning"}`} />
          {realtimeState === "connected" ? "Live updates connected" : "Live updates reconnecting · 10s refresh"}
        </div>
      </header>

      <form onSubmit={submitBatch} className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <div className="perspective-[900px]">
          <div
            onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
            }}
            onDrop={(event) => { event.preventDefault(); setIsDragging(false); addFiles(event.dataTransfer.files); }}
            className={`transform-gpu rounded-lg border border-dashed bg-card p-6 shadow-sm transition-transform ${isDragging ? "scale-[1.01] -translate-y-1 border-primary" : "border-border"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold">Resume batch</h2>
                <p className="mt-1 text-sm text-muted-foreground">Drop multiple PDF resumes to add candidates.</p>
              </div>
              <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={isSubmitting || isProcessing}>
                <Upload className="mr-2 size-4" />Choose PDFs
              </Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="sr-only"
              onChange={(event) => { if (event.currentTarget.files) addFiles(event.currentTarget.files); event.currentTarget.value = ""; }}
              aria-label="Choose PDF resumes"
            />
            <div className="mt-5 min-h-24 rounded-md border border-border bg-muted/40 p-3">
              {files.length ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {files.map((file) => (
                    <li key={`${file.name}:${file.size}:${file.lastModified}`} className="flex min-w-0 items-center gap-2 rounded-md bg-card px-3 py-2 text-sm">
                      <FileText className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      <Button type="button" size="icon" variant="ghost" className="size-7 shrink-0" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((entry) => entry !== file))}>
                        <X className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex min-h-16 items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Upload className="size-4" />PDF files only
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-sm">
          <div className="space-y-2">
            <Label htmlFor="pipeline-job-description">Job description</Label>
            <Textarea
              id="pipeline-job-description"
              value={jobDescription}
              onChange={(event) => setJobDescription(event.target.value)}
              placeholder="Paste the role requirements..."
              minLength={MIN_JOB_DESCRIPTION_LENGTH}
              disabled={isSubmitting || isProcessing}
              className="min-h-28 resize-y"
            />
            <p className="text-right text-xs text-muted-foreground">{jobDescription.trim().length} characters</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="priority-tier">Priority tier</Label>
            <Select value={priorityTier} onValueChange={(value) => setPriorityTier(value as PriorityTier)} disabled={isSubmitting || isProcessing}>
              <SelectTrigger id="priority-tier"><SelectValue placeholder="Choose priority" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="urgent">Urgent · 10</SelectItem>
                <SelectItem value="standard">Standard · 100</SelectItem>
                <SelectItem value="batch_archive">Batch Archive · 500</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!orgId && role === "recruiter" && (
            <p className="flex gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
              <AlertCircle className="size-4 shrink-0" />A recruiter organization must be assigned before candidates can be submitted.
            </p>
          )}
          <Button type="submit" disabled={isSubmitting || isProcessing || !canUsePipeline || files.length === 0 || !jobDescriptionValid || (role === "recruiter" && !orgId)} className="w-full">
            {isSubmitting ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Upload className="mr-2 size-4" />}
            {isSubmitting ? "Uploading batch…" : `Queue ${files.length || "resumes"}`}
          </Button>
        </div>
      </form>

      <section className="space-y-3" aria-label="Batch processing stages">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-lg font-semibold">Processing bus</h2>
          {isProcessing && <span className="inline-flex items-center gap-2 text-xs text-primary"><Loader2 className="size-3 animate-spin" />Batch active</span>}
        </div>
        <PipelineErrorBoundary fallback={<div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">Pipeline visualization is unavailable. Candidate rows remain accessible below.</div>}>
          <DataBusVisualizer counts={queueCounts} />
        </PipelineErrorBoundary>
      </section>

      <section className="space-y-3" aria-label="Candidate pipeline rows">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Candidate queue</h2>
            <p className="mt-1 text-sm text-muted-foreground">{rows.length} visible resume{rows.length === 1 ? "" : "s"}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => { void loadRows().catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Refresh failed.")); }}>
            Refresh
          </Button>
        </div>
        {loadError && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>}
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Candidate file</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Cache</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead className="text-right">Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const matchScore = candidateMatchScore(row.score_matrix, row.job_description);
                return (
                  <PipelineErrorBoundary
                    key={row.id}
                    fallback={<TableRow><TableCell colSpan={6} className="text-sm text-destructive">This candidate row could not be displayed.</TableCell></TableRow>}
                  >
                    <TableRow>
                      <TableCell className="max-w-72">
                        <div className="flex min-w-0 items-center gap-2">
                          <FileText className="size-4 shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium">{getFilename(row)}</span>
                        </div>
                      </TableCell>
                      <TableCell><Badge variant="outline">{row.priority_score}</Badge></TableCell>
                      <TableCell><Badge variant="outline" className={statusClass(row.status)}>{getStatusLabel(row.status)}</Badge></TableCell>
                      <TableCell>
                        {row.cache_hit ? <span className="inline-flex items-center gap-1 text-xs text-success"><Check className="size-3" />Hit</span> : <span className="text-xs text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="tabular-nums">{row.attempts}</TableCell>
                      <TableCell className="text-right">
                        {row.status === "completed" && matchScore !== null ? (
                          <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedId(row.id)} aria-label={`View score breakdown for ${getFilename(row)}`}>
                            {matchScore}%
                          </Button>
                        ) : <span className="text-sm text-muted-foreground">—</span>}
                      </TableCell>
                    </TableRow>
                  </PipelineErrorBoundary>
                );
              })}
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={6} className="h-24 text-center text-sm text-muted-foreground">No candidate resumes in this pipeline yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      {selectedAnalysis && (
        <section className="space-y-3" aria-label="Selected candidate score breakdown">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold">Score breakdown</h2>
              <p className="mt-1 text-sm text-muted-foreground">{getFilename(selectedAnalysis)}</p>
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="Close score breakdown" onClick={() => setSelectedId(null)}><X className="size-4" /></Button>
          </div>
          <PipelineErrorBoundary fallback={<div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">This score breakdown is unavailable. Other candidates remain accessible.</div>}>
            <ScoreRadar scoreMatrix={selectedAnalysis.score_matrix} jobDescription={selectedAnalysis.job_description} />
          </PipelineErrorBoundary>
          {selectedSkills.length > 0 && <p className="text-xs text-muted-foreground">Detected skills: {selectedSkills.join(", ")}</p>}
        </section>
      )}
    </section>
  );
}