import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { denyArchivedSessions } from "./archived-session";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";
import { isHostedRuntime } from "@/lib/security/deploy-env";

/**
 * Server Supabase client for Server Components, Route Handlers and Server
 * Actions. Reads/writes the session cookie via Next's cookie store. The
 * `setAll` try/catch is the documented pattern: cookie writes throw when
 * called from a Server Component render (read-only), and are safely ignored
 * there because middleware refreshes the session on every request instead.
 *
 * `auth.getUser()` reports an archived child account as signed out (see ./archived-session.ts), so a
 * session issued before a parent archived the child stops working in the app immediately.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const forceSecure = isHostedRuntime();

  const client = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...options,
              sameSite: options?.sameSite ?? "lax",
              secure: forceSecure ? true : options?.secure,
            });
          }
        } catch {
          // Called from a Server Component — ignore; middleware handles refresh.
        }
      },
    },
  });

  return denyArchivedSessions(client);
}
