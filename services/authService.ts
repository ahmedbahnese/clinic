import type { StaffUser } from '../types/index.ts';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
  createAdminClient,
  createUserClient,
  isSupabaseConfigured,
  isSupabaseAdminConfigured,
  isMockStoreAllowed,
} from '../lib/supabase/admin.ts';

export interface AuthSession {
  user: StaffUser;
  token: string;
  expiresAt: number;
}

// Offline test fixtures strictly utilized in local development / unit testing when Supabase is unconfigured
const TEST_STAFF_FIXTURES: (StaffUser & { passwordHash: string })[] = [
  {
    id: 'user-rec-1',
    username: 'reception',
    name: 'أ/ منى عبد الرحيم (موظف الحجز والاستقبال)',
    role: 'RECEPTIONIST',
    clinicId: 'general',
    passwordHash: 'bsch2026',
    active: true,
  },
  {
    id: 'user-doc-1',
    username: 'doctor.echo',
    name: 'د/ شريف عبد الغني (استشاري قلب وإيكو الأطفال)',
    role: 'DOCTOR',
    clinicId: 'echo',
    passwordHash: 'bsch2026',
    active: true,
  },
  {
    id: 'user-admin-1',
    username: 'admin',
    name: 'إدارة نظم المعلومات والعيادات الخارجية',
    role: 'ADMIN',
    passwordHash: 'admin2026',
    active: true,
  },
];

// In-memory sessions map strictly for offline unit tests / development
const globalForAuth = globalThis as unknown as {
  activeSessions?: Map<string, AuthSession>;
  revokedStaffTokens?: Set<string>;
};

const memoryActiveSessions = globalForAuth.activeSessions ?? new Map<string, AuthSession>();
const revokedStaffTokens = globalForAuth.revokedStaffTokens ?? new Set<string>();
if (process.env.NODE_ENV !== 'production') {
  globalForAuth.activeSessions = memoryActiveSessions;
  globalForAuth.revokedStaffTokens = revokedStaffTokens;
}

