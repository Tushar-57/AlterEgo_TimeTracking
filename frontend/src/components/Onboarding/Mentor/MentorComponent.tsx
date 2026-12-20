import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mentor, MentorArchetype, CoachingStyle } from '../utils/onboardingUtils';
import { AVATARS, RANDOM_NAMES } from '../utils/onboardingUtils';
import { Brain, Lightbulb, Target, Compass, Map, Users, Heart, Sparkles, Zap, Shield, CheckCircle } from 'lucide-react';
import { StepHeader } from '../UI/StepHeader';

interface StepMentorProps {
  onSelect: (mentor: Mentor) => void;
  onBack: () => void;
}

const StepMentor: React.FC<StepMentorProps> = ({ onSelect, onBack }) => {
  const [currentSubStep, setCurrentSubStep] = useState<'archetype' | 'style' | 'name' | 'avatar'>('archetype');
  const [archetype, setArchetype] = useState<MentorArchetype | null>(null);
  const [style, setStyle] = useState<CoachingStyle | null>(null);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [customTone, setCustomTone] = useState(''); // New state for custom tone

  const archetypes = [
    { type: 'Innovator', icon: <Lightbulb className="w-8 h-8" />, description: 'Sparks creativity and innovative solutions', tagline: 'Creativity' },
    { type: 'Sage', icon: <Brain className="w-8 h-8" />, description: 'Offers wisdom and deep insights', tagline: 'Wisdom' },
    { type: 'Challenger', icon: <Target className="w-8 h-8" />, description: 'Drives you to exceed your limits', tagline: 'Ambition' },
    { type: 'Master', icon: <Compass className="w-8 h-8" />, description: 'Guides with expertise and precision', tagline: 'Precision' },
    { type: 'Guide', icon: <Map className="w-8 h-8" />, description: 'Navigates with patience and support', tagline: 'Support' },
    { type: 'Mentor', icon: <Users className="w-8 h-8" />, description: 'Fosters growth through collaboration', tagline: 'Teamwork' },
  ];

  const styles = [
    { type: 'Direct', icon: <Zap className="w-8 h-8" />, description: 'Clear and straightforward guidance', tagline: 'Clarity' },
    { type: 'Friendly', icon: <Users className="w-8 h-8" />, description: 'Warm and approachable support', tagline: 'Warmth' },
    { type: 'Encouraging', icon: <Heart className="w-8 h-8" />, description: 'Boosts your confidence and morale', tagline: 'Confidence' },
    { type: 'Nurturing', icon: <Sparkles className="w-8 h-8" />, description: 'Warm, and patient with you', tagline: 'Empathy' },
    { type: 'Patient', icon: <Shield className="w-8 h-8" />, description: 'Supportive and unhurried guidance', tagline: 'Patience' },
    { type: 'Challenging', icon: <Target className="w-8 h-8" />, description: 'Pushes you to achieve greatness', tagline: 'Greatness' },
  ];

  const subStepTitles: Record<'archetype' | 'style' | 'name' | 'avatar', string> = {
    archetype: 'How should it think?',
    style: 'How should it talk to you?',
    name: 'Give it a name',
    avatar: 'Pick an avatar',
  };

  const subStepProgress: Record<'archetype' | 'style' | 'name' | 'avatar', number> = {
    archetype: 1,
    style: 2,
    name: 3,
    avatar: 4,
  };

  const randomizeName = () => {
    const randomIndex = Math.floor(Math.random() * RANDOM_NAMES.length);
    setName(RANDOM_NAMES[randomIndex]);
  };

  const handleArchetypeSelect = (selectedArchetype: MentorArchetype) => {
    setArchetype(selectedArchetype);
    setCurrentSubStep('style');
  };

  const handleStyleSelect = (selectedStyle: CoachingStyle) => {
    setStyle(selectedStyle);
    setCurrentSubStep('name');
  };

  const handleCustomToneSubmit = () => {
    if (customTone.trim()) {
      setStyle(customTone.trim()); // Set custom tone as style
      setCurrentSubStep('name');
    }
  };

  const handleNameSubmit = () => {
    if (name.trim()) {
      setCurrentSubStep('avatar');
    }
  };

  const handleAvatarSelect = (selectedAvatar: string) => {
    setAvatar(selectedAvatar);
    if (archetype && style && name) {
      onSelect({ archetype, style, name: name.trim(), avatar: selectedAvatar });
    }
  };

  const handleBack = () => {
    if (currentSubStep === 'style') {
      setCurrentSubStep('archetype');
      setArchetype(null);
    } else if (currentSubStep === 'name') {
      setCurrentSubStep('style');
      setStyle(null);
      setCustomTone(''); // Reset custom tone on back
    } else if (currentSubStep === 'avatar') {
      setCurrentSubStep('name');
      setAvatar('');
    } else {
      onBack();
    }
  };

  // Each screen starts at its heading, not at the scroll position of the last one.
  const rootRef = useRef<HTMLDivElement>(null);
  const shownSubStepRef = useRef(currentSubStep);
  useEffect(() => {
    if (shownSubStepRef.current === currentSubStep) return;
    shownSubStepRef.current = currentSubStep;
    rootRef.current?.scrollIntoView({ block: 'start' });
  }, [currentSubStep]);

  return (
    <div ref={rootRef} className="scroll-mt-6">
    <AnimatePresence mode="wait">
      {currentSubStep === 'archetype' && (
        <motion.div
          key="archetype"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-4xl mx-auto p-6 relative"
        >
          <StepHeader
            title={subStepTitles.archetype}
            description="Pick the one that sounds like the version of you that gets things done."
            progress={`${subStepProgress.archetype} of 4`}
            onBack={handleBack}
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {archetypes.map((arch, index) => (
              <motion.button
                key={arch.type}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0, scale: archetype === arch.type ? 1.02 : 1 }}
                transition={{ duration: 0.3, delay: index * 0.1 }}
                whileHover={{ y: -4, boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)' }}
                onClick={() => handleArchetypeSelect(arch.type as MentorArchetype)}
                className={`group relative overflow-hidden rounded-2xl bg-card p-8 shadow-lg hover:shadow-xl transition-all duration-300 hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  archetype === arch.type ? 'bg-accent ring-2 ring-primary' : 'ring-1 ring-border'
                }`}
              >
                <motion.div
                  className="absolute inset-0 bg-gradient-to-br from-primary/20 to-primary/5 opacity-10 group-hover:opacity-5 transition-opacity duration-300"
                  onClick={(e) => e.stopPropagation()}
                />
                {archetype === arch.type && (
                  <div className="absolute top-4 right-4 pointer-events-none">
                    <CheckCircle className="h-5 w-5 text-primary" />
                  </div>
                )}
                <div className="relative z-10">
                  <motion.div
                    className="inline-block p-3 rounded-2xl bg-gradient-to-br from-primary to-primary/70 shadow-sm text-white mb-6 group-hover:scale-110 transition-transform duration-300"
                    animate={{ scale: [1, 1.05, 1], transition: { repeat: Infinity, duration: 2 } }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {arch.icon}
                  </motion.div>
                  <p className="text-primary text-xs font-semibold uppercase tracking-wide mb-1">{arch.tagline}</p>
                  <h3 className="text-2xl font-bold text-foreground mb-3">{arch.type}</h3>
                  <p className="text-muted-foreground">{arch.description}</p>
                </div>
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-primary rounded-full opacity-0 group-hover:opacity-10 blur-3xl transition-opacity duration-500" />
                </div>
              </motion.button>
            ))}
          </div>
        </motion.div>
      )}

      {currentSubStep === 'style' && (
        <motion.div
          key="style"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-4xl mx-auto p-6 relative"
        >
          <StepHeader
            title={subStepTitles.style}
            description="Some people want pushing. Some want patience. Pick yours."
            progress={`${subStepProgress.style} of 4`}
            onBack={handleBack}
          />
          {/* Custom Tone Input Section */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.2 }}
            className="mt-6 mb-8 max-w-md mx-auto"
          >
            <input
              type="text"
              value={customTone}
              onChange={(e) => setCustomTone(e.target.value)}
              aria-label="Describe the voice you want"
              placeholder="Or describe one: calm and dry, like Morgan Freeman"
              className="w-full p-3 border border-border rounded-2xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent text-foreground transition-all duration-200"
            />
            <button
              onClick={handleCustomToneSubmit}
              disabled={!customTone.trim()}
              className="mt-3 w-full bg-gradient-to-r from-primary to-primary/70 text-white px-4 py-3 rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300 disabled:opacity-50"
            >
              Use this voice
            </button>
          </motion.div>
          {/* Style Selection Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {styles.map((sty, index) => (
              <motion.button
                key={sty.type}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0, scale: style === sty.type ? 1.02 : 1 }}
                transition={{ duration: 0.3, delay: index * 0.1 }}
                whileHover={{ y: -4, boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)' }}
                onClick={() => handleStyleSelect(sty.type as CoachingStyle)}
                className={`group relative overflow-hidden rounded-2xl bg-card p-8 shadow-lg hover:shadow-xl transition-all duration-300 hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  style === sty.type ? 'bg-accent ring-2 ring-primary' : 'ring-1 ring-border'
                }`}
              >
                <motion.div
                  className="absolute inset-0 bg-gradient-to-br from-primary/20 to-primary/5 opacity-10 group-hover:opacity-5 transition-opacity duration-300"
                  onClick={(e) => e.stopPropagation()}
                />
                {style === sty.type && (
                  <div className="absolute top-4 right-4 pointer-events-none">
                    <CheckCircle className="h-5 w-5 text-primary" />
                  </div>
                )}
                <div className="relative z-10">
                  <motion.div
                    className="inline-block p-3 rounded-2xl bg-gradient-to-br from-primary to-primary/70 shadow-sm text-white mb-6 group-hover:scale-110 transition-transform duration-300"
                    animate={{ scale: [1, 1.05, 1], transition: { repeat: Infinity, duration: 2 } }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {sty.icon}
                  </motion.div>
                  <p className="text-primary text-xs font-semibold uppercase tracking-wide mb-1">{sty.tagline}</p>
                  <h3 className="text-2xl font-bold text-foreground mb-3">{sty.type}</h3>
                  <p className="text-muted-foreground">{sty.description}</p>
                </div>
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-primary rounded-full opacity-0 group-hover:opacity-10 blur-3xl transition-opacity duration-500" />
                </div>
              </motion.button>
            ))}
          </div>
        </motion.div>
      )}

      {currentSubStep === 'name' && (
        <motion.div
          key="name"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-4xl mx-auto p-6 relative"
        >
          <StepHeader
            title={subStepTitles.name}
            description="Whatever you would call the version of you that follows through."
            progress={`${subStepProgress.name} of 4`}
            onBack={handleBack}
          />
          <div className="bg-card rounded-2xl p-6 shadow-lg border border-border max-w-md mx-auto">
            <div className="flex gap-3 mb-4">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="A name"
                className="flex-1 p-3 border border-border rounded-2xl focus:outline-none focus:ring-2 focus:ring-ring/40 bg-accent text-foreground transition-all duration-200"
              />
              <button
                onClick={randomizeName}
                className="bg-gradient-to-r from-primary to-primary/70 text-white px-4 py-3 rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300 active:scale-[0.98]"
              >
                Randomize
              </button>
            </div>
            <button
              onClick={handleNameSubmit}
              disabled={!name.trim()}
              className="w-full bg-gradient-to-r from-primary to-primary/70 text-white px-4 py-3 rounded-2xl shadow-lg hover:shadow-xl transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
            >
              Next
            </button>
          </div>
        </motion.div>
      )}

      {currentSubStep === 'avatar' && (
        <motion.div
          key="avatar"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-4xl mx-auto p-6 relative"
        >
          <StepHeader
            title={subStepTitles.avatar}
            description="Pick a face for it."
            progress={`${subStepProgress.avatar} of 4`}
            onBack={handleBack}
          />
          <div className="grid grid-cols-2 md:grid-cols-3 gap-6 justify-center">
            {AVATARS.map((a, index) => (
              <motion.button
                type="button"
                aria-label={`Choose avatar: ${a.alt}`}
                key={a.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: index * 0.05 }}
                whileHover={{ scale: 1.04, boxShadow: '0 4px 20px rgba(0, 0, 0, 0.1)' }}
                className={`relative rounded-2xl bg-card p-4 shadow-lg hover:shadow-xl transition-all duration-300 hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  avatar === a.url ? 'ring-4 ring-ring glow' : 'ring-1 ring-border'
                }`}
                onClick={() => handleAvatarSelect(a.url)}
              >
                <img
                  src={a.url}
                  alt=""
                  className="w-20 h-20 rounded-full mx-auto"
                />
                {avatar === a.url && (
                  <div className="absolute top-2 right-2 pointer-events-none">
                    <CheckCircle className="h-5 w-5 text-primary" />
                  </div>
                )}
              </motion.button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
};

export default StepMentor;