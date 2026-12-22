import React from 'react';
import { Sparkles } from 'lucide-react';
import { useChat } from './ChatContext';

const ChatToggleButton: React.FC = () => {
  const { isChatOpen, toggleChat } = useChat();

  // The full-screen chat carries its own close control. On phones, Ask lives
  // in the bottom bar's quick-add sheet so nothing floats over the content.
  if (isChatOpen) return null;

  return (
    <button
      type="button"
      onClick={toggleChat}
      aria-label="Open chat"
      data-tour="ask"
      className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 hidden items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lg transition-opacity hover:opacity-90 md:right-8 md:bottom-8 md:inline-flex"
    >
      <Sparkles className="h-5 w-5" />
      <span className="hidden sm:inline">Ask</span>
    </button>
  );
};

export default ChatToggleButton;
