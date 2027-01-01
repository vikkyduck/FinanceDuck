import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface YearSelectProps {
  value: number;
  years: number[];
  onChange: (year: number) => void;
}

/** Выбор года: один и тот же на главной и в «Аналитике». */
export const YearSelect = ({ value, years, onChange }: YearSelectProps) => (
  <Select value={value.toString()} onValueChange={(val) => onChange(parseInt(val))}>
    <SelectTrigger className="w-[120px]" data-testid="select-year">
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {years.map((year) => (
        <SelectItem key={year} value={year.toString()}>
          {year}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
