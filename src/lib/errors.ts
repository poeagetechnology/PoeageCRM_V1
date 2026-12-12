/** A message fit to show for a failed save or load. */
export function errorMessage(error: unknown) {
  const code = (error as { code?: string } | null)?.code
  if (code === 'permission-denied') {
    return 'Your role does not allow this. If it should, ask the workspace owner to publish the latest Firestore rules.'
  }
  if (code === 'unavailable') return 'The database cannot be reached. Check your connection.'
  return error instanceof Error ? error.message : 'Please try again.'
}
