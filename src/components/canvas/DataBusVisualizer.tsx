type PipelineCounts = {
  queued: number;
  processing: number;
  completed: number;
  failed: number;
};

type DataBusVisualizerProps = {
  counts: PipelineCounts;
};

const STAGES = [
  { x: 54, label: "MinHeap Triage", count: "queued" },
  { x: 254, label: "O(1) Semantic Cache", count: "processing" },
  { x: 454, label: "DAG Parallel Nodes", count: "processing" },
  { x: 654, label: "Completed / DLQ", count: "finished" },
] as const;

export function DataBusVisualizer({ counts }: DataBusVisualizerProps) {
  const activeJobs = Math.min(3, Math.max(0, counts.queued + counts.processing));
  const stageCount = (stage: (typeof STAGES)[number]["count"]): number => {
    if (stage === "queued") return counts.queued;
    if (stage === "processing") return counts.processing;
    return counts.completed + counts.failed;
  };

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card p-4 shadow-sm sm:p-6">
      <svg
        viewBox="0 0 708 126"
        role="img"
        aria-label={`Pipeline stages: ${counts.queued} queued, ${counts.processing} processing, ${counts.completed} completed, ${counts.failed} dead-lettered`}
        className="h-auto w-full"
      >
        <path d="M54 38 H654" fill="none" stroke="var(--border)" strokeWidth="3" />
        <path d="M54 38 H654" fill="none" stroke="var(--primary)" strokeDasharray="4 9" strokeWidth="1" opacity="0.55" />
        {activeJobs > 0 && Array.from({ length: activeJobs }, (_, index) => (
          <g key={`active-job-${index}`} transform="translate(54 38) scale(1)">
            <circle r="5" className="fill-primary motion-safe:inline motion-reduce:hidden">
              <animateMotion
                path="M0 0 H600"
                begin={`${index * 1.25}s`}
                dur="6s"
                repeatCount="indefinite"
              />
            </circle>
            <circle r="4" cx={index * 10} className="hidden fill-primary motion-reduce:inline" />
          </g>
        ))}
        {STAGES.map((stage, index) => {
          const value = stageCount(stage.count);
          const isActive = index === 0 ? counts.queued > 0 : index < 3 ? counts.processing > 0 : value > 0;
          return (
            <g key={stage.label} transform={`translate(${stage.x} 38) scale(1)`}>
              <circle r="13" className={isActive ? "fill-primary/10 stroke-primary" : "fill-card stroke-border"} strokeWidth="2" />
              <circle r="4" className={isActive ? "fill-primary motion-safe:animate-pulse" : "fill-muted-foreground/50"} />
              <text y="35" textAnchor="middle" className="fill-foreground text-[10px] font-semibold">{value}</text>
              <text y="60" textAnchor="middle" className="fill-muted-foreground text-[9px]">{stage.label}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap justify-between gap-3 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>{counts.queued} queued</span>
        <span>{counts.processing} processing</span>
        <span>{counts.completed} completed</span>
        <span>{counts.failed} in dead-letter queue</span>
      </div>
    </div>
  );
}