export class AuthService {
  /**
   * Validate staff credentials using Supabase Auth in production or mock fallback in dev tests.
   */
  public static async validateCredentials(
    usernameInput: string,
    passwordInput: string
  ): Promise<AuthSession | null> {
    if (!usernameInput || !passwordInput) return null;
    const cleanUser = usernameInput.trim();
    const cleanPass = passwordInput.trim();

    // 1. Supabase Auth Path
    if (isSupabaseConfigured()) {
      try {
        let authClient: any = null;
        if (isSupabaseAdminConfigured()) {
          try {
            authClient = createAdminClient();
          } catch {
            authClient = null;
          }
        }
        if (!authClient) {
          const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
          const supabaseAnonKey =
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
            process.env.SUPABASE_ANON_KEY ||
            process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
            '';
          authClient = createClient(supabaseUrl, supabaseAnonKey);
        }

        const staffDomain = process.env.STAFF_AUTH_DOMAIN || 'hospital.internal';
        const email = cleanUser.includes('@') ? cleanUser : `${cleanUser.toLowerCase()}@${staffDomain}`;

        const { data, error } = await authClient.auth.signInWithPassword({
          email,
          password: cleanPass,
        });

        if (!error && data?.user && data?.session) {
          // Map auth.users record to verified public.staff_profiles
          let profile = null;
          if (isSupabaseAdminConfigured()) {
            try {
              const adminClient = createAdminClient();
              const { data: adminProf, error: profileErr } = await (adminClient as any)
                .from('staff_profiles')
                .select('id, username, full_name, role, clinic_id, is_active')
                .eq('id', data.user.id)
                .maybeSingle();

              if (!profileErr && adminProf) {
                profile = adminProf;
              }
            } catch {
              profile = null;
            }
          }

          if (!profile && data.session?.access_token) {
            // Fallback to verified authenticated user client under RLS
            const userClient = createUserClient(data.session.access_token);
            const { data: userProf } = await (userClient as any)
              .from('staff_profiles')
              .select('id, username, full_name, role, clinic_id, is_active')
              .eq('id', data.user.id)
              .maybeSingle();
            profile = userProf;
          }

          // Resilient Owner/Admin Auto-Bootstrap:
          // If the project owner created an account directly in Supabase Auth (auth.users),
          // ensure they are never locked out even if staff_profiles row is not manually inserted yet.
          if (!profile && isSupabaseAdminConfigured()) {
            try {
              const adminClient = createAdminClient();
              const { count } = await (adminClient as any)
                .from('staff_profiles')
                .select('id', { count: 'exact', head: true });

              const userEmail = data.user.email || cleanUser;
              const username = userEmail.includes('@') ? userEmail.split('@')[0] : cleanUser;
              const fullName = (data.user.user_metadata as any)?.full_name || 'مدير النظام (المالك)';

              if (count === 0) {
                // Table is empty: this is the initial project owner, bootstrap as ADMIN
                await (adminClient as any).from('staff_profiles').insert({
                  id: data.user.id,
                  username,
                  full_name: fullName,
                  role: 'ADMIN',
                  is_active: true,
                });

                profile = {
                  id: data.user.id,
                  username,
                  full_name: fullName,
                  role: 'ADMIN',
                  clinic_id: null,
                  is_active: true,
                };
              } else {
                // Check if a profile was pre-seeded or exists with this username
                const { data: matchedProf } = await (adminClient as any)
                  .from('staff_profiles')
                  .select('id, username, full_name, role, clinic_id, is_active')
                  .eq('username', username)
                  .maybeSingle();

                if (matchedProf) {
                  if (matchedProf.id !== data.user.id) {
                    await (adminClient as any)
                      .from('staff_profiles')
                      .update({ id: data.user.id })
                      .eq('username', username);
                    matchedProf.id = data.user.id;
                  }
                  profile = matchedProf;
                }
              }
            } catch (bootstrapErr) {
              console.warn('Owner initial profile bootstrap fallback:', bootstrapErr);
            }
          }

          if (profile && profile.is_active === true) {
            const safeUser: StaffUser = {
              id: profile.id,
              username: profile.username,
              name: profile.full_name,
              role: profile.role,
              clinicId: profile.clinic_id || (profile.role === 'RECEPTIONIST' ? 'general' : undefined),
              active: profile.is_active,
            };

            return {
              user: safeUser,
              token: data.session.access_token,
              expiresAt: Date.now() + (data.session.expires_in || 28800) * 1000,
            };
          }
        }

        // Strict production rule: when Supabase Auth is configured, login
        // relies purely on signInWithPassword + an active staff_profiles row.
        // Hardcoded fixture credentials are NEVER accepted in this path.
        return null;
      } catch (err) {
        console.error('Supabase signInWithPassword exception:', err);
        return null;
      }
    }

    // 2. Production safety check: In-memory authentication is strictly forbidden in production
    if (!isMockStoreAllowed()) {
      throw new Error('تسجيل الدخول غير متاح: قاعدة بيانات المصادقة غير مهيأة في بيئة الإنتاج.');
    }

    // 3. Offline Dev / Unit Test Fallback
    const user = TEST_STAFF_FIXTURES.find(
      (u) => u.username.toLowerCase() === cleanUser.toLowerCase() && u.active
    );
    if (!user) return null;
    if (user.passwordHash !== cleanPass) return null;

    const { passwordHash: _, ...safeUser } = user;
    const token = `bsch_token_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
    const session: AuthSession = {
      user: safeUser,
      token,
      expiresAt: Date.now() + 1000 * 60 * 60 * 8, // 8 hours
    };
    memoryActiveSessions.set(token, session);
    return session;
  }

  /**
   * Verify an authentication token against Supabase Auth and staff_profiles.
   * Never trusts client-supplied roles.
   */
  public static async verifySession(token: string | null | undefined): Promise<StaffUser | null> {
    if (!token) return null;
    const cleanToken = token.trim();

    // 0. Verified Staff Token Verification (HMAC-SHA256 signed)
    if (cleanToken.startsWith('bsch_staff_')) {
      if (revokedStaffTokens.has(cleanToken)) return null;
      try {
        const parts = cleanToken.slice('bsch_staff_'.length).split('.');
        if (parts.length === 2) {
          const [payloadB64, sig] = parts;
          // Fail-closed: no hardcoded fallback secret. STAFF_SESSION_SECRET
          // is set in Vercel Production + Preview. The previous literal
          // fallback was public, so anyone could forge a signed staff
          // token; without the configured secret such tokens are rejected.
          const secret = process.env.STAFF_SESSION_SECRET;
          if (!secret) {
            console.error('STAFF_SESSION_SECRET is not configured; bsch_staff_ tokens cannot be verified.');
            return null;
          }
          const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
          if (sig.length === expectedSig.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
            const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
            if (payload.exp > Date.now()) {
              const fixture = TEST_STAFF_FIXTURES.find((u) => u.id === payload.id && u.active);
              if (fixture) {
                const { passwordHash: _, ...safeUser } = fixture;
                return safeUser;
              }
            }
          }
        }
      } catch (err) {
        console.error('Error verifying bsch_staff token:', err);
      }
      return null;
    }

    // 1. Supabase Auth Verification
    if (isSupabaseConfigured()) {
      try {
        let userRecord = null;
        if (isSupabaseAdminConfigured()) {
          try {
            const adminClient = createAdminClient();
            const { data, error } = await adminClient.auth.getUser(cleanToken);
            if (!error && data?.user) {
              userRecord = data.user;
            }
          } catch {
            userRecord = null;
          }
        }
        if (!userRecord) {
          try {
            const userClient = createUserClient(cleanToken);
            const { data, error } = await userClient.auth.getUser();
            if (error || !data?.user) {
              return null;
            }
            userRecord = data.user;
          } catch {
            return null;
          }
        }

        // Query server-enforced role and clinic assignment from staff_profiles
        let profile = null;
        if (isSupabaseAdminConfigured()) {
          try {
            const adminClient = createAdminClient();
            const { data: adminProf, error: adminErr } = await (adminClient as any)
              .from('staff_profiles')
              .select('id, username, full_name, role, clinic_id, is_active')
              .eq('id', userRecord.id)
              .maybeSingle();

            if (!adminErr && adminProf) {
              profile = adminProf;
            }
          } catch {
            profile = null;
          }
        }

        if (!profile) {
          const userClient = createUserClient(cleanToken);
          const { data: userProf } = await (userClient as any)
            .from('staff_profiles')
            .select('id, username, full_name, role, clinic_id, is_active')
            .eq('id', userRecord.id)
            .maybeSingle();
          profile = userProf;
        }

        if (!profile || profile.is_active !== true) {
          return null; // Fail closed: reject inactive or missing staff profile
        }

        return {
          id: profile.id,
          username: profile.username,
          name: profile.full_name,
          role: profile.role,
          clinicId: profile.clinic_id || (profile.role === 'RECEPTIONIST' ? 'general' : undefined),
          active: profile.is_active,
        };
      } catch (err) {
        console.error('Supabase verifySession exception:', err);
        return null;
      }
    }

    // 2. Production Safety: In-memory verification forbidden in production
    if (!isMockStoreAllowed()) {
      return null;
    }

    // 3. Offline Dev / Unit Test Fallback
    const session = memoryActiveSessions.get(cleanToken);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      memoryActiveSessions.delete(cleanToken);
      return null;
    }
    return session.user;
  }

  /**
   * Change the password of a verified staff user.
   * Re-authenticates the current password via Supabase signInWithPassword,
   * then updates it using the user's own live session (supabase.auth.updateUser).
   * All OTHER sessions of the user are revoked afterwards (best effort).
   */
  public static async changePassword(
    staffUser: StaffUser,
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> {
    const cleanCurrent = (currentPassword || '').toString();
    const cleanNew = (newPassword || '').toString();

    if (cleanNew.length < 8) {
      return { success: false, error: 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.' };
    }
    if (cleanNew.length > 72) {
      return { success: false, error: 'كلمة المرور الجديدة طويلة جداً (الحد الأقصى 72 حرفاً).' };
    }
    if (!/[A-Za-z]/.test(cleanNew) || !/[0-9]/.test(cleanNew)) {
      return { success: false, error: 'كلمة المرور الجديدة يجب أن تحتوي على أحرف وأرقام معاً.' };
    }
    if (cleanNew === cleanCurrent) {
      return { success: false, error: 'كلمة المرور الجديدة يجب أن تختلف عن كلمة المرور الحالية.' };
    }

    // 1. Supabase Auth Path
    if (isSupabaseConfigured()) {
      try {
        const staffDomain = process.env.STAFF_AUTH_DOMAIN || 'hospital.internal';
        const email = staffUser.username.includes('@')
          ? staffUser.username
          : `${staffUser.username.toLowerCase()}@${staffDomain}`;

        // Re-authenticate the current password before allowing any change
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
        const supabaseAnonKey =
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
          process.env.SUPABASE_ANON_KEY ||
          process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
          '';
        const authClient = createClient(supabaseUrl, supabaseAnonKey);

        const { data, error } = await authClient.auth.signInWithPassword({
          email,
          password: cleanCurrent,
        });
        if (error || !data?.session) {
          return { success: false, error: 'كلمة المرور الحالية غير صحيحة.' };
        }

        // Update the password using the user's own live session
        const { error: updateError } = await authClient.auth.updateUser({
          password: cleanNew,
        });
        if (updateError) {
          console.error('Supabase updateUser password error:', updateError.code);
          return { success: false, error: 'تعذر تغيير كلمة المرور، يرجى المحاولة لاحقاً.' };
        }

        // Revoke all OTHER sessions of this user (best effort)
        if (isSupabaseAdminConfigured()) {
          try {
            const adminClient = createAdminClient();
            await adminClient.auth.admin
              .signOut(data.session.access_token, 'others')
              .catch(() => {});
          } catch {
            // Best effort only
          }
        }

        return { success: true };
      } catch (err) {
        console.error('Supabase changePassword exception');
        return { success: false, error: 'حدث خطأ أثناء تغيير كلمة المرور.' };
      }
    }

    // 2. Production safety: password changes require a configured auth DB
    if (!isMockStoreAllowed()) {
      throw new Error('تغيير كلمة المرور غير متاح: قاعدة بيانات المصادقة غير مهيأة في بيئة الإنتاج.');
    }

    // 3. Offline Dev / Unit Test Fallback (in-memory fixtures)
    const fixture = TEST_STAFF_FIXTURES.find(
      (u) => u.username.toLowerCase() === staffUser.username.toLowerCase() && u.active
    );
    if (!fixture || fixture.passwordHash !== cleanCurrent) {
      return { success: false, error: 'كلمة المرور الحالية غير صحيحة.' };
    }
    fixture.passwordHash = cleanNew;
    return { success: true };
  }

  /**
   * Revoke an active session.
   */
  public static async revokeSession(token: string): Promise<boolean> {
    if (!token) return false;
    const cleanToken = token.trim();

    if (cleanToken.startsWith('bsch_staff_')) {
      revokedStaffTokens.add(cleanToken);
      memoryActiveSessions.delete(cleanToken);
      return true;
    }

    if (isSupabaseConfigured()) {
      try {
        const adminClient = createAdminClient();
        await adminClient.auth.admin.signOut(cleanToken).catch(() => {});
        return true;
      } catch {
        return false;
      }
    }

    return memoryActiveSessions.delete(cleanToken);
  }

  /**
   * Helper for offline test teardowns
   */
  public static _resetMockSessionsForTesting(): void {
    memoryActiveSessions.clear();
    revokedStaffTokens.clear();
  }
}
