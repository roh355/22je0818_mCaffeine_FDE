import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

interface DatePickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const parseDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.getFullYear() === Number(match[1]) &&
    date.getMonth() === Number(match[2]) - 1 &&
    date.getDate() === Number(match[3])
    ? date
    : null;
};

const toValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const monthLabel = (date: Date) =>
  new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);

const fullDateLabel = (date: Date) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(date);

export function DatePicker({
  id,
  value,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
}: DatePickerProps) {
  const selectedDate = parseDate(value);
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(
    () => selectedDate ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const today = new Date();
  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const leadingDays = (monthStart.getDay() + 6) % 7;
  const daysInMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    0,
  ).getDate();
  const cellCount = Math.ceil((leadingDays + daysInMonth) / 7) * 7;

  useEffect(() => {
    if (selectedDate) setVisibleMonth(selectedDate);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const closeWhenOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !pickerRef.current?.contains(event.target))
        setOpen(false);
    };
    document.addEventListener('pointerdown', closeWhenOutside);
    return () => document.removeEventListener('pointerdown', closeWhenOutside);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const focusDate = selectedDate ?? today;
    window.requestAnimationFrame(() =>
      document.getElementById(`${id}-day-${toValue(focusDate)}`)?.focus(),
    );
  }, [open]);

  function chooseDate(date: Date) {
    onChange(toValue(date));
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function shiftMonth(amount: number) {
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  }

  return (
    <div className="date-picker" ref={pickerRef}>
      <button
        ref={triggerRef}
        id={id}
        className="date-picker-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => {
          if (!open && selectedDate) setVisibleMonth(selectedDate);
          setOpen((current) => !current);
        }}
      >
        <CalendarDays size={16} aria-hidden="true" />
        <span>
          {selectedDate
            ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(selectedDate)
            : 'Choose date'}
        </span>
        <ChevronDown className="date-picker-caret" size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="date-picker-popover"
          role="dialog"
          aria-label="Choose purchase order date"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          <div className="date-picker-header">
            <button
              className="date-picker-nav"
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <strong>{monthLabel(visibleMonth)}</strong>
            <button
              className="date-picker-nav"
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="date-picker-weekdays" aria-hidden="true">
            {weekdays.map((day, index) => (
              <span className="date-picker-weekday" key={`${day}-${index}`}>
                {day}
              </span>
            ))}
          </div>
          <div className="date-picker-grid" role="group" aria-label={monthLabel(visibleMonth)}>
            {Array.from({ length: cellCount }, (_, index) => {
              const dayNumber = index - leadingDays + 1;
              if (dayNumber < 1 || dayNumber > daysInMonth) {
                return <span className="date-picker-blank" aria-hidden="true" key={index} />;
              }
              const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), dayNumber);
              const dateValue = toValue(date);
              const isToday = toValue(today) === dateValue;
              return (
                <button
                  className="date-picker-day"
                  type="button"
                  id={`${id}-day-${dateValue}`}
                  key={dateValue}
                  aria-label={fullDateLabel(date)}
                  aria-pressed={value === dateValue}
                  aria-current={isToday ? 'date' : undefined}
                  onKeyDown={(event) => {
                    const delta =
                      event.key === 'ArrowLeft'
                        ? -1
                        : event.key === 'ArrowRight'
                          ? 1
                          : event.key === 'ArrowUp'
                            ? -7
                            : event.key === 'ArrowDown'
                              ? 7
                              : 0;
                    if (!delta) return;
                    event.preventDefault();
                    const next = new Date(
                      date.getFullYear(),
                      date.getMonth(),
                      date.getDate() + delta,
                    );
                    setVisibleMonth(new Date(next.getFullYear(), next.getMonth(), 1));
                    window.requestAnimationFrame(() =>
                      document.getElementById(`${id}-day-${toValue(next)}`)?.focus(),
                    );
                  }}
                  onClick={() => chooseDate(date)}
                >
                  {dayNumber}
                </button>
              );
            })}
          </div>
          <div className="date-picker-footer">
            <span>{selectedDate ? fullDateLabel(selectedDate) : 'No date selected'}</span>
            <button type="button" className="date-picker-today" onClick={() => chooseDate(today)}>
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
