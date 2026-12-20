import { CalendarDays, Flag, Hash } from 'lucide-react';
import { describeDue, type QuickTask } from '../lib/quickAdd';

/** What the quick-add box understood from the text: due date, priority, tags. */
export const QuickTaskChips = ({ parsed, showTags = true }: { parsed: QuickTask; showTags?: boolean }) => (
  <>
    {parsed.deadline && (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
        <CalendarDays className="h-3 w-3" />
        {describeDue(parsed.deadline)}
      </span>
    )}
    {parsed.priority && parsed.priority !== 'medium' && (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
          parsed.priority === 'high' ? 'bg-destructive/10 text-destructive' : 'bg-muted'
        }`}
      >
        <Flag className="h-3 w-3" />
        {parsed.priority === 'high' ? 'High' : 'Low'}
      </span>
    )}
    {showTags &&
      parsed.tags.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-0.5 rounded-full bg-muted px-2 py-0.5">
          <Hash className="h-3 w-3" />
          {tag}
        </span>
      ))}
  </>
);

export default QuickTaskChips;
