import type { ReactNode } from 'react';
import skeletonImage from '../../images/Skeleton1.jpg';

/** The frame around signing up, the emailed code, signing in and resetting a password. */
export const AuthShell = ({ title, lead, children, footer }: {
  title: string;
  lead?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) => (
  <main className="flex min-h-[100dvh] flex-col bg-auth-surface sm:p-6 lg:p-8">
    <div className="mx-auto flex w-full max-w-6xl flex-1 overflow-hidden bg-auth-card sm:my-auto sm:max-w-lg sm:flex-none sm:rounded-3xl sm:shadow-xl lg:min-h-[40rem] lg:max-w-6xl">
      <aside className="relative hidden overflow-hidden bg-auth-surface p-12 lg:flex lg:w-1/2 lg:flex-col lg:justify-center" aria-hidden="true">
        <div className="absolute -left-16 -top-16 h-64 w-64 rounded-full bg-auth-accent opacity-20" />
        <div className="absolute -right-8 top-32 h-16 w-16 rounded-full bg-auth-accent-soft opacity-40" />
        <img src={skeletonImage} alt="" className="relative mx-auto w-72 -rotate-6 rounded-lg" />
        <div className="relative mt-10">
          <p className="text-3xl font-bold leading-tight text-auth-ink [text-wrap:balance]">
            There is a version of you who does the things.
          </p>
          <p className="mt-4 max-w-md text-base text-auth-ink/80">
            Alter Ego tracks your time, money and habits, then shows you the gap and helps you close it.
          </p>
        </div>
      </aside>

      <div className="flex w-full flex-col justify-start px-6 pb-10 pt-8 sm:p-10 lg:w-1/2 lg:justify-center lg:p-14">
        <div className="mx-auto w-full max-w-md">
          <p className="mb-8 flex items-center gap-2 text-sm font-semibold text-auth-ink">
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
              <path
                d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
                stroke="currentColor"
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Alter Ego
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-auth-ink sm:text-3xl">{title}</h1>
          {lead && <div className="mt-2 text-sm leading-relaxed text-auth-ink/80">{lead}</div>}
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-8 text-sm text-auth-ink/80">{footer}</div>}
        </div>
      </div>
    </div>
  </main>
);
