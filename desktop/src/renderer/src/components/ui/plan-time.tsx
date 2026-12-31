import { useState } from 'react';
import { LuCalendarClock, LuChevronLeft, LuChevronRight } from 'react-icons/lu';

const two = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-');

export function localTime(at: number) {
  const d = new Date(at);
  return dayOf(d) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes());
}

export function timeParts(at?: number) {
  const date = at ? localTime(Math.ceil(at / 60000) * 60000) : '';
  return {
    day: date.slice(0, 10),
    hour: date.slice(11, 13),
    minute: date.slice(14, 16),
  };
}

type Parts = ReturnType<typeof timeParts>;

// The native datetime popup owns a separate macOS window. Keep every click
// inside the pet window so focus-following mode still detects outside clicks.
export function PlanTime({
  value,
  onChange,
  disabled,
}: {
  value: Parts;
  onChange: (value: Parts) => void;
  disabled: boolean;
}) {
  const [month, setMonth] = useState<Date>();
  const today = new Date();
  const { day } = value;
  const current = month || today;
  const y = current.getFullYear();
  const m = current.getMonth();
  const choose = (date: Date) => {
    onChange({ ...value, day: dayOf(date) });
    setMonth(undefined);
  };
  const field = (name: 'hour' | 'minute', label: string, limit: number) => (
    <input
      aria-label={label}
      placeholder={label}
      disabled={disabled}
      inputMode="numeric"
      maxLength={2}
      value={value[name]}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const part = e.target.value;
        if (/^\d{0,2}$/.test(part)) onChange({ ...value, [name]: part });
      }}
      onBlur={() => {
        if (value[name].length === 1) onChange({ ...value, [name]: '0' + value[name] });
      }}
      aria-invalid={Number(value[name]) >= limit}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const step = e.key === 'ArrowUp' ? 1 : -1;
        onChange({
          ...value,
          [name]: two((Number(value[name]) + step + limit) % limit),
        });
      }}
    />
  );
  return (
    <div className="plan-time">
      <button
        type="button"
        disabled={disabled}
        aria-label="选择日期"
        aria-expanded={!!month}
        onClick={() => setMonth(month ? undefined : new Date((day || dayOf(today)) + 'T12:00'))}
      >
        <LuCalendarClock /> {day || '选择日期'}
      </button>
      {field('hour', '时', 24)} : {field('minute', '分', 60)}
      {month && !disabled && (
        <div className="plan-calendar">
          <div>
            <button aria-label="上个月" onClick={() => setMonth(new Date(y, m - 1, 1))}>
              <LuChevronLeft />
            </button>
            <strong>
              {y} 年 {m + 1} 月
            </strong>
            <button aria-label="下个月" onClick={() => setMonth(new Date(y, m + 1, 1))}>
              <LuChevronRight />
            </button>
            <button onClick={() => choose(today)}>今天</button>
            <button
              onClick={() =>
                choose(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))
              }
            >
              明天
            </button>
          </div>
          {'一二三四五六日'.split('').map((d) => (
            <span key={d}>{d}</span>
          ))}
          {Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
            const date = new Date(y, m, i + 1);
            const key = dayOf(date);
            return (
              <button
                key={key}
                aria-label={key}
                aria-pressed={key === day}
                disabled={key < dayOf(today)}
                style={i === 0 ? { gridColumnStart: date.getDay() || 7 } : undefined}
                onClick={() => choose(date)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
