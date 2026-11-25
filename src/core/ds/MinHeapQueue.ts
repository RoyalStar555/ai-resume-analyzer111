export interface ResumeJob {
  id: string;
  user_id: string;
  priority_score: number;
  created_at: string | number | Date;
  status: string;
  resume_storage_path: string | null;
  job_description: string;
  attempts?: number;
  next_retry_at?: string | null;
  composite_hash?: string | null;
}

export type JobComparator<T> = (a: T, b: T) => number;

const toEpoch = (v: ResumeJob["created_at"]): number => {
  const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v);
  if (!Number.isFinite(t)) throw new RangeError("Resume job created_at must be a valid timestamp.");
  return t;
};

const assertValidJob = (job: ResumeJob): void => {
  if (!Number.isSafeInteger(job.priority_score)) {
    throw new RangeError("Resume job priority_score must be a safe integer.");
  }
  toEpoch(job.created_at);
};

/** Lower priority_score first; ties broken FIFO by created_at. */
export const compareResumeJobs: JobComparator<ResumeJob> = (a, b) => {
  assertValidJob(a);
  assertValidJob(b);
  return a.priority_score - b.priority_score || toEpoch(a.created_at) - toEpoch(b.created_at);
};

export class MinHeap<T extends ResumeJob = ResumeJob> {
  private readonly heap: T[];
  private readonly compare: JobComparator<T>;

  constructor(items: readonly T[] = [], compare: JobComparator<T> = compareResumeJobs) {
    this.compare = compare;
    items.forEach(assertValidJob);
    this.heap = [...items];
    this.heapify();
  }

  get size(): number {
    return this.heap.length;
  }

  isEmpty(): boolean {
    return this.heap.length === 0;
  }

  peek(): T | undefined {
    return this.heap[0];
  }

  insert(item: T): void {
    assertValidJob(item);
    this.heap.push(item);
    this.siftUp(this.heap.length - 1);
  }

  extractMin(): T | undefined {
    const min = this.heap[0];
    if (min === undefined) return undefined;
    const last = this.heap.pop();
    if (this.heap.length > 0 && last !== undefined) {
      this.heap[0] = last;
      this.siftDown(0);
    }
    return min;
  }

  /** O(n) bottom-up heap construction. */
  private heapify(): void {
    for (let i = Math.floor(this.heap.length / 2) - 1; i >= 0; i--) this.siftDown(i);
  }

  private siftUp(index: number): void {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.compare(this.heap[i], this.heap[parent]) >= 0) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  private siftDown(index: number): void {
    const n = this.heap.length;
    let i = index;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let smallest = i;
      if (l < n && this.compare(this.heap[l], this.heap[smallest]) < 0) smallest = l;
      if (r < n && this.compare(this.heap[r], this.heap[smallest]) < 0) smallest = r;
      if (smallest === i) return;
      this.swap(i, smallest);
      i = smallest;
    }
  }

  private swap(a: number, b: number): void {
    [this.heap[a], this.heap[b]] = [this.heap[b], this.heap[a]];
  }
}

export { MinHeap as MinHeapQueue };
