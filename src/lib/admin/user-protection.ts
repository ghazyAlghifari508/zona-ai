export function isProtectedAdminAccount(
  currentAdminId: string | undefined,
  targetUserId: string,
  targetRole: string | null | undefined,
): boolean {
  return currentAdminId === targetUserId || targetRole === 'admin'
}
