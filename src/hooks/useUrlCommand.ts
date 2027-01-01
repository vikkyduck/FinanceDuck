import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Одноразовая команда в адресе (?action=new, ?statusFilter=overdue): применяется и убирается
 * из адреса, поэтому повторный переход по той же ссылке срабатывает снова.
 */
export function useUrlCommand(param: string, apply: (value: string) => void) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get(param);
  useEffect(() => {
    if (value === null) return;
    apply(value);
    const rest = new URLSearchParams(searchParams);
    rest.delete(param);
    setSearchParams(rest, { replace: true });
    // Срабатывает только на появление параметра: сам обработчик и остальные параметры его не перезапускают.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
}
