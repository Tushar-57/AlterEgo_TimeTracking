import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LoadingStep } from '../utils/onboardingUtils';
import ParticleBackground from './ParticleBackground';

interface LoadingScreenProps {
  onComplete: () => void;
}

const LoadingScreen: React.FC<LoadingScreenProps> = ({ onComplete }) => {
  const [currentStep, setCurrentStep] = useState(0);
  const [progress, setProgress] = useState(0);
  // Held in a ref so a parent re-render (a new inline callback) does not
  // restart the sequence from the top.
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const loadingSteps: LoadingStep[] = [
    { message: 'Building your personal growth space...', progress: 25 },
    { message: 'Customizing your experience...', progress: 50 },
    { message: 'Preparing your coaching environment...', progress: 75 },
    { message: 'Ready when you are...', progress: 100 },
  ];

  useEffect(() => {
    const stepDuration = 1200; // Reduced for smoother pacing
    const timer = setInterval(() => {
      setCurrentStep((prev) => {
        if (prev < loadingSteps.length - 1) {
          return prev + 1;
        }
        clearInterval(timer);
        setTimeout(() => onCompleteRef.current(), 800);
        return prev;
      });
    }, stepDuration);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const targetProgress = loadingSteps[currentStep].progress;
    const duration = 800; // Smoother progress animation
    const steps = 60;
    const increment = (targetProgress - progress) / steps;

    const progressTimer = setInterval(() => {
      setProgress((prev) => {
        const next = Math.min(prev + increment, targetProgress);
        return Number(next.toFixed(1));
      });
    }, duration / steps);

    return () => clearInterval(progressTimer);
  }, [currentStep]);

  return (
    <div className="fixed inset-0 bg-background flex items-center justify-center">
      <ParticleBackground />
      <div className="relative z-10 w-full max-w-md px-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentStep}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
            className="bg-card/90 backdrop-blur-md rounded-2xl p-8 border border-border shadow-xl text-center"
          >
            <h2 className="text-2xl font-semibold text-foreground mb-6">
              {loadingSteps[currentStep].message}
            </h2>
            <div className="bg-accent rounded-full h-3 overflow-hidden">
              <motion.div
                className="h-full bg-gradient-to-r from-primary to-primary/70"
                initial={{ width: 0 }}
                animate={{ width: `${progress}%` }}
                transition={{ duration: 0.6, ease: 'easeInOut' }}
              />
            </div>
            <p className="text-muted-foreground text-sm mt-4 font-medium">
              {progress}% Complete
            </p>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};

export default LoadingScreen;