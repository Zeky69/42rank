"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import CampusPicker from "./CampusPicker";
import Sentence from "./Sentence";
import { useTexts } from "../LangProvider";
import { isPiscineCursus, poolMonths } from "@/lib/pool-months";

type Campus = { id: number; name: string; country?: string };
type Cursus = { id: number; name: string };

type Props = {
  campuses: Campus[];
  cursuses: Cursus[];
  poolYears: string[];
  currentCampus: string;
  currentCursus: string;
  currentPoolYear: string;
  currentPoolMonth: string;
  myCampusId?: number;
};

export default function Filters({
  campuses,
  cursuses,
  poolYears,
  currentCampus,
  currentCursus,
  currentPoolYear,
  currentPoolMonth,
  myCampusId,
}: Props) {
  const t = useTexts();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const currentCursusName =
    cursuses.find((c) => String(c.id) === currentCursus)?.name ?? "";
  const showPoolMonth = isPiscineCursus(currentCursusName);

  function update(key: string, value: string) {
    const params = new URLSearchParams(window.location.search);
    params.set(key, value);
    params.delete("page");
    if (key === "cursus" && !isPiscineCursus(
      cursuses.find((c) => String(c.id) === value)?.name ?? "",
    )) {
      params.delete("month");
    }
    startTransition(() => {
      router.push(`/ranking?${params.toString()}`);
    });
  }

  const months = poolMonths(t.locale);
  const month = months.find((m) => m.value === currentPoolMonth);

  // Le titre est le filtre : chaque mot souligné ouvre son choix.
  return (
    <h1 className={`sentence${pending ? " pending" : ""}`} aria-busy={pending}>
      <Sentence
        text={
          (currentCampus === "all" ? t.filters.sentenceAll : t.filters.sentence) +
          (showPoolMonth ? ", {month}" : "")
        }
        parts={{
          cursus: (
            <WordSelect
              label={t.filters.cursus}
              text={currentCursusName || `cursus ${currentCursus}`}
              value={currentCursus}
              disabled={pending}
              onChange={(v) => update("cursus", v)}
              options={cursuses.map((c) => ({ value: String(c.id), label: c.name }))}
            />
          ),
          campus: (
            <CampusPicker
              campuses={campuses}
              currentCampus={currentCampus}
              myCampusId={myCampusId}
              disabled={pending}
              onSelect={(v) => update("campus", v)}
            />
          ),
          year: (
            <WordSelect
              label={t.filters.year}
              text={currentPoolYear}
              value={currentPoolYear}
              disabled={pending}
              onChange={(v) => update("pool", v)}
              options={poolYears.map((y) => ({ value: y, label: y }))}
            />
          ),
          month: (
            <WordSelect
              label={t.filters.period}
              text={month?.inline ?? t.filters.periodsInline}
              value={currentPoolMonth}
              disabled={pending}
              onChange={(v) => update("month", v)}
              options={[{ value: "all", label: t.filters.periods }, ...months]}
            />
          ),
        }}
      />
    </h1>
  );
}

// Un <select> natif transparent posé sur le mot : apparence de texte, mais
// clavier, lecteur d'écran et roue mobile restent ceux du système.
function WordSelect({
  label,
  text,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  text: string;
  value: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <span className="word word-select">
      <span aria-hidden="true">{text}</span>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}
