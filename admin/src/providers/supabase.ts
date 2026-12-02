import { createClient } from '@supabase/supabase-js';
import type { Database } from '../database.types';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../env';

/**
 * The admin's one Supabase client. The session is kept in this origin's
 * localStorage (the admin has its own domain, separate from the site's
 * session) and refreshed by supabase-js.
 */
export const supabase = createClient<Database>(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
);
