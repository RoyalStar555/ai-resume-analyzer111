import { describe, expect, it } from "bun:test";
import { MinHeap } from "./ds/MinHeapQueue.ts";
import { SemanticCache } from "./ds/SemanticCache.ts";
import { DocumentParseError, PDFParser } from "./interfaces/DocumentParser.ts";
import { PipelineOrchestrator } from "./services/PipelineOrchestrator.ts";

const makeJob = (overrides = {}) => ({
  id: "analysis-1",
  user_id: "user-1",
  priority_score: 1,
  created_at: "2026-01-01T00:00:00.000Z",
  status: "queued",
  resume_storage_path: "user-1/resume.pdf",
  job_description: "Looking for React and TypeScript experience with at least 5 years.",
  ...overrides,
});

describe("ATS core services", () => {
  it("processes lower priority scores first, then earlier timestamps", () => {
    const heap = new MinHeap([
      makeJob({ id: "later", created_at: "2026-01-03T00:00:00.000Z" }),
      makeJob({ id: "vip", priority_score: 0 }),
      makeJob({ id: "earlier", created_at: "2026-01-02T00:00:00.000Z" }),
    ]);

    expect([heap.extractMin()?.id, heap.extractMin()?.id, heap.extractMin()?.id]).toEqual([
      "vip",
      "earlier",
      "later",
    ]);
    expect(heap.extractMin()).toBeUndefined();
  });

  it("rejects non-integer priority scores before they can corrupt heap order", () => {
    expect(() => new MinHeap([makeJob({ priority_score: Number.NaN })])).toThrow(
      "priority_score must be a safe integer",
    );
  });

  it("scopes database cache lookups to the cache owner's completed analyses", async () => {
    const filters = [];
    let databaseReads = 0;
    const row = { id: "prior-analysis", parsed_profile: { skills: ["React"] }, score_matrix: null };
    const client = {
      from(table) {
        expect(table).toBe("analyses");
        const query = {
          select() { return query; },
          eq(column, value) { filters.push([column, value]); return query; },
          limit() { return query; },
          async maybeSingle() { databaseReads += 1; return { data: row, error: null }; },
        };
        return query;
      },
    };
    const cache = new SemanticCache(client, "user-1");

    expect(await cache.checkCache("same-resume-and-job")).toEqual(row);
    expect(await cache.checkCache("same-resume-and-job")).toEqual(row);
    expect(filters).toContainEqual(["user_id", "user-1"]);
    expect(filters).toContainEqual(["composite_hash", "same-resume-and-job"]);
    expect(filters).toContainEqual(["status", "completed"]);
    expect(databaseReads).toBe(1);
  });

  it("fails visibly when the base PDF parser has no extraction implementation", async () => {
    const parser = new PDFParser();
    const pdf = new TextEncoder().encode("%PDF-").buffer;

    await expect(parser.extractText(pdf)).rejects.toBeInstanceOf(DocumentParseError);
    await expect(parser.extractText(new ArrayBuffer(0))).rejects.toThrow("valid PDF");
  });

  it("runs the DAG after a cache miss and schedules then dead-letters failed jobs", async () => {
    const persisted = [];
    const remembered = [];
    const cache = {
      async generateCompositeHash() { return "hash-1"; },
      async checkCache() { return null; },
      remember(hash, value) { remembered.push([hash, value]); },
    };
    const orchestrator = new PipelineOrchestrator({
      cache,
      parser: { async extractText() { return "React TypeScript and 5 years of experience"; } },
      async loadFile() { return new ArrayBuffer(1); },
      async persist(id, patch) { persisted.push([id, patch]); },
      maxAttempts: 2,
      baseBackoffMs: 0,
      maxBackoffMs: 0,
    });

    const [completed] = await orchestrator.processBatch([makeJob()]);
    expect(completed.status).toBe("completed");
    expect(completed.source).toBe("dag");
    expect(completed.result.parsed_profile).toEqual({
      skills: ["react", "typescript"],
      experience: { years: 5, roles: [] },
    });
    expect(remembered).toHaveLength(1);
    expect(persisted.at(-1)[1].status).toBe("completed");

    const failing = new PipelineOrchestrator({
      cache,
      parser: { async extractText() { return ""; } },
      async loadFile() { throw new Error("temporary storage outage"); },
      async persist() {},
      maxAttempts: 2,
      baseBackoffMs: 0,
      maxBackoffMs: 0,
    });
    const [retry] = await failing.processBatch([makeJob()]);
    const [deadLetter] = await failing.processBatch([makeJob({ attempts: retry.attempts })]);

    expect(retry.status).toBe("retry_scheduled");
    expect(retry.attempts).toBe(1);
    expect(retry.next_retry_at).not.toBeNull();
    expect(deadLetter.status).toBe("dead_letter");
    expect(deadLetter.attempts).toBe(2);
    expect(deadLetter.next_retry_at).toBeNull();
  });
});