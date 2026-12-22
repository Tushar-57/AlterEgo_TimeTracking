/** Where someone who is signed in belongs: setting up first, if they have not. */
export const homeFor = (user: { onboardingCompleted?: boolean } | null | undefined): string =>
  user?.onboardingCompleted ? '/' : '/onboarding';
