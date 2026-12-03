/** Only a platform admin who is not the host sees the admin end control. */
export function canAdminEndStream(
  user: { id: number; role?: string | null } | null | undefined,
  hostId: number | undefined,
): boolean {
  return !!user && user.role === "admin" && user.id !== hostId;
}
