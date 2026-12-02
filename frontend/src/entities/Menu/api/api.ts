import { throwIfError, type MenuItem, type MenuKey } from "@/shared/api";
import { publicClient } from "@/shared/supabase/public";
import { toMenuItem, type MenuItemRow } from "./mappers";

export const menuApi = {
  /** The menu's items: `main` group first (the enum's order), each in the editor's order. */
  get: async (key: MenuKey): Promise<MenuItem[]> => {
    const { data, error } = await publicClient()
      .from("menu_item")
      .select("id, title, link, class_name, item_group, menu!inner(key)")
      .eq("menu.key", key)
      .order("item_group")
      .order("position")
      .order("id");
    throwIfError(error);
    return (data as unknown as MenuItemRow[]).map(toMenuItem);
  },
};
