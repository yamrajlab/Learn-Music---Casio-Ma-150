import { ArrowRight, Check } from 'lucide-react';
import type { LessonProgress, Song } from '../types';

interface LessonsViewProps {
  lessons: Song[];
  progress: Record<string, LessonProgress>;
  onSelectLesson: (lesson: Song) => void;
}

export function LessonsView({ lessons, progress, onSelectLesson }: LessonsViewProps) {
  const completedCount = lessons.filter((l) => progress[l.id]?.completed).length;
  const pct = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;

  return (
    <section className="mx-auto w-full max-w-[1160px] px-4 py-8 sm:px-6 lg:py-10">
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-[#E4E2DC] pb-6 md:flex-row md:items-end">
        <div>
          <p className="mb-1 text-xs font-medium text-[#78716C]">
            Accelerated 8-Step Curriculum · Built for 49 Keys
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#171614] text-balance">
            Fast-Track Piano Lessons
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#57534E]">
            Skip slow sheet-music memorization. Master landmarks, the four pop chords, smooth
            inversions, and two-hand coordination directly on your Casio MA-150.
          </p>
        </div>

        <div className="min-w-[200px]">
          <div className="mb-1.5 flex items-baseline justify-between text-xs">
            <span className="text-[#57534E]">Course progress</span>
            <span className="font-mono font-semibold text-[#171614]">
              {completedCount}/{lessons.length} done ({pct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E4E2DC]">
            <div
              className="h-full bg-[#047857] transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {lessons.map((lesson) => {
          const st = progress[lesson.id];
          const isDone = Boolean(st?.completed);
          return (
            <article
              key={lesson.id}
              className="flex flex-col justify-between rounded-xl border border-[#E4E2DC] bg-white p-5 transition-colors hover:border-[#C8C3B9]"
            >
              <div>
                <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[#78716C]">
                  <span className="font-mono font-medium">
                    {String(lesson.lessonOrder ?? 0).padStart(2, '0')} · {lesson.lessonMinutes ?? 4} min
                  </span>
                  {isDone ? (
                    <span className="inline-flex items-center gap-1 font-medium text-[#047857]">
                      <Check className="h-3.5 w-3.5" />
                      Completed · {st.bestAccuracy}%
                    </span>
                  ) : (
                    <span>{lesson.difficulty}</span>
                  )}
                </div>

                <h2 className="font-display text-lg font-semibold text-[#171614]">
                  {lesson.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
                  {lesson.lessonGoal || lesson.description}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#F0EDE7] pt-3.5">
                <span className="font-mono text-xs text-[#78716C]">
                  {lesson.keySignature} · {lesson.bpm} BPM
                </span>
                <button
                  type="button"
                  onClick={() => onSelectLesson(lesson)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    isDone
                      ? 'border border-[#D8D4CB] bg-[#F7F6F2] text-[#171614] hover:bg-[#EFECE5]'
                      : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                  }`}
                >
                  {isDone ? 'Review' : 'Start Lesson'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
