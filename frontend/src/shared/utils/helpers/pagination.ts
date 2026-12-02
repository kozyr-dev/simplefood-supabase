import type { PaginationMeta } from "@/shared/api";

/** `{page, pageSize, total, pageCount}` from a count and the page asked for. */
export function paginationMeta(page: number, pageSize: number, total: number): PaginationMeta {
  return { page, pageSize, total, pageCount: Math.ceil(total / pageSize) };
}
