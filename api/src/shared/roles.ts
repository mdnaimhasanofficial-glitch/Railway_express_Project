/** Roles (auth.md D3) — one source for authz and every feature module. */
export const USER_ROLES = ['passenger', 'operator', 'admin'] as const;

export type UserRole = (typeof USER_ROLES)[number];

export function isUserRole(value: unknown): value is UserRole {
  return USER_ROLES.some((role) => role === value);
}
