export interface WeeklyInterval {
  weekday: number;
  start: string;
  end: string;
}

export interface IntervalProblem {
  index: number;
  reason: "order" | "overlap";
}

/** Las horas vienen validadas como HH:MM, así que se comparan como texto. Rangos [start, end). */
export function findIntervalProblem(intervals: readonly WeeklyInterval[]): IntervalProblem | null {
  for (const [index, current] of intervals.entries()) {
    if (current.start >= current.end) return { index, reason: "order" };
    const clashes = intervals
      .slice(0, index)
      .some((other) => other.weekday === current.weekday && current.start < other.end && other.start < current.end);
    if (clashes) return { index, reason: "overlap" };
  }
  return null;
}
