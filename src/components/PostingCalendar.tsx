"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
export function PostingCalendar({
  value,
  onChange,
  dates = [],
}: {
  value: string;
  onChange: (value: string) => void;
  dates?: string[];
}) {
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const first = new Date(month);
  first.setDate(1 - ((first.getDay() + 6) % 7));
  const stamp = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return (
    <div className="posting-calendar">
      <header>
        <strong>
          {month
            .toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
            .replace(" г.", "")}
        </strong>
        <button
          aria-label="Предыдущий месяц"
          onClick={() =>
            setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
          }
        >
          <ChevronLeft size={18} />
        </button>
        <button
          aria-label="Следующий месяц"
          onClick={() =>
            setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
          }
        >
          <ChevronRight size={18} />
        </button>
      </header>
      <div className="posting-calendar-grid">
        {["П", "В", "С", "Ч", "П", "С", "В"].map((day, i) => (
          <span key={i}>{day}</span>
        ))}
        {Array.from(
          {
            length:
              Math.ceil(
                (((month.getDay() + 6) % 7) +
                  new Date(
                    month.getFullYear(),
                    month.getMonth() + 1,
                    0,
                  ).getDate()) /
                  7,
              ) * 7,
          },
          (_, i) => {
            const d = new Date(first);
            d.setDate(d.getDate() + i);
            const key = stamp(d),
              count = dates.filter((x) => x.startsWith(key)).length;
            return (
              <button
                key={key}
                className={`${d.getMonth() !== month.getMonth() ? "outside" : ""} ${value === key ? "selected" : ""}`}
                onClick={() => onChange(value === key ? "" : key)}
              >
                {d.getDate()}
                {count > 0 && <small>{count}</small>}
              </button>
            );
          },
        )}
      </div>
    </div>
  );
}
