import type { Json } from "@/integrations/supabase/types";

type RadarMetric = {
  key: string;
  label: string;
  candidate: number;
  target: number;
};

const COMMON_SKILLS = ["react", "typescript", "node", "python", "sql", "docker", "graphql", "aws"];

function getNumber(value: Json | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function getMatrixObject(value: Json | null): Record<string, Json | undefined> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function getTargetYears(jobDescription: string): number {
  const mentions = [...jobDescription.matchAll(/(\d{1,2})\+?\s*years?/gi)].map((match) => Number(match[1]));
  if (mentions.length > 0) return Math.max(...mentions);
  return /senior|lead|principal|staff/i.test(jobDescription) ? 7 : 5;
}

export function buildRadarMetrics(scoreMatrix: Json | null, jobDescription: string): RadarMetric[] {
  const matrix = getMatrixObject(scoreMatrix);
  if (!matrix) return [];

  const requiredSkills = COMMON_SKILLS.filter((skill) => jobDescription.toLowerCase().includes(skill));
  const skillCount = getNumber(matrix["skill_count"]);
  const candidateYears = getNumber(matrix["years"]);
  const skillsScore = getNumber(matrix["skills"])
    ?? (skillCount === null ? null : Math.min(100, Math.round((skillCount / Math.max(requiredSkills.length, 4)) * 100)));
  const targetYears = getTargetYears(jobDescription);
  const experienceScore = getNumber(matrix["experience"])
    ?? (candidateYears === null ? null : Math.min(100, Math.round((candidateYears / targetYears) * 100)));
  const overall = getNumber(matrix["match_score"])
    ?? (skillsScore === null || experienceScore === null ? null : Math.round((skillsScore * 0.7) + (experienceScore * 0.3)));
  const seniorRole = /senior|lead|principal|staff/i.test(jobDescription);
  const skillTarget = Math.min(95, 70 + (requiredSkills.length * 3));

  return [
    ...(skillsScore === null ? [] : [{ key: "skills", label: "Skill coverage", candidate: skillsScore, target: skillTarget }]),
    ...(experienceScore === null ? [] : [{ key: "experience", label: "Experience", candidate: experienceScore, target: seniorRole ? 85 : 75 }]),
    ...(overall === null ? [] : [{ key: "match_score", label: "Overall fit", candidate: overall, target: 80 }]),
  ];
}

export function candidateMatchScore(scoreMatrix: Json | null, jobDescription: string): number | null {
  const matrix = getMatrixObject(scoreMatrix);
  const explicitScore = matrix ? getNumber(matrix["match_score"]) : null;
  if (explicitScore !== null) return Math.max(0, Math.min(100, Math.round(explicitScore)));
  const metrics = buildRadarMetrics(scoreMatrix, jobDescription);
  const scores = metrics.filter((metric) => metric.key !== "match_score").map((metric) => metric.candidate);
  if (scores.length === 0) return null;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function pointFor(value: number, index: number, total: number, radius: number, cx: number, cy: number): string {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  const scaledRadius = radius * Math.max(0, Math.min(100, value)) / 100;
  return `${cx + Math.cos(angle) * scaledRadius},${cy + Math.sin(angle) * scaledRadius}`;
}

export function ScoreRadar({ scoreMatrix, jobDescription }: { scoreMatrix: Json | null; jobDescription: string }) {
  const metrics = buildRadarMetrics(scoreMatrix, jobDescription);
  if (metrics.length < 3) {
    return <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">This completed row does not contain enough score dimensions for a radar view.</div>;
  }

  const centerX = 180;
  const centerY = 138;
  const radius = 86;
  const candidatePoints = metrics.map((metric, index) => pointFor(metric.candidate, index, metrics.length, radius, centerX, centerY)).join(" ");
  const targetPoints = metrics.map((metric, index) => pointFor(metric.target, index, metrics.length, radius, centerX, centerY)).join(" ");

  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold">Candidate vs. role threshold</h3>
          <p className="mt-1 text-xs text-muted-foreground">Extracted skills and experience mapped to this job description.</p>
        </div>
        <div className="flex gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2"><i className="size-2.5 rounded-sm bg-primary" />Candidate</span>
          <span className="inline-flex items-center gap-2"><i className="size-2.5 rounded-sm bg-success" />Target</span>
        </div>
      </div>
      <svg viewBox="0 0 360 292" role="img" aria-label="Radar chart comparing candidate skill and experience scores with job thresholds" className="mx-auto mt-3 block h-auto w-full max-w-xl">
        {[25, 50, 75, 100].map((level) => (
          <polygon key={level} points={metrics.map((_, index) => pointFor(level, index, metrics.length, radius, centerX, centerY)).join(" ")} fill="none" stroke="var(--border)" strokeWidth="1" />
        ))}
        {metrics.map((metric, index) => {
          const angle = -Math.PI / 2 + (index * 2 * Math.PI) / metrics.length;
          const endX = centerX + Math.cos(angle) * radius;
          const endY = centerY + Math.sin(angle) * radius;
          const labelX = centerX + Math.cos(angle) * 112;
          const labelY = centerY + Math.sin(angle) * 112;
          return (
            <g key={metric.key}>
              <line x1={centerX} y1={centerY} x2={endX} y2={endY} stroke="var(--border)" strokeWidth="1" />
              <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="middle" className="fill-muted-foreground text-[10px]">{metric.label}</text>
            </g>
          );
        })}
        <polygon points={targetPoints} className="fill-success/10 stroke-success" strokeWidth="2" strokeDasharray="5 4" />
        <polygon points={candidatePoints} className="fill-primary/15 stroke-primary" strokeWidth="2.5" />
        {metrics.map((metric, index) => {
          const angle = -Math.PI / 2 + (index * 2 * Math.PI) / metrics.length;
          const x = centerX + Math.cos(angle) * radius * metric.candidate / 100;
          const y = centerY + Math.sin(angle) * radius * metric.candidate / 100;
          return <circle key={metric.key} cx={x} cy={y} r="4" className="fill-primary stroke-card" strokeWidth="2" />;
        })}
      </svg>
      <div className="grid grid-cols-3 gap-3 border-t border-border pt-4">
        {metrics.map((metric) => (
          <div key={metric.key} className="text-center">
            <div className="text-xl font-semibold tabular-nums text-foreground">{Math.round(metric.candidate)}%</div>
            <div className="mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">{metric.label}</div>
            <div className="mt-1 text-xs text-success">Target {Math.round(metric.target)}%</div>
          </div>
        ))}
      </div>
    </div>
  );
}