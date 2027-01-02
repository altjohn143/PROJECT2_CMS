export const fullAccessRoles = ["executive", "admin"] as const;

export function hasFullAccess(role: string) {
  return fullAccessRoles.some(value => value === role);
}
