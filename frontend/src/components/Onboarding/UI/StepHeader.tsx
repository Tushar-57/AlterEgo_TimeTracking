import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { BackButton } from './BackButton';

interface StepHeaderProps {
  title: string;
  description: ReactNode;
  onBack?: () => void;
  /** Shown for steps made of several screens, e.g. "Step 2 of 4". */
  progress?: string;
}

/** The same heading on every onboarding step, with Back always in the same place. */
export const StepHeader = ({ title, description, onBack, progress }: StepHeaderProps) => (
  <div className="mb-8">
    {onBack && (
      <div className="mb-4 flex items-center justify-between gap-3">
        <BackButton onClick={onBack} />
        {progress && <span className="text-sm text-muted-foreground">{progress}</span>}
      </div>
    )}
    <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} className="text-center">
      <h2 className="mb-3 text-balance text-2xl font-bold text-foreground sm:text-3xl">{title}</h2>
      <p className="mx-auto max-w-xl text-balance text-muted-foreground">{description}</p>
    </motion.div>
  </div>
);
