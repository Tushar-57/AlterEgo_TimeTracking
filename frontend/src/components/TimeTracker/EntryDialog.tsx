import { useEffect, useMemo, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Trash2, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { BillableToggle, CLOSE_PICKERS_EVENT, ProjectPicker, TagPicker } from './Pickers';
import {
  formatDuration,
  fromInputs,
  parseDurationInput,
  toDateInput,
  toTimeInput,
  type EntryDraft,
  type Project,
  type Tag,
} from './timerData';

export type EditorState =
  | { mode: 'add'; draft: EntryDraft }
  | { mode: 'edit'; id: number; draft: EntryDraft }
  | null;

const field =
  'h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring';
const labelClass = 'mb-1 block text-xs font-semibold text-muted-foreground';

export const EntryDialog = ({
  state,
  projects,
  tags,
  onCreateTag,
  onClose,
  onSave,
  onDelete,
}: {
  state: EditorState;
  projects: Project[];
  tags: Tag[];
  onCreateTag: (name: string) => Promise<Tag | null>;
  onClose: () => void;
  onSave: (draft: EntryDraft) => Promise<boolean>;
  onDelete: () => void;
}) => {
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [durationText, setDurationText] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [billable, setBillable] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!state) return;
    const { draft } = state;
    setDescription(draft.description);
    setDate(toDateInput(draft.start));
    setStartTime(toTimeInput(draft.start));
    setEndTime(toTimeInput(draft.end));
    setProjectId(draft.projectId);
    setTagIds(draft.tagIds);
    setBillable(draft.billable);
    setNotes(draft.notes);
    setDurationText('');
    setTried(false);
    setSaving(false);
  }, [state]);

  const range = useMemo(() => {
    const start = fromInputs(date, startTime);
    let end = fromInputs(date, endTime);
    if (!start || !end) return null;
    // 23:00 to 01:00 runs past midnight.
    if (end.getTime() <= start.getTime()) end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
    return { start, end };
  }, [date, startTime, endTime]);

  const seconds = range ? Math.round((range.end.getTime() - range.start.getTime()) / 1000) : 0;
  const inFuture = range ? range.end.getTime() > Date.now() + 60_000 : false;
  const problem = !description.trim()
    ? 'Say what this was.'
    : !range
      ? 'Pick a date, a start and an end.'
      : seconds < 60
        ? 'It needs to be at least a minute long.'
        : inFuture
          ? 'It ends in the future. Use the timer for time you haven’t spent yet.'
          : seconds > 16 * 60 * 60
            ? 'That’s more than 16 hours. Check the times.'
            : null;

  const applyDuration = (text: string) => {
    const minutes = parseDurationInput(text);
    const start = fromInputs(date, startTime);
    if (minutes === null || minutes <= 0 || !start) return;
    setEndTime(toTimeInput(new Date(start.getTime() + minutes * 60_000)));
    setDurationText('');
  };

  const save = async () => {
    setTried(true);
    if (problem || !range) return;
    setSaving(true);
    const ok = await onSave({ description: description.trim(), start: range.start, end: range.end, projectId, tagIds, billable, notes });
    setSaving(false);
    if (ok) onClose();
  };

  const isEdit = state?.mode === 'edit';

  return (
    <DialogPrimitive.Root open={Boolean(state)} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void save();
            }
          }}
          // Escape in an open picker closes the picker, not the whole editor.
          onEscapeKeyDown={(event) => {
            if (panel?.querySelector('[data-radix-popper-content-wrapper]')) {
              event.preventDefault();
              window.dispatchEvent(new Event(CLOSE_PICKERS_EVENT));
            }
          }}
          // Full-screen and untransformed, so popovers placed inside it are not clipped.
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[60] flex items-end justify-center outline-none sm:items-center sm:p-4"
        >
          <div
            ref={setPanel}
            className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl data-[state=open]:animate-in sm:max-w-lg sm:rounded-2xl animate-in fade-in-0 slide-in-from-bottom-4 sm:zoom-in-95 sm:slide-in-from-bottom-0"
          >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="text-lg font-semibold">{isEdit ? 'Edit entry' : 'Add time'}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-sm text-muted-foreground">
                {isEdit ? 'Fix the name, the project or the times.' : 'For the work you forgot to track.'}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="entry-description" className={labelClass}>
                What
              </label>
              <input
                id="entry-description"
                autoFocus
                value={description}
                maxLength={255}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What were you working on?"
                className={cn(field, tried && !description.trim() && 'border-destructive')}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <ProjectPicker container={panel} projects={projects} value={projectId} onChange={setProjectId} />
              <TagPicker container={panel} tags={tags} value={tagIds} onChange={setTagIds} onCreate={onCreateTag} />
              <BillableToggle value={billable} onChange={setBillable} />
              <span className="text-xs text-muted-foreground">{billable ? 'Billable' : 'Not billable'}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.3fr_1fr_1fr]">
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="entry-date" className={labelClass}>
                  Day
                </label>
                <input
                  id="entry-date"
                  type="date"
                  value={date}
                  max={toDateInput(new Date())}
                  onChange={(event) => setDate(event.target.value)}
                  className={field}
                />
              </div>
              <div>
                <label htmlFor="entry-start" className={labelClass}>
                  From
                </label>
                <input
                  id="entry-start"
                  type="time"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  className={field}
                />
              </div>
              <div>
                <label htmlFor="entry-end" className={labelClass}>
                  To
                </label>
                <input
                  id="entry-end"
                  type="time"
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  className={field}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-2">
              <span className="text-xs text-muted-foreground">Length</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {range ? formatDuration(seconds) : '–'}
              </span>
              <span className="ml-auto flex items-center gap-1.5">
                <label htmlFor="entry-duration" className="sr-only">
                  Set the length
                </label>
                <input
                  id="entry-duration"
                  value={durationText}
                  onChange={(event) => setDurationText(event.target.value)}
                  onBlur={() => durationText && applyDuration(durationText)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      applyDuration(durationText);
                    }
                  }}
                  placeholder="or type 1h 30m"
                  className="h-8 w-32 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                />
                {[15, 30, 60].map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => applyDuration(String(minutes))}
                    className="hidden h-8 rounded-md border border-border px-2 text-xs font-medium hover:bg-accent sm:inline-block"
                  >
                    {minutes < 60 ? `${minutes}m` : '1h'}
                  </button>
                ))}
              </span>
            </div>

            <div>
              <label htmlFor="entry-notes" className={labelClass}>
                Notes <span className="font-normal">(optional)</span>
              </label>
              <textarea
                id="entry-notes"
                value={notes}
                maxLength={2000}
                onChange={(event) => setNotes(event.target.value)}
                rows={2}
                placeholder="What got done, what’s next"
                className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
              />
            </div>

            {tried && problem && (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
          </div>

          <div className="mt-5 flex items-center gap-2">
            {isEdit && (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">⌘↵ to save</span>
            <DialogPrimitive.Close className="h-10 rounded-lg px-4 text-sm font-medium hover:bg-accent">Cancel</DialogPrimitive.Close>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="h-10 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {saving ? 'Saving…' : isEdit ? 'Save' : 'Add'}
            </button>
            </div>
          </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
