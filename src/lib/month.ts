export interface MonthSelection {
  year: number;
  month: number; // 0-indexed (0 = January, 11 = December)
}

export const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const getCurrentMonth = (): MonthSelection => {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
};

export const isSameMonth = (a: MonthSelection, b: MonthSelection): boolean =>
  a.year === b.year && a.month === b.month;

export const isCurrentMonth = (selection: MonthSelection): boolean =>
  isSameMonth(selection, getCurrentMonth());

export const getMonthKey = ({ year, month }: MonthSelection): string =>
  `${year}-${String(month + 1).padStart(2, "0")}`;

export const formatMonthLabel = ({ year, month }: MonthSelection): string =>
  new Date(year, month, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

export const shiftMonth = (
  selection: MonthSelection,
  delta: number
): MonthSelection => {
  const date = new Date(selection.year, selection.month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
};

export const isFutureMonth = (
  year: number,
  month: number,
  current: MonthSelection = getCurrentMonth()
): boolean => year > current.year || (year === current.year && month > current.month);
