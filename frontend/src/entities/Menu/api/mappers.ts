import type { MenuItem } from "@/shared/api";
import type { Database } from "@/shared/api/database.types";

type Row = Database["public"]["Tables"]["menu_item"]["Row"];

/** The columns menuApi selects. */
export type MenuItemRow = Pick<Row, "id" | "title" | "link" | "class_name" | "item_group">;

export function toMenuItem(row: MenuItemRow): MenuItem {
  return { id: row.id, title: row.title, link: row.link, className: row.class_name, group: row.item_group };
}
