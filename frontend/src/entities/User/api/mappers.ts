import type { User } from "@/shared/api";
import type { Database } from "@/shared/api/database.types";

type Row = Database["public"]["Tables"]["profiles"]["Row"];

/** The profile columns userApi selects. */
export type ProfileRow = Pick<Row, "id" | "name" | "email" | "phone" | "address" | "role" | "created_at">;

/**
 * The profile plus what only Auth knows: the new address of an email change
 * that waits for confirmation. `email` falls back to Auth's when the copy in
 * profiles isn't there.
 */
export function toUser(row: ProfileRow, auth: { email?: string | null; new_email?: string | null }): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email ?? auth.email ?? "",
    phone: row.phone,
    address: row.address,
    role: row.role,
    createdAt: row.created_at,
    pendingEmail: auth.new_email ?? null,
  };
}
