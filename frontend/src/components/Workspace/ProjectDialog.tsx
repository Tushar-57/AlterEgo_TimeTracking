import { useEffect, useRef, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../Calendar_updated/components/ui/dialog';
import { Button } from '../ui';
import { toast } from '../../hooks/use-toast';
import type { Project } from '../TimeTracker/timerData';
import { ColorPicker, Monogram } from './kit';
import {
  randomSwatch,
  saveProject,
  type ProjectInput,
} from './workspaceData';

export type ProjectDialogState =
  | { mode: 'create'; client?: string; focus?: 'client' | 'name' }
  | { mode: 'edit'; project: Project }
  | null;

/**
 * Create or edit a project (and through it, a client: clients are the
 * client names on projects). Enter saves from any field.
 */
export const ProjectDialog = ({
  state,
  clients,
  onClose,
  onSaved,
  onDelete,
}: {
  state: ProjectDialogState;
  clients: string[];
  onClose: () => void;
  onSaved: (project: Project, created: boolean) => void;
  onDelete?: (project: Project) => void;
}) => {
  const [form, setForm] = useState<ProjectInput>({ name: '', color: randomSwatch(), client: '' });
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const clientRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!state) return;
    if (state.mode === 'edit') {
      setForm({ name: state.project.name, color: state.project.color || randomSwatch(), client: state.project.client || '' });
    } else {
      setForm({ name: '', color: randomSwatch(), client: state.client ?? '' });
    }
  }, [state]);

  const editing = state?.mode === 'edit';
  const name = form.name.trim();
  const needsClient = state?.mode === 'create' && state.focus === 'client';
  const ready = Boolean(name) && (!needsClient || Boolean(form.client.trim()));

  const submit = async () => {
    if (!state || !ready || saving) return;
    setSaving(true);
    try {
      const project = await saveProject(form, state.mode === 'edit' ? state.project.id : undefined);
      onSaved(project, state.mode === 'create');
      toast({ title: state.mode === 'edit' ? 'Project saved' : 'Project created', description: name + (form.client.trim() ? ` · ${form.client.trim()}` : '') });
      onClose();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Couldn’t save the project', description: error instanceof Error ? error.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <Dialog open={Boolean(state)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (state?.mode === 'create' && state.focus === 'client' ? clientRef : nameRef).current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit project' : state?.mode === 'create' && state.focus === 'client' ? 'New client' : 'New project'}</DialogTitle>
          <DialogDescription>
            {editing ? 'Changes apply to every entry on this project.' : 'Pick a colour so it stands out on the calendar.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-3">
          <Monogram name={name || 'New project'} color={form.color} size="lg" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-foreground">{name || 'Project name'}</p>
            <p className="truncate text-xs text-muted-foreground">{form.client.trim() || 'No client'}</p>
          </div>
        </div>

        <div className="space-y-4" onKeyDown={onKeyDown}>
          {state?.mode === 'create' && state.focus === 'client' ? (
            <>
              <Field label="Client" htmlFor="project-client">
                <input
                  id="project-client"
                  ref={clientRef}
                  value={form.client}
                  onChange={(event) => setForm((value) => ({ ...value, client: event.target.value }))}
                  placeholder="Acme Labs"
                  maxLength={100}
                  className={inputClass}
                />
              </Field>
              <Field label="First project for them" htmlFor="project-name">
                <input
                  id="project-name"
                  ref={nameRef}
                  value={form.name}
                  onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
                  placeholder="Website redesign"
                  maxLength={100}
                  className={inputClass}
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="Name" htmlFor="project-name">
                <input
                  id="project-name"
                  ref={nameRef}
                  value={form.name}
                  onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
                  placeholder="Launch prep"
                  maxLength={100}
                  className={inputClass}
                />
              </Field>
              <Field label="Client" htmlFor="project-client" hint="Optional. Projects with the same client are grouped on Clients and Invoices.">
                <input
                  id="project-client"
                  ref={clientRef}
                  value={form.client}
                  onChange={(event) => setForm((value) => ({ ...value, client: event.target.value }))}
                  placeholder="Personal"
                  list="project-client-options"
                  maxLength={100}
                  className={inputClass}
                />
                <datalist id="project-client-options">
                  {clients.map((client) => (
                    <option key={client} value={client} />
                  ))}
                </datalist>
              </Field>
            </>
          )}
          <Field label="Colour">
            <ColorPicker value={form.color} onChange={(color) => setForm((value) => ({ ...value, color }))} />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          {editing && onDelete && state?.mode === 'edit' && (
            <Button variant="ghost" className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(state.project)}>
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={!ready || saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? 'Save' : 'Create'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const inputClass =
  'h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring';

export const Field = ({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: React.ReactNode }) => (
  <div className="space-y-1.5">
    <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
      {label}
    </label>
    {children}
    {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
  </div>
);
