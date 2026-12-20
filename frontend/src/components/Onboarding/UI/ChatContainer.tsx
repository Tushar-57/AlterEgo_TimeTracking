import React, { useRef, useEffect } from 'react';
import { Message } from '../utils/onboardingUtils';
import ChatBubble from './ChatBubble';
import TypingIndicator from './TypingIndicator';

interface ChatContainerProps {
  messages: Message[];
  isTyping: boolean;
  className?: string;
  coachAvatar?: string;
  children?: React.ReactNode;
}

export const ChatContainer: React.FC<ChatContainerProps> = ({
  messages,
  isTyping,
  className,
  coachAvatar,
  children,
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isTyping) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    } else {
      // A step is showing. Scrolling to the end put its heading off the top of
      // the screen whenever the step was taller than the window.
      stepRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [messages, isTyping]);

  return (
    <div className={className}>
      {messages.map((msg) => (
        <ChatBubble
          key={msg.id}
          content={msg.content}
          isUser={msg.sender === 'user'}
          isAnimated={msg.isRendered}
          coachAvatar={msg.sender === 'assistant' ? coachAvatar : undefined}
        />
      ))}
      {isTyping && <TypingIndicator />}
      <div ref={stepRef} className="scroll-mt-20">
        {children}
      </div>
      <div ref={messagesEndRef} />
    </div>
  );
};
