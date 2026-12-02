import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar, ChevronLeft, ChevronRight, Loader2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  MONTH_SHORT_NAMES,
  MonthSelection,
  formatMonthLabel,
  getCurrentMonth,
  isFutureMonth,
  isSameMonth,
  shiftMonth,
} from "@/lib/month";

interface MonthSelectorProps {
  value: MonthSelection;
  onChange: (next: MonthSelection) => void;
  isLoading?: boolean;
}

export const MonthSelector = ({
  value,
  onChange,
  isLoading = false,
}: MonthSelectorProps) => {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(value.year);

  const current = getCurrentMonth();
  const viewingCurrentMonth = isSameMonth(value, current);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setViewYear(value.year);
    }
    setOpen(nextOpen);
  };

  const handleSelectMonth = (year: number, month: number) => {
    if (isFutureMonth(year, month, current)) return;
    onChange({ year, month });
    setOpen(false);
  };

  const handlePrevMonth = () => {
    onChange(shiftMonth(value, -1));
  };

  const handleNextMonth = () => {
    const next = shiftMonth(value, 1);
    if (isFutureMonth(next.year, next.month, current)) return;
    onChange(next);
  };

  const handleResetToCurrent = () => {
    onChange(current);
    setOpen(false);
  };

  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center">
        <Button
          variant="outline"
          size="sm"
          onClick={handlePrevMonth}
          className="rounded-r-none border-r-0 px-2"
          aria-label="Previous month"
          title="Previous month"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>

        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="rounded-none gap-2 min-w-[168px] justify-center font-medium"
              aria-label="Select month"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Calendar className="w-4 h-4" />
              )}
              <span>{formatMonthLabel(value)}</span>
            </Button>
          </PopoverTrigger>

          <PopoverContent align="start" className="w-64 p-3">
            <div className="flex items-center justify-between mb-3">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setViewYear((y) => y - 1)}
                aria-label="Previous year"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-sm font-semibold tabular-nums">{viewYear}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setViewYear((y) => Math.min(current.year, y + 1))}
                disabled={viewYear >= current.year}
                aria-label="Next year"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {MONTH_SHORT_NAMES.map((name, monthIdx) => {
                const disabled = isFutureMonth(viewYear, monthIdx, current);
                const selected = value.year === viewYear && value.month === monthIdx;
                const isTodayMonth =
                  current.year === viewYear && current.month === monthIdx;

                return (
                  <Button
                    key={name}
                    variant={selected ? "default" : "ghost"}
                    size="sm"
                    disabled={disabled}
                    onClick={() => handleSelectMonth(viewYear, monthIdx)}
                    className={cn(
                      "h-8 text-xs font-medium",
                      isTodayMonth && !selected && "border border-primary/50"
                    )}
                  >
                    {name}
                  </Button>
                );
              })}
            </div>

            {!viewingCurrentMonth && (
              <div className="mt-3 pt-2 border-t">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleResetToCurrent}
                  className="w-full h-8 text-xs gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Current month
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>

        <Button
          variant="outline"
          size="sm"
          onClick={handleNextMonth}
          disabled={viewingCurrentMonth}
          className="rounded-l-none border-l-0 px-2"
          aria-label="Next month"
          title="Next month"
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {!viewingCurrentMonth && (
        <Button
          variant="ghost"
          size="sm"
          onClick={handleResetToCurrent}
          className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          title="Return to current month"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          This month
        </Button>
      )}
    </div>
  );
};
