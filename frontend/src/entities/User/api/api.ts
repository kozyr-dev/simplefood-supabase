import { ApiError, throwIfError, type User } from "@/shared/api";
import { supabase } from "@/shared/supabase/client";
import { toUser, type ProfileRow } from "./mappers";

const COLUMNS = "id, name, email, phone, address, role, created_at";

/** What a profile update takes: only the fields sent change; `null` clears phone or address. */
export interface ProfileChanges {
  name?: string;
  phone?: string | null;
  address?: string | null;
}

/** Who Auth says the user is: the session's user (or its fields). */
export interface AuthUser {
  id: string;
  email?: string | null;
  new_email?: string | null;
}

/** The session's user, read from the cookies (no request). */
async function sessionUser(): Promise<AuthUser> {
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new ApiError(401, "UNAUTHORIZED", "Not signed in");
  return data.session.user;
}

export const userApi = {
  /**
   * The user's profile. Filtered by id on purpose: RLS lets staff read every
   * profile.
   */
  load: async (authUser: AuthUser): Promise<User> => {
    const { data, error } = await supabase().from("profiles").select(COLUMNS).eq("id", authUser.id).single();
    throwIfError(error);
    return toUser(data as ProfileRow, authUser);
  },

  /** Name, phone and address: the only columns customers may update (column grants). */
  update: async (changes: ProfileChanges): Promise<User> => {
    const authUser = await sessionUser();
    const { data, error } = await supabase()
      .from("profiles")
      .update(changes)
      .eq("id", authUser.id)
      .select(COLUMNS)
      .single();
    throwIfError(error);
    return toUser(data as ProfileRow, authUser);
  },
};
