import { ArrowDownWideNarrow, ArrowUpNarrowWide, Calendar, Search, SlidersHorizontal, X } from 'lucide-react';
import { formatMonthLabel, getDefaultDirectionForField, getSortDirectionLabel } from '../lib/calc';
import type { ExpenseSortConfig, ExpenseSortField } from '../types';

interface SortBarProps {
  searchQuery: string;
  onChangeSearch: (query: string) => void;
  sortConfig: ExpenseSortConfig;
  onChangeSort: (next: ExpenseSortConfig) => void;
  availableMonths?: string[];
  selectedMonth?: string;
  onChangeMonth?: (month: string) => void;
  resultCount: number;
  totalCount: number;
}

const BASE_SORT_OPTIONS: Array<{ value: ExpenseSortField; label: string }> = [
  { value: 'date', label: '日付' },
  { value: 'title', label: '店名・用途' },
  { value: 'memo', label: '備考・メモ' },
  { value: 'amount', label: '金額' },
  { value: 'createdAt', label: '登録順' },
];

export function SortBar({
  searchQuery,
  onChangeSearch,
  sortConfig,
  onChangeSort,
  availableMonths,
  selectedMonth = 'all',
  onChangeMonth,
  resultCount,
  totalCount,
}: SortBarProps) {
  const hasQuery = searchQuery.trim().length > 0;
  const sortOptions = hasQuery
    ? [{ value: 'relevance' as const, label: '関連度順' }, ...BASE_SORT_OPTIONS]
    : BASE_SORT_OPTIONS;

  const showMonthFilter = Boolean(onChangeMonth && availableMonths && availableMonths.length > 0);
  const directionLabel = getSortDirectionLabel(sortConfig);
  const isAsc = sortConfig.direction === 'asc';
  const showEmptyLastHint = sortConfig.field === 'title' || sortConfig.field === 'memo';
  const isFiltered = hasQuery || selectedMonth !== 'all';

  return (
    <div className="mb-3 space-y-2">
      {/* Keyword Search Input */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-ink-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="明細をキーワード検索"
          placeholder="店名・メモ・支払者・金額で検索（スペース区切り可）"
          value={searchQuery}
          onChange={(e) => onChangeSearch(e.target.value)}
          className="w-full h-10 pl-9 pr-10 rounded-xl bg-card border border-hairline text-[16px] sm:text-xs text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand [&::-webkit-search-cancel-button]:hidden"
        />
        {searchQuery.length > 0 && (
          <button
            type="button"
            onClick={() => onChangeSearch('')}
            aria-label="検索をクリア"
            className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-paper-deep transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Sort & Filter Row */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[132px] sm:flex-none sm:w-[144px]">
          <SlidersHorizontal
            className="w-3.5 h-3.5 text-ink-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <select
            aria-label="並び替え項目"
            value={sortConfig.field}
            onChange={(e) => {
              const field = e.target.value as ExpenseSortField;
              onChangeSort({ field, direction: getDefaultDirectionForField(field) });
            }}
            className="w-full h-10 pl-8 pr-7 rounded-xl bg-card border border-hairline text-[16px] sm:text-xs font-bold text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand appearance-none cursor-pointer"
          >
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-ink-muted"
          >
            ▾
          </span>
        </div>

        <button
          type="button"
          onClick={() =>
            onChangeSort({
              field: sortConfig.field,
              direction: isAsc ? 'desc' : 'asc',
            })
          }
          aria-label={`並び順を切り替え（現在：${directionLabel}）`}
          className="h-10 px-3 rounded-xl bg-card border border-hairline hover:bg-paper-deep text-xs font-bold text-ink inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          {isAsc ? (
            <ArrowUpNarrowWide className="w-3.5 h-3.5 text-indigo-brand shrink-0" aria-hidden="true" />
          ) : (
            <ArrowDownWideNarrow className="w-3.5 h-3.5 text-indigo-brand shrink-0" aria-hidden="true" />
          )}
          <span>{directionLabel}</span>
        </button>

        {showMonthFilter && (
          <div className="relative flex-1 min-w-[128px] sm:flex-none sm:w-[140px]">
            <Calendar
              className="w-3.5 h-3.5 text-ink-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <select
              aria-label="表示する年月"
              value={selectedMonth}
              onChange={(e) => onChangeMonth?.(e.target.value)}
              className="w-full h-10 pl-8 pr-7 rounded-xl bg-card border border-hairline text-[16px] sm:text-xs font-bold text-ink focus:outline-none focus:ring-2 focus:ring-indigo-brand/30 focus:border-indigo-brand appearance-none cursor-pointer"
            >
              <option value="all">全期間</option>
              {availableMonths?.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-ink-muted"
            >
              ▾
            </span>
          </div>
        )}

        <span className="ml-auto text-[11px] font-num text-ink-muted whitespace-nowrap">
          {isFiltered ? `${resultCount}件 / 全${totalCount}件` : `${resultCount}件`}
        </span>
      </div>

      {showEmptyLastHint && (
        <p className="text-[11px] text-ink-muted px-1">
          ※{sortConfig.field === 'title' ? '店名・用途' : '備考・メモ'}が空欄の記録は末尾に並びます
        </p>
      )}
    </div>
  );
}
